"""Pack the offline Linux/amd64 image set for both K3s nodes."""

import hashlib
import io
import json
from pathlib import Path
import re
import shutil
import sys
import tarfile

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent.parent
sys.path.insert(0, str(PROJECT))
from deploy.release import validate_package  # noqa: E402

CACHE = PROJECT / ".local/local-vms/cache"
PAYLOAD = Path("payload")
K3S_LAYER = "be5e04f4f5894e1d8e18110388c3b2f94e0f937d916dc5a06db4d9d06a98f3a6"


def blob(digest, directory=CACHE):
    if not re.fullmatch("sha256:[a-f0-9]{64}", digest):
        raise ValueError(f"Bad digest {digest}")
    path = directory / digest[7:]
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != path.name:
            raise ValueError(f"Wrong image content for {digest}")
    return path


def add_json(archive, name, data):
    raw = json.dumps(data).encode()
    info = tarfile.TarInfo(name)
    info.size = len(raw)
    archive.addfile(info, io.BytesIO(raw))


def write_archive(name, descriptors, directory=CACHE):
    # Preserve the index digest for PostgreSQL and the Alloy sidecar. Containerd
    # will select the native manifest even though other platforms are absent.
    seen = set()
    with tarfile.open(PAYLOAD / "images" / name, "w") as tar:

        def add(digest):
            if digest not in seen:
                file = blob(digest, directory)
                tar.add(file, "blobs/sha256/" + file.name)
                seen.add(digest)

        for root in descriptors:
            digest = root["digest"]
            add(digest)
            manifest = json.loads(blob(digest, directory).read_bytes())
            if "manifests" in manifest:
                native = next(
                    item
                    for item in manifest["manifests"]
                    if item.get("platform", {}).get("os") == "linux"
                    and item["platform"]["architecture"] == "amd64"
                )
                digest = native["digest"]
                add(digest)
                manifest = json.loads(blob(digest, directory).read_bytes())
            for part in [manifest["config"], *manifest["layers"]]:
                add(part["digest"])
        add_json(tar, "index.json", {"schemaVersion": 2, "manifests": descriptors})
        add_json(tar, "oci-layout", {"imageLayoutVersion": "1.0.0"})


def prepare_images(release, revision):
    meta, _ = validate_package(release, revision)
    (PAYLOAD / "images").mkdir(parents=True)
    with tarfile.open(blob("sha256:" + K3S_LAYER)) as tar:
        tar.extractall(
            "root", members=(m for m in tar if m.name.startswith("bin/")), filter="data"
        )
    infra = []
    for line in (HERE / "images.lock").read_text().splitlines():
        tag, digest = line.split()
        file = blob(digest)
        infra.append(
            {
                "digest": digest,
                "size": file.stat().st_size,
                "mediaType": json.loads(file.read_bytes())["mediaType"],
                "annotations": {"io.containerd.image.name": tag},
            }
        )
    write_archive("infra.tar", infra)
    # The release belongs only to this preparation. Keep the shared cache
    # limited to the public dependencies pinned above.
    layers = Path("release-layers")
    layers.mkdir()
    with tarfile.open(release / "images.tar") as tar:
        manifests = json.load(tar.extractfile("index.json"))["manifests"]
        for item in tar:
            if item.isfile() and re.fullmatch("blobs/sha256/[a-f0-9]{64}", item.name):
                dest = layers / Path(item.name).name
                with dest.open("xb") as stream:
                    shutil.copyfileobj(tar.extractfile(item), stream)
    result = {k: meta[k] for k in ("revision", "feature", "schema")}
    result["images"] = {}
    for entry in manifests:
        name = (
            entry["annotations"]["io.containerd.image.name"]
            .split("/")[-1]
            .split(":")[0]
        )
        digest = entry["digest"]
        if (
            json.loads(blob(digest, layers).read_bytes())["config"]["digest"]
            != meta["images"][name]
        ):
            raise ValueError(f"Image ID mismatch for {name}")
        repo = "airgap.test:5000/pianoforma/" + name
        entry["annotations"]["io.containerd.image.name"] = f"{repo}:{revision}"
        result["images"][name] = f"{repo}@{digest}"
    if result["images"].keys() != meta["images"].keys():
        raise ValueError("Incomplete image set")
    write_archive("piano.tar", manifests, layers)
    (PAYLOAD / "release.json").write_text(json.dumps(result, indent=2))
    shutil.copyfile(release / "seed.tar.gz", PAYLOAD / "seed.tar.gz")


if __name__ == "__main__":
    prepare_images(Path(sys.argv[1]), sys.argv[2])
