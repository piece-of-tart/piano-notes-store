#!/usr/bin/env python3
"""Build once, test those exact images in Compose, publish by digest."""

import argparse
from contextlib import ExitStack
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile

if __package__:
    from .smoke import verify
else:
    from smoke import verify

ROOT = Path(__file__).resolve().parents[1]
TARGETS = ("api", "worker", "migrate", "seed", "admin", "storage", "web")
FILES = ("images.tar", "seed.tar.gz", "manifest.json")
FEATURE = "duration"
DIGEST = r"sha256:[a-f0-9]{64}"


def schema_version():
    files = sorted((ROOT / "internal/migrations/sql").glob("*.sql"))
    versions = [int(f.name.split("_")[0]) for f in files]
    if not versions or versions != list(range(1, len(files) + 1)):
        raise ValueError("Expected consecutive SQL migrations")
    return versions[-1]


def run(*args, env=None, capture=False, check=True):
    result = subprocess.run(
        args,
        cwd=ROOT,
        env=env,
        text=True,
        check=check,
        stdout=subprocess.PIPE if capture else None,
    )
    if capture:
        return result.stdout.strip()


def check_source(sha, local):
    if run("git", "rev-parse", "HEAD", capture=True) != sha:
        raise ValueError("--sha must be the full checked out Git revision")
    if not local and run(
        "git",
        "status",
        "--porcelain",
        "--",
        "Dockerfile",
        ".dockerignore",
        "go.mod",
        "go.sum",
        "cmd",
        "internal",
        "contracts",
        "web",
        "seed",
        "compose.yaml",
        "deploy",
        capture=True,
    ):
        raise ValueError(
            "Use a clean checkout for release builds or --local for a rehearsal"
        )


def image_id(tag):
    return run("docker", "image", "inspect", "--format", "{{.Id}}", tag, capture=True)


def untag(tag):
    run("docker", "image", "rm", tag, check=False)


def tags_for(sha, nonce):
    return {name: f"pianoforma-qa-{nonce}/{name}:{sha}" for name in TARGETS}


def checksums(directory):
    sums = []
    for name in FILES:
        path = directory / name
        if not path.is_file() or path.is_symlink() or not path.stat().st_size:
            raise ValueError(f"Invalid release file {name}")
        with path.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        sums.append(f"{digest}  {name}\n")
    return "".join(sums)


def snapshot_seed(path, snapshot):
    shutil.copytree(ROOT / "seed", snapshot, symlinks=True)
    with tarfile.open(path, "w:gz") as archive:
        for entry in sorted(snapshot.rglob("*")):
            if entry.is_symlink() or not (entry.is_file() or entry.is_dir()):
                raise ValueError(f"Unexpected seed file {entry}")
            if entry.is_file():
                archive.add(
                    entry, arcname=entry.relative_to(snapshot.parent), recursive=False
                )


def smoke_local(endpoint, feature=FEATURE):
    # Never forward credentials intended for the shared demo to a local stack.
    saved = os.environ.copy()
    try:
        for key in ("DEMO_AUTH", "DEMO_CA"):
            os.environ.pop(key, None)
        os.environ["no_proxy"] = "127.0.0.1"
        verify("http://" + endpoint, feature)
    finally:
        os.environ.update(saved)
        if "no_proxy" not in saved:
            os.environ.pop("no_proxy", None)


