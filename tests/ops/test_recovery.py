"""No kubeconfig, daemon, real secrets or cluster access. Kustomize only renders local files."""

from hashlib import sha256
import io
import json
import os
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import Mock, patch

from deploy.ops import recovery
from ops import archive

REGISTRY = "registry.test:5000/pianoforma"
TARGETS = ("api", "worker", "web", "migrate", "seed", "admin", "storage")
RELEASE = dict(
    revision="a" * 40,
    feature="duration",
    schema=5,
    images={name: f"{REGISTRY}/{name}@sha256:" + "a" * 64 for name in TARGETS},
)


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.path = self.directory / "objects.tar"

    def write_tar(self, extra=None):
        with tarfile.open(self.path, "w") as archive_file:
            for name in ("data", "meta"):
                item = tarfile.TarInfo(name)
                item.type = tarfile.DIRTYPE
                archive_file.addfile(item)
            obj = tarfile.TarInfo("data/scores/path")
            obj.size = 4
            archive_file.addfile(obj, io.BytesIO(b"demo"))
            if extra:
                archive_file.addfile(extra)

    def test_verify_manifest_and_corrupt_archive(self):
        self.write_tar()
        db = self.directory / "db.dump"
        db.write_bytes(b"fixture")
        meta = self.directory / "backup.json"
        meta.write_text(
            json.dumps(
                {
                    "version": 1,
                    "files": {
                        f: archive.file_hash(self.directory / f) for f in archive.FILES
                    },
                }
            )
        )
        digest = archive.file_hash(meta)
        manifest, objects = archive.verify_backup(self.directory, digest)
        self.assertEqual(manifest["version"], 1)
        self.assertEqual(objects, {"data/scores/path": sha256(b"demo").hexdigest()})
        with self.assertRaisesRegex(ValueError, "manifest"):
            archive.verify_backup(self.directory, "0" * 64)
        db.write_bytes(b"altered")
        with self.assertRaisesRegex(ValueError, "damaged"):
            archive.verify_backup(self.directory, digest)

    def test_reject_unsafe_paths_links_and_duplicates(self):
        link = tarfile.TarInfo("meta/link")
        link.type = tarfile.SYMTYPE
        link.linkname = "/etc/passwd"
        for item in (
            link,
            tarfile.TarInfo("data/../../outside"),
            tarfile.TarInfo("/etc/passwd"),
            tarfile.TarInfo("other/file"),
            tarfile.TarInfo("data/scores/path"),
        ):
            with self.subTest(path=item.name), self.assertRaises(ValueError):
                self.write_tar(item)
                archive.objects_in(self.path)

    def test_cross_store_integrity_independent_of_archive_digest(self):
        mock = Mock()
        objects = {
            "data/scores/demo/123/" + name: "1" * 64
            for name in (
                "score.pdf",
                "score.mid",
                "preview.png",
                "preview.json",
                "full.json",
            )
        }
        objects["data/scores/assets/a/original"] = "2" * 64
        replies = ["demo/123|9", "assets/a/original|" + "2" * 64, "0", "0", "2", "1"]
        mock.side_effect = replies
        summary = archive.verify_links(mock, objects)
        self.assertEqual(
            summary, dict(editions=1, images=1, purchases=2, purchases_before_update=1)
        )
        for key in objects:
            with self.subTest(key=key), self.assertRaises(ValueError):
                mock.side_effect = replies
                archive.verify_links(
                    mock, {k: v for k, v in objects.items() if k != key}
                )
        for i in (2, 3):
            with self.subTest(position=i), self.assertRaises(ValueError):
                mock.side_effect = [*replies[:i], "1"]
                archive.verify_links(mock, objects)

    def test_extra_sidecar_file_is_not_ignored(self):
        with self.assertRaisesRegex(ValueError, "changed"):
            archive.compare_objects("a  data/key\nb  meta/key", {"data/key": "a"})


class DrillTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, KUBECONFIG="/nonexistent"))
        self.drill = recovery.Drill("isolated")
        self.drill.run = Mock(
            side_effect=AssertionError("Cluster calls are prohibited")
        )

    def test_explicit_kubeconfig_and_context_required(self):
        with self.assertRaises(ValueError):
            recovery.Drill("")
        with patch.dict(os.environ, KUBECONFIG=""), self.assertRaises(ValueError):
            recovery.Drill("test")

    def test_published_article_version_and_exact_image_bytes(self):
        article = dict(
            kind="article", slug="a", revision=1, assetId=42, body={"title": "Test"}
        )
        sql = Mock(
            return_value=json.dumps(
                {**article, "checksum": sha256(b"webp").hexdigest()}
            )
        )
        client = Mock()

        def replies(item, image):
            return [
                io.BytesIO(json.dumps({"items": [item]}).encode()),
                io.BytesIO(image),
            ]

        with patch("urllib.request.build_opener", return_value=client):
            client.open.side_effect = replies(article, b"webp")
            recovery.check_article("127.0.0.1:8080", sql)
            for item, image in (
                ({**article, "revision": 0}, b"webp"),
                (article, b"wrong"),
            ):
                client.open.side_effect = replies(item, image)
                with self.assertRaises(RuntimeError):
                    recovery.check_article("127.0.0.1:8080", sql)

    def test_only_restored_namespace_uses_fresh_isolated_resources(self):
        namespace = self.drill.namespace
        self.assertRegex(namespace, "^pianoforma-recovery-[a-f0-9]{12}$")
        resources = []
        for stage in ("bootstrap", "data", "app"):
            resources.extend(recovery.isolated_resources(stage, namespace, RELEASE))
        for obj in resources:
            self.assertEqual(obj["metadata"]["namespace"], namespace)
            self.assertNotIn(
                obj["kind"],
                {"Ingress", "Middleware", "RoleBinding", "Role", "Secret", "Job"},
            )
            self.assertNotIn(obj["metadata"]["name"], {"worker", "deploy"})
            if obj["kind"] == "NetworkPolicy":
                self.assertNotIn("namespaceSelector", json.dumps(obj))
        deployments = {
            obj["metadata"]["name"] for obj in resources if obj["kind"] == "Deployment"
        }
        self.assertEqual(deployments, {"api", "web"})
        services = {
            obj["metadata"]["name"] for obj in resources if obj["kind"] == "Service"
        }
        self.assertEqual(services, {"api", "web", "db", "storage"})

    def test_still_running_or_unexpected_images_refuse_backup(self):
        for replicas, image in ((1, RELEASE["images"]["api"]), (0, "foreign")):
            with self.subTest(replicas=replicas), self.assertRaises(RuntimeError):
                source = Mock()
                source.get.return_value = {
                    "spec": {
                        "replicas": replicas,
                        "template": {"spec": {"containers": [{"image": image}]}},
                    }
                }
                recovery.quiescent(source, RELEASE)

    def test_application_rollback_can_keep_a_newer_compatible_schema(self):
        self.assertEqual(recovery.database_version(Mock(return_value="6|6|5"), 5), 6)
        for history in ("5|6|1", "6|6|6", "4|4|1", "0|0|1"):
            with self.subTest(history=history), self.assertRaises(RuntimeError):
                recovery.database_version(Mock(return_value=history), 5)

    def test_detect_mixed_revisions_even_with_the_same_feature(self):
        source = Mock()

        def workload(resource):
            name = resource.split("/")[1]
            annotations = {
                recovery.FEATURE: RELEASE["feature"],
                recovery.REVISION: "f" * 40 if name == "web" else RELEASE["revision"],
            }
            return {
                "metadata": {"annotations": annotations},
                "spec": {
                    "replicas": 0,
                    "template": {
                        "spec": {"containers": [{"image": RELEASE["images"][name]}]}
                    },
                },
            }

        source.get.side_effect = workload
        with self.assertRaisesRegex(RuntimeError, "metadata for web"):
            recovery.quiescent(source, RELEASE)

    def test_mirror_preserves_source_revision_and_digests_without_mutating_snapshot(
        self,
    ):
        mirror = "mirror.test:5000/recovered"
        relocated = recovery.restore_release(RELEASE, REGISTRY, mirror)
        self.assertEqual(relocated["revision"], RELEASE["revision"])
        self.assertEqual(set(relocated["images"]), set(TARGETS))
        for target in TARGETS:
            self.assertEqual(
                relocated["images"][target], f"{mirror}/{target}@sha256:" + "a" * 64
            )
            self.assertTrue(RELEASE["images"][target].startswith(REGISTRY + "/"))
        with self.assertRaises(ValueError):
            recovery.restore_release(RELEASE, "wrong.test/namespace", mirror)
        with self.assertRaises(ValueError):
            recovery.restore_release(RELEASE, REGISTRY, "implicit/remote")

    def test_pre_revision_archive_still_verifies_exact_schema(self):
        self.drill.sql = Mock(return_value="5|5|1")
        self.drill.table_hash = Mock(return_value="rows")
        self.drill.claims = Mock(return_value={})
        self.drill.compare_files = Mock()
        manifest = {"release": RELEASE, "tables": "rows", "summary": {}}
        with patch.object(archive, "verify_links", return_value={}):
            self.drill.check_data(manifest, {}, {})
            self.drill.sql.return_value = "6|6|1"
            with self.assertRaisesRegex(RuntimeError, "Unexpected restored schema"):
                self.drill.check_data(manifest, {}, {})
            self.drill.check_data({**manifest, "database_schema": 6}, {}, {})

    def test_restore_refuses_cross_namespace_or_rebound_source_volumes(self):
        self.drill.uid = "created"
        self.drill.get = Mock(
            return_value={
                "metadata": {"uid": "replaced", "labels": {recovery.LABEL: "true"}}
            }
        )
        with self.assertRaisesRegex(RuntimeError, "isolated namespace"):
            self.drill.failover("127.0.0.1:8080")
        self.drill.get.return_value["metadata"]["uid"] = "created"
        source = {"db": {"uid": "source", "volume": "old"}}
        self.drill.claims = Mock(return_value={"db": {"uid": "fresh", "volume": "old"}})
        self.drill.wait = Mock()
        with (
            patch.object(recovery, "isolated_resources", return_value=[]),
            self.assertRaisesRegex(RuntimeError, "reuse"),
        ):
            self.drill.restore_data(None, {"release": RELEASE, "claims": source}, {})
        self.drill.run.assert_not_called()

    def test_only_evict_with_two_ready_replicas(self):
        self.drill.guard = Mock()
        self.drill.ready_api = Mock(return_value={"one": "first"})
        with self.assertRaisesRegex(RuntimeError, "two Ready"):
            self.drill.failover("127.0.0.1:8080")
        self.drill.run.assert_not_called()

    def test_backup_captures_actual_storage_only_from_the_trusted_registry(self):
        image = f"{REGISTRY}/storage@sha256:" + "b" * 64
        source = Mock()
        container = {"image": image}
        source.get.return_value = {"spec": {"containers": [container]}}
        snapshot = recovery.deployed_release(source, RELEASE, REGISTRY)
        self.assertEqual(snapshot["images"]["storage"], image)
        self.assertNotEqual(snapshot["images"]["storage"], RELEASE["images"]["storage"])
        container["image"] = "attacker/" + image
        with self.assertRaises(ValueError):
            recovery.deployed_release(source, RELEASE, REGISTRY)

    def test_pdb_eviction_is_uid_scoped_and_replacement_must_be_new(self):
        self.drill.guard = Mock()
        self.drill.run = Mock()
        self.drill.ready_api = Mock(
            side_effect=[
                {"one": "first", "two": "survivor"},
                {"two": "survivor", "three": "new"},
            ]
        )
        client = Mock()
        client.open.return_value = io.BytesIO(b'{"items":[{}]}')
        with patch("urllib.request.build_opener", return_value=client):
            self.drill.failover("127.0.0.1:8080")
        args, kwargs = self.drill.run.call_args
        self.assertEqual(
            args[2], f"/api/v1/namespaces/{self.drill.namespace}/pods/first/eviction"
        )
        self.assertEqual(
            json.loads(kwargs["data"])["deleteOptions"]["preconditions"], {"uid": "one"}
        )
