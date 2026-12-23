#!/usr/bin/env python3
"""Read-only backup from a quiesced deployment. Restore only into a new private namespace."""

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
from hashlib import file_digest, sha256
import json
import os
from pathlib import Path
import re
import secrets
import selectors
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from cluster import FEATURE, REVISION, render, validate_release  # noqa: E402
from ops import archive  # noqa: E402
from release import smoke_local, validate_registry  # noqa: E402

SOURCE = "pianoforma"
LABEL = "pianoforma.io/recovery"
APP = "app.kubernetes.io/name"
DATA = ("db", "storage")
CLAIMS = ("database-db-0", "objects-storage-0")


class Context:
    def __init__(self, context, namespace):
        if not context or not os.getenv("KUBECONFIG"):
            raise ValueError("Set KUBECONFIG and --context explicitly")
        self.namespace = namespace
        self.cli = ["kubectl", "--context", context, "-n", namespace]

    def run(self, *args, data=None, stdin=None, stdout=subprocess.PIPE):
        return subprocess.run(
            [*self.cli, *args],
            input=data,
            stdin=stdin,
            stdout=stdout,
            check=True,
            timeout=900,
        ).stdout

    def get(self, resource, *args):
        return json.loads(self.run("get", resource, *args, "-o", "json"))

    def sql(self, stmt, stdout=subprocess.PIPE):
        result = self.run(
            "exec",
            "-i",
            "db-0",
            "--",
            "psql",
            "-XqAt",
            "-U",
            "piano",
            "-d",
            "piano",
            "-v",
            "ON_ERROR_STOP=1",
            data=stmt.encode(),
            stdout=stdout,
        )
        if result is not None:
            return result.decode().strip()

    def table_hash(self):
        with tempfile.TemporaryFile() as temp:
            self.sql(archive.TABLES, stdout=temp)
            temp.seek(0)
            return file_digest(temp, "sha256").hexdigest()

    def claims(self):
        claims = {}
        for name in CLAIMS:
            pvc = self.get("pvc/" + name)
            if pvc["status"]["phase"] != "Bound":
                raise RuntimeError(f"Unbound PVC {name}")
            claims[name] = dict(
                uid=pvc["metadata"]["uid"],
                volume=pvc["spec"]["volumeName"],
                storageClass=pvc["spec"].get("storageClassName"),
                capacity=pvc["status"]["capacity"]["storage"],
            )
        return claims

    def compare_files(self, expected):
        command = "cd /storage && find data meta -type f -exec sha256sum {} +"
        result = self.run("exec", "storage-0", "--", "sh", "-ec", command)
        archive.compare_objects(result.decode(), expected)


def database_version(sql, runtime):
    # A rollback may leave newer, additive DDL. Keep the actual version
    # separate from the binary's supported version, as in schema.Check.
    history = sql("""SELECT count(*),coalesce(max(version),0),coalesce(max(min_runtime),1)
                     FROM schema_migrations""")
    applied, current, minimum = map(int, history.split("|"))
    if applied != current or not minimum <= runtime <= current:
        raise RuntimeError(
            "Incomplete migration history or incompatible release schema"
        )
    return current


def quiescent(source, release):
    for target in ("api", "web", "worker", "storage"):
        kind = "statefulset" if target == "storage" else "deployment"
        obj = source.get(f"{kind}/{target}")
        container = obj["spec"]["template"]["spec"]["containers"][0]
        if target in ("api", "worker") and obj["spec"]["replicas"] != 0:
            raise RuntimeError("Pause API and worker before the backup")
        if container["image"] != release["images"][target]:
            raise RuntimeError(f"Supply the actual deployed digest for {target}")
        if kind == "deployment":
            annotations = obj["metadata"].get("annotations", {})
            if (
                annotations.get(FEATURE) != release["feature"]
                or annotations.get(REVISION) != release["revision"]
            ):
                raise RuntimeError(f"Inconsistent release metadata for {target}")
    for pod in source.get("pods")["items"]:
        if pod["status"]["phase"] not in ("Succeeded", "Failed") and pod["metadata"][
            "labels"
        ].get(APP) not in (*DATA, "web"):
            raise RuntimeError("Unexpected active writer or Job")
    if (
        source.sql("""SELECT (SELECT count(*) FROM scores WHERE state='processing')+
                  (SELECT count(*) FROM media_assets WHERE status IN ('pending','processing') AND deleted_at IS NULL)""")
        != "0"
    ):
        raise RuntimeError("Drain background jobs before stopping worker")
    return database_version(source.sql, release["schema"])