def compose_test(project, tags, ids, scratch):
    # Compose receives the exact seed snapshot shipped alongside the tested images.
    services = {
        name: {"image": tag, "pull_policy": "never"} for name, tag in tags.items()
    }
    services["validate"] = services["migrate"]
    services["seed"]["volumes"] = [f"{scratch / 'seed'}:/seed:ro"]
    override = scratch / "override.json"
    override.write_text(json.dumps({"services": services}))
    env = {k: v for k, v in os.environ.items() if not k.startswith("COMPOSE_")}
    env.update(DB_PORT="0", STORAGE_PORT="0", API_PORT="0", PENDING_ALERT_AFTER="15m")
    for key in ("DB_PASSWORD", "APP_PASSWORD", "STORAGE_PASSWORD", "SIM_SECRET"):
        env[key] = secrets.token_hex(24)

    def compose(*args, **kwargs):
        return run(
            "docker",
            "compose",
            "--env-file",
            os.devnull,
            "-p",
            project,
            "-f",
            "compose.yaml",
            "-f",
            override,
            "--profile",
            "app",
            *args,
            env=env,
            **kwargs,
        )

    try:
        # Only the Postgres dependency may be pulled. Every built target has pull_policy=never.
        compose("up", "--no-build", "-d", "--wait", "--wait-timeout", "360")
        endpoint = compose("port", "web", "8080", capture=True)
        if not re.fullmatch(r"127\.0\.0\.1:[1-9][0-9]*", endpoint):
            raise RuntimeError("Expected a loopback web port")
        smoke_local(endpoint)
        if image_id(tags["admin"]) != ids["admin"]:
            raise RuntimeError("Unexpected admin image")
        status = compose(
            "run",
            "--rm",
            "--no-deps",
            "--pull",
            "never",
            "-T",
            "admin",
            "sales",
            "status",
            capture=True,
        )
        if json.loads(status).get("paused") is not False:
            raise RuntimeError("Unexpected admin response")
        for service in (
            "api",
            "web",
            "worker",
            "storage",
            "migrate",
            "seed",
            "validate",
        ):
            cid = compose("ps", "--all", "-q", service, capture=True)
            data = json.loads(run("docker", "inspect", cid, capture=True))[0]
            job = service in ("migrate", "seed", "validate")
            target = "migrate" if service == "validate" else service
            state = data["State"]
            if (
                data["Image"] != ids[target]
                or state["ExitCode"]
                or state["Status"] != ("exited" if job else "running")
            ):
                raise RuntimeError(f"Unexpected container image or state for {service}")
    except BaseException:
        compose("logs", "--tail=50", check=False)
        raise
    finally:
        compose("down", "--volumes", "--remove-orphans")


def verify_archive(path, tags, ids):
    # Reject extra local names before docker load could overwrite them.
    with tarfile.open(path, "r:") as archive:
        if "index.json" in archive.getnames():
            index = json.load(archive.extractfile("index.json"))
            for record in index["manifests"]:
                ref = record.get("annotations", {}).get("io.containerd.image.name")
                if ref and ref.removeprefix("docker.io/") not in tags.values():
                    raise ValueError("Unexpected OCI image name")
        manifest = archive.extractfile("manifest.json")
        if manifest is None:
            raise ValueError("Missing Docker archive manifest")
        archived = {}
        for record in json.load(manifest):
            config = archive.extractfile(record["Config"])
            if config is None:
                raise ValueError("Missing Docker image config")
            digest = "sha256:" + hashlib.file_digest(config, "sha256").hexdigest()
            for tag in record["RepoTags"]:
                tag = tag.removeprefix("docker.io/")
                if tag in archived:
                    raise ValueError("Duplicate Docker image")
                archived[tag] = digest
        if archived != {tag: ids[name] for name, tag in tags.items()}:
            raise ValueError("Docker archive does not match the tested images")


def build(output, sha, local):
    check_source(sha, local)
    output.parent.mkdir(parents=True, exist_ok=True)
    if output.is_symlink() or (output.exists() and any(output.iterdir())):
        raise ValueError("Use an empty output directory")
    nonce = secrets.token_hex(12)
    tags = tags_for(sha, nonce)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp, ExitStack() as cleanup:
        scratch = Path(tmp)
        stage = scratch / "package"
        stage.mkdir()
        snapshot_seed(stage / "seed.tar.gz", scratch / "seed")
        ids = {}
        for name, tag in tags.items():
            run(
                "docker",
                "build",
                "--platform=linux/amd64",
                "--provenance=false",
                "--target",
                name,
                "--label",
                f"org.opencontainers.image.revision={sha}",
                "-t",
                tag,
                ".",
            )
            cleanup.callback(untag, tag)
            ids[name] = image_id(tag)
        compose_test("pianoforma-qa-" + nonce, tags, ids, scratch)
        check_source(sha, local)
        run("docker", "save", "-o", stage / "images.tar", *tags.values())
        verify_archive(stage / "images.tar", tags, ids)
        metadata = dict(
            revision=sha,
            nonce=nonce,
            schema=schema_version(),
            feature=FEATURE,
            images=ids,
            local=local,
        )
        (stage / "manifest.json").write_text(json.dumps(metadata, indent=2) + "\n")
        (stage / "SHA256SUMS").write_text(checksums(stage))
        stage.rename(output)


