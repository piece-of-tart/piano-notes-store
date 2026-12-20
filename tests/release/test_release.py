"""Offline publication policy tests. No daemon, credentials or registry required."""

from hashlib import sha256
import io
import json
import os
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

from deploy import release

SHA = "a" * 40
REGISTRY = "registry.test:5000/pianoforma"
NONCE = "e" * 24
REMOTE_ID = "sha256:" + "f" * 64


def add_to_tar(archive, path, body):
    info = tarfile.TarInfo(path)
    info.size = len(body)
    archive.addfile(info, io.BytesIO(body))


def make_images(path, tags, extra_tag=None):
    records, ids = [], {}
    with tarfile.open(path, "w") as archive:
        for name, tag in tags.items():
            body = json.dumps({"target": name}).encode()
            digest = sha256(body).hexdigest()
            config = f"blobs/sha256/{digest}"
            add_to_tar(archive, config, body)
            records.append({"Config": config, "RepoTags": [tag]})
            ids[name] = "sha256:" + digest
        if extra_tag:
            records[0]["RepoTags"].append(extra_tag)
        add_to_tar(archive, "manifest.json", json.dumps(records).encode())
    return ids


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.tags = release.tags_for(SHA, NONCE)
        self.ids = make_images(self.directory / "images.tar", self.tags)
        (self.directory / "seed.tar.gz").write_bytes(b"fixture")
        self.metadata = dict(
            revision=SHA,
            schema=release.schema_version(),
            feature=release.FEATURE,
            images=self.ids,
            local=False,
            nonce=NONCE,
        )
        self.save_manifest()
        self.output = self.directory / "release.json"
        # Patch the only process boundary before executing any command.
        self.command = self.enterContext(
            patch.object(release, "run", side_effect=self.docker)
        )

    def save_manifest(self):
        (self.directory / "manifest.json").write_text(json.dumps(self.metadata))
        (self.directory / "SHA256SUMS").write_text(release.checksums(self.directory))

    def docker(self, *args, **kwargs):
        self.assertEqual(args[0], "docker")
        if args[1:3] == ("image", "inspect"):
            name = args[-1].split("/")[-1].split(":")[0]
            return self.ids[name]
        if args[1] == "push":
            return f"{SHA}: digest: {REMOTE_ID} size: 838"
        if args[1] not in {"load", "tag", "image"}:
            self.fail(f"Unexpected command {args}")
        return ""

    def publish(self):
        release.publish(self.directory, SHA, REGISTRY)

    def test_cli_writes_digest_set_from_registry_without_rebuilding(self):
        with patch.object(
            sys,
            "argv",
            [
                "release.py",
                "publish",
                "--input",
                str(self.directory),
                "--sha",
                SHA,
                "--registry",
                REGISTRY,
            ],
        ):
            release.main()
        result = json.loads(self.output.read_text())
        self.assertEqual(
            result["images"],
            {target: f"{REGISTRY}/{target}@{REMOTE_ID}" for target in release.TARGETS},
        )
        self.assertEqual(result["revision"], SHA)
        self.assertEqual(result["schema"], release.schema_version())
        self.assertEqual(result["feature"], "duration")
        self.assertEqual(
            sum(call.args[1] == "push" for call in self.command.call_args_list), 7
        )

    def test_corrupted_artifacts_are_rejected_before_load(self):
        for name in (*release.FILES, "SHA256SUMS"):
            path = self.directory / name
            saved = path.read_bytes()
            path.write_bytes(saved + b"oops")
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.publish()
            path.write_bytes(saved)
        self.command.assert_not_called()

    def test_wrong_revision_schema_local_or_partial_set_even_with_correct_checksums(
        self,
    ):
        for key, value in (
            ("revision", "b" * 40),
            ("schema", 0),
            ("local", True),
            ("feature", "unknown"),
            ("images", {"api": self.ids["api"]}),
        ):
            original = self.metadata[key]
            self.metadata[key] = value
            self.save_manifest()
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.publish()
            self.metadata[key] = original
        self.command.assert_not_called()

    def test_archive_cannot_contain_another_tag(self):
        make_images(
            self.directory / "images.tar", self.tags, extra_tag="postgres:17-alpine"
        )
        self.save_manifest()
        with self.assertRaisesRegex(ValueError, "archive"):
            self.publish()
        self.command.assert_not_called()

    def test_does_not_replace_preexisting_local_tags(self):
        self.command.side_effect = lambda *a, **k: "already exists"
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.publish()
        self.assertFalse(self.output.exists())
        self.assertEqual(self.command.call_count, 1)

    def test_all_loaded_ids_must_match_before_first_push(self):
        self.ids["web"] = "sha256:" + "b" * 64
        with self.assertRaisesRegex(RuntimeError, "web"):
            self.publish()
        self.assertFalse(self.output.exists())
        self.assertFalse(any(c.args[1] == "push" for c in self.command.call_args_list))
        self.assertEqual(
            sum(c.args[1:3] == ("image", "rm") for c in self.command.call_args_list), 7
        )

    def test_missing_digest_cannot_produce_a_release(self):
        def without_digest(*args, **kwargs):
            if args[1] == "push" and "/worker:" in args[-1]:
                return "Pushed"
            return self.docker(*args, **kwargs)

        self.command.side_effect = without_digest
        with self.assertRaisesRegex(RuntimeError, "digest"):
            self.publish()
        self.assertFalse(self.output.exists())

    def test_registry_requires_unambiguous_project_and_authority(self):
        for bad in (
            "user/org",
            "test.io",
            "test.io/../project",
            "test.io:65536/app",
            "https://test.io/p",
            "user:secret@test.io/p",
            "test.io/p:tag",
        ):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                release.publish(self.directory, SHA, bad)
        self.command.assert_not_called()

    def test_smoke_failure_cleans_isolated_project_and_does_not_export(self):
        self.command.side_effect = None
        self.command.return_value = ""
        target = self.directory / "package"
        with (
            patch.object(release, "check_source"),
            patch.object(release, "snapshot_seed"),
            patch.dict(
                os.environ, {"COMPOSE_PROFILES": "operator", "DB_PORT": "54461"}
            ),
            self.assertRaisesRegex(RuntimeError, "loopback"),
        ):
            release.build(target, SHA, True)
        self.assertFalse(target.exists())
        calls = self.command.call_args_list
        self.assertEqual(sum(c.args[1] == "build" for c in calls), 7)
        self.assertFalse(any(c.args[1] == "save" for c in calls))
        self.assertEqual(sum(c.args[1:3] == ("image", "rm") for c in calls), 7)
        down = next(c for c in calls if "down" in c.args)
        self.assertIn("--volumes", down.args)
        self.assertRegex(
            down.args[down.args.index("-p") + 1], "^pianoforma-qa-[0-9a-f]{24}$"
        )
        self.assertEqual(down.kwargs["env"]["DB_PORT"], "0")
        self.assertNotIn("COMPOSE_PROFILES", down.kwargs["env"])

    def test_only_the_requested_seed_snapshot_is_packaged(self):
        root = self.directory / "source"
        (root / "seed/images").mkdir(parents=True)
        (root / "seed/images/foo").write_text("image")
        (root / "seed/assets.json").write_text("[]")
        (root / ".env").write_text("private")
        package = self.directory / "snapshot.tar.gz"
        with patch.object(release, "ROOT", root):
            release.snapshot_seed(package, self.directory / "seed")
        with tarfile.open(package) as archive:
            self.assertEqual(
                archive.getnames(), ["seed/assets.json", "seed/images/foo"]
            )

    def test_smoke_does_not_send_shared_credentials_to_localhost(self):
        def verify(url, feature):
            self.assertEqual(url, "http://127.0.0.1:8080")
            self.assertNotIn("DEMO_AUTH", os.environ)
            self.assertEqual(os.environ["no_proxy"], "127.0.0.1")

        with (
            patch.object(release, "verify", verify),
            patch.dict(os.environ, {"DEMO_AUTH": "fake"}),
        ):
            release.smoke_local("127.0.0.1:8080")
            self.assertEqual(os.environ["DEMO_AUTH"], "fake")