def deployed_release(source, release, registry):
    # Day-two deploys change only api, worker and web. Preserve the digest
    # of the storage instance that actually wrote this POSIX/sidecar tree.
    validate_registry(registry)
    validate_release(release, registry)
    container = source.get("pod/storage-0")["spec"]["containers"][0]
    snapshot = {
        **release,
        "images": {**release["images"], "storage": container["image"]},
    }
    validate_release(snapshot, registry)
    if snapshot != release:
        print("Recording running storage image", container["image"])
    return snapshot


def restore_release(release, registry, mirror):
    # The source repository is independently trusted. Only an explicit
    # destination may replace its address, never its image names or digests.
    validate_registry(registry)
    validate_release(release, registry)
    if mirror is None:
        return release
    validate_registry(mirror)
    images = {
        target: mirror + ref.removeprefix(registry)
        for target, ref in release["images"].items()
    }
    relocated = {**release, "images": images}
    validate_release(relocated, mirror)
    return relocated


def backup(source, release, output, require_purchase):
    schema = quiescent(source, release)
    claims = source.claims()
    db_image = source.get("pod/db-0")["spec"]["containers"][0]["image"]
    digest = source.table_hash()
    output.parent.mkdir(exist_ok=True, parents=True)
    if output.exists():
        raise ValueError("Backup destination already exists")
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        stage = Path(tmp) / "snapshot"
        stage.mkdir(mode=0o700)
        with (stage / "db.dump").open("xb") as stream:
            source.run(
                "exec",
                "db-0",
                "--",
                "pg_dump",
                "-Fc",
                "-U",
                "piano",
                "-d",
                "piano",
                stdout=stream,
            )
        with (stage / "objects.tar").open("xb") as stream:
            source.run(
                "exec",
                "storage-0",
                "--",
                "tar",
                "-C",
                "/storage",
                "-cf",
                "-",
                "data",
                "meta",
                stdout=stream,
            )
        files = archive.objects_in(stage / "objects.tar")
        source.compare_files(files)
        summary = archive.verify_links(source.sql, files)
        if require_purchase and not summary["purchases_before_update"]:
            raise ValueError("Expected an older purchase followed by a newer edition")
        if (
            quiescent(source, release) != schema
            or source.table_hash() != digest
            or source.claims() != claims
        ):
            raise RuntimeError("Source changed during backup")
        manifest = dict(
            version=1,
            created=datetime.now(timezone.utc).isoformat(),
            release=release,
            database_schema=schema,
            claims=claims,
            db_image=db_image,
            summary=summary,
            tables=digest,
            files={name: archive.file_hash(stage / name) for name in archive.FILES},
        )
        path = stage / "backup.json"
        path.write_text(json.dumps(manifest, indent=2) + "\n")
        checksum = archive.file_hash(path)
        stage.rename(output)
    print("Verified backup", summary)
    print("backup.json SHA-256", checksum)