def validate_registry(registry):
    host, _, project = registry.partition("/")
    domain, _, port = host.partition(":")
    if (
        not re.fullmatch(r"[a-z0-9]+(?:[.-][a-z0-9]+)*(?::[0-9]{1,5})?", host)
        or (port and not 1 <= int(port) <= 65535)
        or ("." not in domain and not port and domain != "localhost")
        or not re.fullmatch(r"[a-z0-9]+(?:[._/-][a-z0-9]+)*", project)
    ):
        raise ValueError("Expected an explicit registry host[:port]/project")


def validate_package(directory, sha):
    sums = directory / "SHA256SUMS"
    if sums.is_symlink() or sums.read_text() != checksums(directory):
        raise ValueError("Release checksum mismatch")
    metadata = json.loads((directory / "manifest.json").read_text())
    ids = metadata["images"]
    if (
        metadata["revision"] != sha
        or metadata["local"] is not False
        or metadata["schema"] != schema_version()
        or metadata["feature"] != FEATURE
        or not re.fullmatch("[a-f0-9]{24}", metadata["nonce"])
        or set(ids) != set(TARGETS)
        or any(not re.fullmatch(DIGEST, value) for value in ids.values())
    ):
        raise ValueError("Wrong revision, schema, feature or image set, or local build")
    tags = tags_for(sha, metadata["nonce"])
    verify_archive(directory / "images.tar", tags, ids)
    return metadata, tags


def push_digest(tag):
    output = run("docker", "push", tag, capture=True)
    matches = re.findall(r"\bdigest: (" + DIGEST + r") size: [0-9]+", output)
    if len(matches) != 1:
        raise RuntimeError(f"No unambiguous digest returned by registry for {tag}")
    return matches[0]


def publish(directory, sha, registry):
    validate_registry(registry)
    metadata, tags = validate_package(directory, sha)
    output = directory / "release.json"
    if output.exists() or output.is_symlink():
        raise ValueError("release.json already exists")
    destinations = {name: f"{registry}/{name}:{sha}" for name in tags}
    for tag in (*tags.values(), *destinations.values()):
        if run("docker", "image", "ls", "-q", tag, capture=True):
            raise ValueError(f"Local tag already exists: {tag}. Use an isolated runner")
    images = {}
    with ExitStack() as cleanup:
        run("docker", "load", "-i", directory / "images.tar")
        for tag in tags.values():
            cleanup.callback(untag, tag)
        for name, tag in tags.items():
            if image_id(tag) != metadata["images"][name]:
                raise RuntimeError(f"Loaded image does not match manifest for {name}")
        for name, dest in destinations.items():
            repo = f"{registry}/{name}"
            run("docker", "tag", metadata["images"][name], dest)
            cleanup.callback(untag, dest)
            if image_id(dest) != metadata["images"][name]:
                raise RuntimeError(f"Unexpected image for {dest}")
            images[name] = f"{repo}@{push_digest(dest)}"
    release = dict(
        revision=sha,
        schema=metadata["schema"],
        feature=metadata["feature"],
        images=images,
    )
    with output.open("x") as stream:
        json.dump(release, stream, indent=2)
        stream.write("\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    package = commands.add_parser("build")
    package.add_argument("--output", type=Path, required=True)
    package.add_argument(
        "--local",
        action="store_true",
        help="allow local edits and prohibit publication",
    )
    upload = commands.add_parser("publish")
    upload.add_argument("--input", type=Path, required=True)
    upload.add_argument("--registry", required=True)
    for command in (package, upload):
        command.add_argument("--sha", required=True)
    args = parser.parse_args()
    if not re.fullmatch("[a-f0-9]{40}", args.sha):
        parser.error("Expected a full lowercase Git SHA")
    if args.action == "build":
        build(args.output.absolute(), args.sha, args.local)
    else:
        publish(args.input.absolute(), args.sha, args.registry)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        main()
    except (
        OSError,
        ValueError,
        RuntimeError,
        LookupError,
        TypeError,
        subprocess.CalledProcessError,
        tarfile.TarError,
    ) as err:
        sys.exit(f"Release failed: {err}")
