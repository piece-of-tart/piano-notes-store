"""Check dependencies of the actual Go builds without considering test fixtures."""

from pathlib import Path
import subprocess
import sys


def dependencies():
    graph = subprocess.check_output(
        [
            "go",
            "list",
            "-mod=readonly",
            "-f",
            '{{.ImportPath}} {{join .Deps " "}}',
            "./cmd/...",
            "./internal/...",
            "./contracts/...",
        ],
        text=True,
    )
    return {package: set(deps) for package, *deps in map(str.split, graph.splitlines())}


def main():
    module = Path("go.mod").read_text().split()[1]
    graph = dependencies()
    # Restrict capabilities instead of maintaining an exhaustive package list.
    roles = {
        "api": {"assets", "market", "platform/objectstore", "reconcile"},
        "worker": {"assets", "jobs", "market", "media", "platform/objectstore"},
        "migrate": {"migrations"},
        "seed": {
            "assets",
            "bootstrap",
            "market",
            "media",
            "platform/objectstore",
            "seeddata",
        },
        "admin": {"market", "reconcile"},
    }
    prefix = module + "/internal/"
    restricted = set().union(*roles.values(), {"testseed"})
    violations = []
    for command, allowed in roles.items():
        name = f"{module}/cmd/{command}"
        deps = graph[name]
        for package in sorted(restricted - allowed):
            if prefix + package in deps:
                violations.append(f"{name} depends on {prefix}{package}")

    # The pure order model and wire types must stay usable in isolation.
    for package in ("internal/checkout", "contracts"):
        name = f"{module}/{package}"
        for dep in sorted(graph[name]):
            if dep in {"net/http", "database/sql", "os/exec"} or dep.startswith(prefix):
                violations.append(f"{name} depends on {dep}")
    if violations:
        sys.exit("\n".join(violations))
    print("Go process and domain dependencies verified")


if __name__ == "__main__":
    main()