def isolated_resources(stage, namespace, release):
    # Allow-list resource kinds. No Ingress, credentials, RBAC bindings, Jobs or workers.
    allowed = {
        "bootstrap": {"ServiceAccount", "NetworkPolicy", "ConfigMap"},
        "data": {"StatefulSet", "Service"},
        "app": {"Deployment", "Service", "PodDisruptionBudget"},
    }
    for obj in render(stage, release, "unused.invalid"):
        name = obj["metadata"]["name"]
        kind = obj["kind"]
        if kind not in allowed[stage] or name in ("deploy", "worker"):
            continue
        if kind == "NetworkPolicy":
            if name == "web":
                continue
            if name == "api":
                obj["spec"]["ingress"][0]["from"] = [
                    {"podSelector": {"matchLabels": {APP: "web"}}}
                ]
        if kind == "Service" and obj["spec"].get("type", "ClusterIP") != "ClusterIP":
            raise ValueError("Public service not allowed")
        obj["metadata"]["namespace"] = namespace
        yield obj


class Drill(Context):
    def __init__(self, context):
        super().__init__(context, "pianoforma-recovery-" + secrets.token_hex(6))
        self.uid = None

    def create(self, obj):
        return json.loads(
            self.run("create", "-f", "-", "-o", "json", data=json.dumps(obj).encode())
        )

    def guard(self):
        meta = self.get("namespace/" + self.namespace)["metadata"]
        if (
            not self.uid
            or self.uid != meta["uid"]
            or meta["labels"].get(LABEL) != "true"
        ):
            raise RuntimeError("Not the isolated namespace created for this drill")

    def initialize(self, release):
        ns = self.create(
            {
                "apiVersion": "v1",
                "kind": "Namespace",
                "metadata": {
                    "name": self.namespace,
                    "labels": {
                        LABEL: "true",
                        "pod-security.kubernetes.io/enforce": "restricted",
                    },
                },
            }
        )
        self.uid = ns["metadata"]["uid"]
        print("Created private namespace", self.namespace, "UID", self.uid, flush=True)
        self.guard()
        for obj in isolated_resources("bootstrap", self.namespace, release):
            self.create(obj)
        self.create(
            {
                "apiVersion": "networking.k8s.io/v1",
                "kind": "NetworkPolicy",
                "metadata": {"name": "private-egress"},
                "spec": {
                    "podSelector": {},
                    "policyTypes": ["Egress"],
                    "egress": [
                        {"to": [{"podSelector": {}}]},
                        {
                            "to": [
                                {
                                    "namespaceSelector": {
                                        "matchLabels": {
                                            "kubernetes.io/metadata.name": "kube-system"
                                        }
                                    }
                                }
                            ],
                            "ports": [
                                {"protocol": p, "port": 53} for p in ("TCP", "UDP")
                            ],
                        },
                    ],
                },
            }
        )
        for name, key in {
            "owner": "PGPASSWORD",
            "runtime": "PGPASSWORD",
            "bucket": "STORAGE_PASSWORD",
            "signing": "SIM_SECRET",
        }.items():
            self.create(
                {
                    "apiVersion": "v1",
                    "kind": "Secret",
                    "metadata": {"name": name},
                    "stringData": {key: secrets.token_hex(32)},
                }
            )

    def wait(self, obj):
        self.run("rollout", "status", obj, "--timeout=330s")

    def restore_data(self, directory, manifest, objects):
        self.guard()
        for obj in isolated_resources("data", self.namespace, manifest["release"]):
            if obj["kind"] == "StatefulSet" and obj["metadata"]["name"] == "db":
                if (
                    obj["spec"]["template"]["spec"]["containers"][0]["image"]
                    != manifest["db_image"]
                ):
                    raise ValueError("Use the matching PostgreSQL image and manifests")
            self.create(obj)
        for name in DATA:
            self.wait("statefulset/" + name)
        claims = self.claims()
        for name, claim in claims.items():
            if (
                claim["uid"] == manifest["claims"][name]["uid"]
                or claim["volume"] == manifest["claims"][name]["volume"]
            ):
                raise RuntimeError("Refusing to reuse a source volume")
        if self.sql("SELECT count(*) FROM pg_tables WHERE schemaname='public'") != "0":
            raise RuntimeError("Refusing to restore into non-empty database")
        if self.run(
            "exec",
            "storage-0",
            "--",
            "find",
            "/storage/data",
            "/storage/meta",
            "-type",
            "f",
            "-print",
            "-quit",
        ):
            raise RuntimeError("Refusing to restore into non-empty object storage")
        self.guard()
        with (directory / "db.dump").open("rb") as stream:
            self.run(
                "exec",
                "-i",
                "db-0",
                "--",
                "pg_restore",
                "--single-transaction",
                "-U",
                "piano",
                "-d",
                "piano",
                stdin=stream,
            )
        with (directory / "objects.tar").open("rb") as stream:
            self.run(
                "exec",
                "-i",
                "storage-0",
                "--",
                "tar",
                "--no-same-owner",
                "-C",
                "/storage",
                "-xf",
                "-",
                stdin=stream,
            )
        self.check_data(manifest, objects, claims)
        # Recreate Pods independently and prove they retained the same bound PVCs.
        for name in DATA:
            self.guard()
            old = self.get(f"pod/{name}-0")["metadata"]["uid"]
            self.run("rollout", "restart", "statefulset/" + name)
            self.wait("statefulset/" + name)
            if old == self.get(f"pod/{name}-0")["metadata"]["uid"]:
                raise RuntimeError(f"{name} pod was not replaced")
        self.check_data(manifest, objects, claims)

    def check_data(self, manifest, objects, claims):
        runtime = manifest["release"]["schema"]
        if database_version(self.sql, runtime) != manifest.get(
            "database_schema", runtime
        ):
            raise RuntimeError("Unexpected restored schema")
        if self.table_hash() != manifest["tables"] or self.claims() != claims:
            raise RuntimeError("Table, sequence or volume mismatch")
        self.compare_files(objects)
        if archive.verify_links(self.sql, objects) != manifest["summary"]:
            raise RuntimeError("Edition, purchase or media mismatch")
        print(
            "Verified tables, sequences, objects and PVCs",
            manifest["summary"],
            flush=True,
        )

    @contextmanager
    def web_port(self):
        with subprocess.Popen(
            [*self.cli, "port-forward", "--address=127.0.0.1", "svc/web", ":8080"],
            stdout=subprocess.PIPE,
        ) as proc:
            try:
                with selectors.DefaultSelector() as selector:
                    selector.register(proc.stdout, selectors.EVENT_READ)
                    if not selector.select(timeout=45):
                        raise TimeoutError("Port forwarding unavailable")
                line = proc.stdout.readline().decode().strip()
                match = re.fullmatch(
                    r"Forwarding from (127\.0\.0\.1:[0-9]+) -> 8080", line
                )
                if not match:
                    raise RuntimeError("Unexpected port forward")
                yield match[1]
            finally:
                proc.terminate()

    def ready_api(self):
        ready = {}
        for pod in self.get("pods", "-l", APP + "=api")["items"]:
            meta = pod["metadata"]
            if not meta.get("deletionTimestamp") and any(
                cond["type"] == "Ready" and cond["status"] == "True"
                for cond in pod["status"].get("conditions", [])
            ):
                ready[meta["uid"]] = meta["name"]
        return ready

    def failover(self, endpoint):
        self.guard()
        initial = self.ready_api()
        if len(initial) != 2:
            raise RuntimeError("Expected two Ready API replicas")
        uid, name = next(iter(initial.items()))
        eviction = {
            "apiVersion": "policy/v1",
            "kind": "Eviction",
            "metadata": {"name": name, "namespace": self.namespace},
            "deleteOptions": {"preconditions": {"uid": uid}},
        }
        self.run(
            "create",
            "--raw",
            f"/api/v1/namespaces/{self.namespace}/pods/{name}/eviction",
            "-f",
            "-",
            data=json.dumps(eviction).encode(),
        )
        failures = checks = 0
        client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            checks += 1
            try:
                with client.open(
                    "http://" + endpoint + "/api/scores?limit=1", timeout=3
                ) as response:
                    if not json.load(response)["items"]:
                        failures += 1
            except (OSError, ValueError, KeyError):
                failures += 1
            ready = self.ready_api()
            if (
                len(ready) == 2
                and uid not in ready
                and len(initial.keys() & ready.keys()) == 1
            ):
                print(
                    "API replacement", name, "HTTP probes", checks, "failed", failures
                )
                if failures:
                    raise RuntimeError("Request failures during API replacement")
                return
            time.sleep(0.5)
        raise TimeoutError("API replica not replaced")

    def check_application(self, release):
        self.guard()
        for obj in isolated_resources("app", self.namespace, release):
            self.create(obj)
        for target in ("api", "web"):
            self.wait("deployment/" + target)
        with self.web_port() as endpoint:
            smoke_local(endpoint, release["feature"])
            check_article(endpoint, self.sql)
            check_private_file(endpoint, self.sql)
            self.failover(endpoint)
            smoke_local(endpoint, release["feature"])


