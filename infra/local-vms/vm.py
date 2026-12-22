"""Manage the disposable guests only through their private Unix sockets."""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import time

STATE = Path(__file__).resolve().parents[2] / ".local/local-vms"


def build_id():
    return hashlib.sha256(Path("build.id").read_bytes()).hexdigest()


def instance(role):
    return f"piano-qa-{role}-{build_id()[:16]}"


def qmp(role, command, **arguments):
    with socket.socket(socket.AF_UNIX) as channel:
        channel.settimeout(8)
        channel.connect(f"{role}.qmp")
        with channel.makefile("rb") as stream:
            if "QMP" not in json.loads(stream.readline()):
                raise RuntimeError("Not a QEMU control socket")
            for action, args in [
                ("qmp_capabilities", {}),
                ("query-name", {}),
                (command, arguments),
            ]:
                channel.sendall(
                    json.dumps({"execute": action, "arguments": args}).encode() + b"\n"
                )
                while True:
                    message = json.loads(stream.readline())
                    if "event" not in message:
                        break
                if "error" in message:
                    raise RuntimeError(message["error"])
                if action == "query-name" and message["return"]["name"] != instance(
                    role
                ):
                    raise RuntimeError("Unexpected QEMU instance")
            return message["return"]


def start(role):
    for file in [f"{role}.qmp", *(["wire", "verify.sock"] if role == "server" else [])]:
        if Path(file).exists():
            raise SystemExit(f"{file} already exists")
    server = role == "server"
    # No user-mode networking, port forwarding or host bridge. The only NIC
    # connects to a socket whose only other endpoint is the other VM.
    if len(os.fsencode(STATE / "verify.sock")) >= 108 or "," in str(STATE):
        raise SystemExit("Use a shorter path without commas for the Unix sockets")
    wire = f"stream,id=isolated,addr.type=unix,addr.path={STATE}/wire,server=" + (
        "on" if server else "off"
    )
    serial = (
        ["-serial", f"unix:{STATE}/verify.sock,server=on,wait=off"] if server else []
    )
    subprocess.run(
        [
            "qemu-system-x86_64",
            "-accel",
            "kvm",
            "-cpu",
            "host",
            "-smp",
            "4",
            "-m",
            "7168" if server else "8192",
            "-nodefaults",
            "-display",
            "none",
            "-no-reboot",
            "-kernel",
            "kernel",
            "-append",
            f"console=ttyS0 quiet root=/dev/vda rw init=/init net.ifnames=0 panic=2 qa-{role}",
            "-name",
            instance(role),
            "-drive",
            "file=root.raw,if=virtio,format=raw,snapshot=on",
            "-drive",
            "file=payload.raw,if=virtio,format=raw,readonly=on",
            "-netdev",
            wire,
            "-device",
            "virtio-net-pci,romfile=,netdev=isolated,mac=52:54:00:33:77:"
            + ("10" if server else "11"),
            "-serial",
            f"file:{role}.log",
            *serial,
            "-qmp",
            f"unix:{STATE}/{role}.qmp,server=on,wait=off",
            "-daemonize",
        ],
        check=True,
    )


def guest(task):
    if task == "install":
        for _ in range(120):
            if b"k3s-server pid" in Path("server.log").read_bytes():
                break
            time.sleep(0.5)
        else:
            raise TimeoutError("Server VM did not start")
    with socket.socket(socket.AF_UNIX) as channel:
        channel.settimeout(130 if task == "down" else 1200)
        channel.connect("verify.sock")
        channel.sendall((task + "\n").encode())
        with channel.makefile("r") as stream:
            for line in stream:
                if line.startswith("FINISHED "):
                    if int(line.split()[1]):
                        raise RuntimeError(f"Failed guest task: {task}")
                    return
                print(line.rstrip(), flush=True)
    raise RuntimeError("Unexpected guest disconnect")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action", choices=("start", "quit", "install", "check", "drill", "clean")
    )
    parser.add_argument("role", choices=("server", "agent"), nargs="?")
    args = parser.parse_args()
    role = args.role
    if (args.action in ("start", "quit")) != bool(role):
        parser.error("Only start and quit require a VM role")
    if (
        STATE.resolve() != STATE
        or STATE.stat().st_mode & 0o077
        or STATE.stat().st_uid != os.getuid()
    ):
        raise SystemExit("Expected private .local/local-vms directory")
    os.chdir(STATE)
    lock = os.open(".", os.O_RDONLY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        run(args.action, role)
    finally:
        os.close(lock)


def run(action, role):
    for name in (
        "server.qmp",
        "agent.qmp",
        "server.log",
        "agent.log",
        "verify.sock",
        "build.id",
        "wire",
        "root.raw",
        "payload.raw",
        "kernel",
    ):
        if Path(name).is_symlink():
            raise SystemExit("Unexpected symlink: " + name)
    if not Path("build.id").is_file():
        raise SystemExit("Run prepare.sh first")
    if os.environ.get("PIANO_VM_BUILD", build_id()) != build_id():
        raise SystemExit("Terraform state and prepared VM disks differ")
    if action == "start":
        start(role)
    elif action == "quit":
        if Path(f"{role}.qmp").is_socket():
            qmp(role, "quit")
            for _ in range(100):
                if not Path(f"{role}.qmp").exists():
                    return
                time.sleep(0.1)
            raise TimeoutError("Guest did not shut down")
    elif action == "clean":
        if any(
            Path(name).exists()
            for name in ("server.qmp", "agent.qmp", "wire", "verify.sock")
        ):
            raise SystemExit("Destroy both guests first")
        if len(Path("build.id").read_text().strip()) != 32:
            raise SystemExit("Unexpected build id")
        for filename in ("root.raw", "payload.raw", "kernel", "build.id"):
            Path(filename).unlink(missing_ok=True)
    elif action == "drill":
        guest("check")
        # A stopped guest cannot drain the stream. Disconnect before pausing
        # and always restore the wire even if Kubernetes misses the transition.
        qmp("server", "set_link", name="isolated", up=False)
        try:
            qmp("agent", "stop")
            try:
                print("QMP agent", qmp("agent", "query-status"), flush=True)
                guest("down")
            finally:
                qmp("agent", "cont")
        finally:
            qmp("server", "set_link", name="isolated", up=True)
        print("QMP agent", qmp("agent", "query-status"), flush=True)
        time.sleep(3)
        guest("check")
    else:
        guest(action)


if __name__ == "__main__":
    main()
