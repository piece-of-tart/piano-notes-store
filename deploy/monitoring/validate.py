"""Validate the wiring between the rendered charts and the app."""

from base64 import b64decode
import json
from pathlib import Path
import sys

import yaml


# Kubernetes treats an unquoted '=' matcher in operator schemas as a string.
Loader = getattr(yaml, "CSafeLoader", yaml.SafeLoader)
Loader.add_constructor("tag:yaml.org,2002:value", Loader.construct_scalar)


def documents(name):
    with (directory / (name + ".yaml")).open() as stream:
        return [d for d in yaml.load_all(stream, Loader=Loader) if d]


def require(condition, message):
    if not condition:
        raise SystemExit(message)


directory = Path(sys.argv[1])
# Use the operator's own schemas instead of ignoring custom resources.
for crd in documents("crds"):
    spec = crd["spec"]
    kind = spec["names"]["kind"].lower()
    for version in spec["versions"]:
        path = directory / f"{kind}-{version['name']}.json"
        path.write_text(json.dumps(version["schema"]["openAPIV3Schema"]))

stack = documents("stack")
extras = documents("extra")
prometheus = next(d["spec"] for d in stack if d["kind"] == "Prometheus")
for resource, selector in (
    ("ServiceMonitor", "serviceMonitor"),
    ("PrometheusRule", "rule"),
):
    meta = next(d["metadata"] for d in extras if d["kind"] == resource)
    labels = prometheus[selector + "Selector"]["matchLabels"]
    namespace = prometheus[selector + "NamespaceSelector"]["matchLabels"]
    require(labels.items() <= meta["labels"].items(), f"unselected {resource}")
    require(
        namespace["kubernetes.io/metadata.name"] == meta["namespace"],
        f"wrong {resource} namespace",
    )

monitor = next(d["spec"] for d in extras if d["kind"] == "ServiceMonitor")
with Path("../k8s/app/api.yaml").open() as stream:
    api = next(d for d in yaml.safe_load_all(stream) if d["kind"] == "Service")
require(
    monitor["selector"]["matchLabels"].items() <= api["metadata"]["labels"].items(),
    "API Service labels do not match ServiceMonitor",
)
require(
    monitor["endpoints"][0]["port"] in {port["name"] for port in api["spec"]["ports"]},
    "API Service port does not match ServiceMonitor",
)
require(
    not any(
        d["kind"] in {"ClusterRole", "ClusterRoleBinding"} for d in documents("alloy")
    ),
    "Alloy must not have cluster-wide permissions",
)

configs = {d["metadata"]["name"]: d["data"] for d in extras if d["kind"] == "ConfigMap"}
panels = json.loads(configs["piano-dashboard"]["pianoforma.json"])["panels"]
queries = [t["expr"] for panel in panels for t in panel["targets"]]
rules = [{"record": f"panel_{n}", "expr": expr} for n, expr in enumerate(queries)]
(directory / "panels.yaml").write_text(
    yaml.safe_dump({"groups": [{"name": "grafana", "rules": rules}]})
)
alerts = next(d["spec"] for d in extras if d["kind"] == "PrometheusRule")
(directory / "rules.yaml").write_text(yaml.safe_dump(alerts))
(directory / "config.alloy").write_text(configs["piano-alloy"]["config.alloy"])
loki = next(
    d["data"]["config.yaml"]
    for d in documents("loki")
    if "config.yaml" in d.get("data", {})
)
(directory / "loki-config.yaml").write_text(loki)
am = next(
    d["data"]["alertmanager.yaml"]
    for d in stack
    if "alertmanager.yaml" in d.get("data", {})
)
(directory / "alertmanager.yaml").write_bytes(b64decode(am))