def check_article(endpoint, sql):
    row = sql("""SELECT json_build_object('slug',e.slug,'revision',e.revision,
                 'assetId',e.asset_id,'body',e.body,'checksum',v.checksum)
                 FROM editorial_entries e JOIN media_variants v ON v.asset_id=e.asset_id
                 WHERE e.kind='article' AND NOT e.archived AND v.name='small'
                 ORDER BY e.slug LIMIT 1""")
    if not row:
        raise ValueError("Expected a published article with artwork")
    expected = json.loads(row)
    digest = expected.pop("checksum")
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with client.open(f"http://{endpoint}/api/editorial", timeout=10) as response:
        items = json.load(response)["items"]
    if not any(
        item["kind"] == "article" and all(item.get(k) == v for k, v in expected.items())
        for item in items
    ):
        raise RuntimeError("Published article differs from backup")
    path = f"/media/images/{int(expected['assetId'])}/small"
    with client.open(f"http://{endpoint}{path}", timeout=10) as response:
        if sha256(response.read()).hexdigest() != digest:
            raise RuntimeError("Published image differs from backup")


def check_private_file(endpoint, sql):
    edition = sql("""SELECT s.id FROM scores s LEFT JOIN purchases p ON p.score_id=s.id
                WHERE s.price>0 AND s.pages>0 ORDER BY p.purchased_at NULLS LAST,s.id LIMIT 1""")
    if not re.fullmatch("[0-9a-f-]{36}", edition):
        raise ValueError("Expected a paid edition")
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with client.open(f"http://{endpoint}/api/media/{edition}/pdf", timeout=10):
            raise RuntimeError("Anonymous access to private file")
    except urllib.error.HTTPError as error:
        error.close()
        if error.code != 403:
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    save = commands.add_parser("backup")
    save.add_argument("--release", type=Path, required=True)
    save.add_argument("--output", type=Path, required=True)
    save.add_argument("--require-purchase", action="store_true")
    restore = commands.add_parser("restore")
    restore.add_argument("--input", type=Path, required=True)
    restore.add_argument("--sha256", required=True)
    restore.add_argument(
        "--mirror",
        help="optional trusted registry/project containing the same immutable digests",
    )
    for sub in (save, restore):
        sub.add_argument("--context", required=True)
        sub.add_argument("--registry", required=True)
    args = parser.parse_args()
    if args.action == "backup":
        release = json.loads(args.release.read_text())
        source = Context(args.context, SOURCE)
        snapshot = deployed_release(source, release, args.registry)
        backup(source, snapshot, args.output, args.require_purchase)
    else:
        manifest, objects = archive.verify_backup(args.input, args.sha256)
        manifest["release"] = restore_release(
            manifest["release"], args.registry, args.mirror
        )
        drill = Drill(args.context)
        drill.initialize(manifest["release"])
        drill.restore_data(args.input, manifest, objects)
        drill.check_application(manifest["release"])


if __name__ == "__main__":
    os.umask(0o077)
    main()
