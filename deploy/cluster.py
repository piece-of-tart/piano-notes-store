#!/usr/bin/env python3
"""Delivery from trusted runners. Job creation allows indirect namespace secret access."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import time

import yaml

from smoke import verify

ROOT = Path(__file__).parent / "k8s"
ORDER = ("api", "worker", "web")
IMAGES = {*ORDER, "migrate", "seed", "admin", "storage"}
FEATURE = "pianoforma.io/feature"
REVISION = "pianoforma.io/revision"


def validate_release(release, registry):
    if not re.fullmatch(
        r"[a-z0-9][a-z0-9.-]*(?::[0-9]+)?/[a-z0-9][a-z0-9_./-]*", registry
    ):
        raise ValueError("Set REGISTRY to an explicit trusted registry/project")
    if release["feature"] not in ("legacy", "duration") or not re.fullmatch(
        "[a-f0-9]{40}", release["revision"]
    ):
        raise ValueError("Invalid feature or revision")
    if type(release["schema"]) is not int or release["schema"] < 1:
        raise ValueError("Invalid schema")
    if set(release["images"]) != IMAGES:
        raise ValueError("Incomplete release")
    for name, image in release["images"].items():
        if not re.fullmatch(
            re.escape(f"{registry}/{name}@sha256:") + "[a-f0-9]{64}", image
        ):
            raise ValueError(f"Untrusted image or mutable reference for {name}")


def render(stage, release, host):
    raw = subprocess.check_output(["kubectl", "kustomize", str(ROOT / stage)])
    resources = list(yaml.safe_load_all(raw))
    for obj in resources:
        kind = obj["kind"]
        if kind in ("Deployment", "StatefulSet", "Job"):
            pod = obj["spec"]["template"]
            for c in pod["spec"]["containers"] + pod["spec"].get("initContainers", []):
                if c["name"] in IMAGES:
                    c["image"] = release["images"][c["name"]]
                if not re.fullmatch(r".+@sha256:[0-9a-f]{64}", c["image"]):
                    raise ValueError("Mutable image")
            if kind == "Deployment":
                obj["metadata"].setdefault("annotations", {}).update(
                    {FEATURE: release["feature"], REVISION: release["revision"]}
                )
        elif kind == "Ingress":
            host = host.split(":")[0]
            obj["spec"]["tls"][0]["hosts"] = [host]
            obj["spec"]["rules"][0]["host"] = host
    return resources


class Cluster:
    def __init__(self, context, host):
        if not context or not os.environ.get("KUBECONFIG"):
            raise ValueError("Supply KUBECONFIG and --context explicitly")
        self.context, self.host = context, host

    def kubectl(self, *args, data=None, timeout=90):
        cmd = ["kubectl", "--context", self.context, "-n", "pianoforma", *args]
        return (
            subprocess.check_output(cmd, input=data, timeout=timeout).decode().strip()
        )

    def apply(self, obj):
        print("Apply", obj["kind"], obj["metadata"]["name"], flush=True)
        self.kubectl("apply", "-f", "-", data=json.dumps(obj).encode())

    def get(self, resource):
        return json.loads(self.kubectl("get", resource, "-o", "json"))

    def rollout(self, resource):
        self.kubectl("rollout", "status", resource, "--timeout=330s", timeout=350)

    def job(self, release, kind, args=None, pack=None):
        job = next(
            item
            for item in render("jobs", release, self.host)
            if item["metadata"]["name"] == kind
        )
        name = f"{kind}-{release['revision'][:8]}-{secrets.token_hex(4)}"
        job["metadata"]["name"] = name
        if args is not None:
            job["spec"]["template"]["spec"]["containers"][0]["args"] = args
        print("Run", name, flush=True)
        self.kubectl("create", "-f", "-", data=json.dumps(job).encode())
        if pack:
            deadline = time.monotonic() + 60
            while not self.kubectl(
                "get", "pod", "-l", "job-name=" + name, "-o", "name"
            ):
                if time.monotonic() >= deadline:
                    raise TimeoutError("No seed pod appeared")
                time.sleep(1)
            self.kubectl(
                "wait",
                "--for=condition=Ready",
                "pod",
                "-l",
                "job-name=" + name,
                "--timeout=180s",
                timeout=200,
            )
            digest = hashlib.sha256(pack).hexdigest()
            self.kubectl(
                "exec",
                "-i",
                "job/" + name,
                "--",
                "sh",
                "-ec",
                f'cd /tmp; echo "{digest}  seed.tar.gz" >seed.sha256; cat >pack; mv pack seed.tar.gz',
                data=pack,
                timeout=180,
            )
        deadline = time.monotonic() + job["spec"]["activeDeadlineSeconds"] + 30
        while time.monotonic() < deadline:
            status = self.get("job/" + name).get("status", {})
            if any(
                c["type"] == "Failed" and c["status"] == "True"
                for c in status.get("conditions", [])
            ):
                raise RuntimeError("Inspect failed Job " + name)
            if status.get("succeeded"):
                print("Complete", name)
                return name
            time.sleep(2)
        raise TimeoutError(name)

    def snapshot(self):
        images, labels = {}, set()
        for name in ORDER:
            deploy = self.get("deployment/" + name)
            annotations = deploy["metadata"].get("annotations", {})
            labels.add((annotations.get(FEATURE), annotations.get(REVISION, "")))
            containers = deploy["spec"]["template"]["spec"]["containers"]
            images[name] = next(c["image"] for c in containers if c["name"] == name)
        if len(labels) == 1:
            feature, revision = labels.pop()
            if feature in ("duration", "legacy") and re.fullmatch(
                "[a-f0-9]{40}", revision
            ):
                return images, feature, revision
        return images, None, None

    def check_pods(self, name, image):
        pods = json.loads(
            self.kubectl(
                "get", "pods", "-l", "app.kubernetes.io/name=" + name, "-o", "json"
            )
        )
        live = [p for p in pods["items"] if not p["metadata"].get("deletionTimestamp")]
        desired = self.get("deployment/" + name)["spec"].get("replicas", 1)
        if len(live) != desired or not live:
            raise RuntimeError("Unexpected replica count for " + name)
        for pod in live:
            statuses = pod.get("status", {}).get("containerStatuses", [])
            status = next((c for c in statuses if c["name"] == name), {})
            actual = status.get("imageID", "")
            print(pod["metadata"]["name"], actual)
            if not status.get("ready") or not actual.endswith(image.split("@")[-1]):
                raise RuntimeError("Image or readiness mismatch on " + name)

    def verify_current(self, images, feature):
        # Deployment annotations change at PATCH time, before the pods roll out.
        if not feature:
            raise RuntimeError(
                "Interrupted release, roll back to a known good manifest first"
            )
        for name in ORDER:
            self.check_pods(name, images[name])
        verify("https://" + self.host, feature)

    def switch_one(self, name, image, feature, revision):
        patch = {
            "metadata": {"annotations": {FEATURE: feature, REVISION: revision}},
            "spec": {
                "template": {"spec": {"containers": [{"name": name, "image": image}]}}
            },
        }
        print("Deploy", name, image, flush=True)
        self.kubectl(
            "patch", "deployment/" + name, "--type=strategic", "-p", json.dumps(patch)
        )
        self.rollout("deployment/" + name)
        self.check_pods(name, image)

    def switch(self, images, feature, revision, order, *, restoring=False):
        failures = {}
        for name in order:
            try:
                self.switch_one(name, images[name], feature, revision)
            except Exception as exc:
                if not restoring:
                    raise
                # A stale frontend must not prevent restoring the backend.
                failures[name] = exc
                print("Restore failed:", name, exc, file=sys.stderr)
        if failures:
            raise RuntimeError(
                "Incomplete recovery, check deployments: " + ", ".join(failures)
            ) from next(iter(failures.values()))
        # A previously checked worker may have failed while web was rolling out.
        self.verify_current(images, feature)

    def deliver(self, release, rollback=False):
        previous, feature, revision = self.snapshot()
        for name, image in previous.items():
            repo = release["images"][name].split("@")[0]
            if not re.fullmatch(re.escape(repo) + "@sha256:[a-f0-9]{64}", image):
                raise ValueError("Unsafe rollback image for " + name)

        target = release["images"], release["feature"], release["revision"]
        try:
            self.verify_current(previous, feature)
        except Exception as exc:
            if not rollback:
                raise
            # Explicit recovery must work even when the previous release is broken.
            print("No healthy rollback point:", exc, file=sys.stderr)
            return self.switch(*target, ORDER[::-1], restoring=True)

        if not rollback:
            self.job(release, "migrate")
        order = ORDER[::-1] if rollback else ORDER
        try:
            self.switch(*target, order)
        except Exception:
            print("Deployment failed. Restoring previous digests.", file=sys.stderr)
            self.switch(previous, feature, revision, order[::-1], restoring=True)
            raise

    def install(self, release, pack):
        for obj in render("data", release, self.host):
            self.apply(obj)
        for name in ("db", "storage"):
            self.rollout("statefulset/" + name)
        self.job(release, "migrate", ["-runtime-role", "piano_app"])
        self.job(release, "seed", pack=pack)
        self.job(release, "migrate")
        for obj in render("app", release, self.host):
            self.apply(obj)
        for name in ORDER:
            self.rollout("deployment/" + name)
        self.verify_current(release["images"], release["feature"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action", choices=["render", "install", "deploy", "rollback", "admin"]
    )
    parser.add_argument("--release", type=Path, required=True)
    parser.add_argument("--host", required=True)
    parser.add_argument("--registry", default=os.environ.get("REGISTRY", ""))
    parser.add_argument("--context", default=os.environ.get("KUBE_CONTEXT"))
    parser.add_argument("--seed", type=Path)
    parser.add_argument("--seed-sha256")
    parser.add_argument("--admin", nargs="+")
    opts = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9]([a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?", opts.host):
        parser.error("Invalid host")
    release = json.loads(opts.release.read_text())
    validate_release(release, opts.registry)
    if opts.action == "render":
        for stage in ("bootstrap", "data", "jobs", "app"):
            print(
                yaml.safe_dump_all(
                    render(stage, release, opts.host),
                    explicit_start=True,
                    sort_keys=False,
                )
            )
        return
    cluster = Cluster(opts.context, opts.host)
    if opts.action == "install":
        if not opts.seed or not opts.seed_sha256:
            parser.error(
                "Installation requires the demo data package and its expected SHA-256"
            )
        pack = opts.seed.read_bytes()
        if not pack or hashlib.sha256(pack).hexdigest() != opts.seed_sha256:
            parser.error("Wrong seed checksum")
        cluster.install(release, pack)
    elif opts.action == "admin":
        if not opts.admin or opts.admin[0] not in ("grant", "sales"):
            parser.error("Provide --admin grant or --admin sales")
        name = cluster.job(release, "admin", opts.admin)
        print(cluster.kubectl("logs", "job/" + name))
    else:
        cluster.deliver(release, opts.action == "rollback")


if __name__ == "__main__":
    main()
