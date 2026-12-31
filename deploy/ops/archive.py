"""Integrity checks shared by the read-only backup and the isolated restore."""

from hashlib import file_digest, sha256
import json
from pathlib import PurePosixPath
import re
import tarfile


TABLES = r"""
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT format('SELECT %L; COPY (SELECT to_jsonb(t)::text AS row FROM public.%I t ORDER BY to_jsonb(t)::text COLLATE "C") TO STDOUT;', tablename, tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
SELECT format('SELECT %L, last_value, is_called FROM public.%I;', sequencename, sequencename)
FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename
\gexec
COMMIT;
"""

EDITION = re.compile(r"(demo|uploads)/[a-zA-Z0-9-]+")
ASSET = re.compile(
    r"assets/[a-zA-Z0-9-]+/(original|(thumbnail|small|medium|large)\.webp)"
)
FILES = ("db.dump", "objects.tar")


def file_hash(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size == 0:
        raise ValueError(f"Missing regular file {path.name}")
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def objects_in(path):
    result = {}
    seen = set()
    with tarfile.open(path, "r:") as archive:
        for member in archive:
            name = member.name
            key = PurePosixPath(name)
            if (
                not key.parts
                or key.parts[0] not in ("data", "meta")
                or ".." in key.parts
                or str(key) != name
                or name in seen
                or "\n" in name
                or "\\" in name
            ):
                raise ValueError("Unsafe object archive path")
            seen.add(name)
            if member.isdir():
                continue
            if not member.isfile() or member.issparse():
                raise ValueError("Unexpected object archive entry")
            with archive.extractfile(member) as stream:
                result[name] = file_digest(stream, "sha256").hexdigest()
    if not any(n.startswith("data/scores/") for n in result) or "meta" not in seen:
        raise ValueError("Missing bucket or object metadata directory")
    return result


def compare_objects(rows, expected):
    actual = {}
    for row in rows.splitlines():
        checksum, name = row.split("  ", 1)
        if name in actual:
            raise ValueError("Duplicate object")
        actual[name] = checksum
    if actual != expected:
        raise ValueError("Object store changed or does not match the archive")


def verify_links(sql, objects):
    """Check editions and originals independently from the archive checksum."""
    empty = sha256(b"").hexdigest()
    editions = sql(
        "SELECT DISTINCT prefix,pages FROM scores WHERE prefix<>''"
    ).splitlines()
    for row in editions:
        prefix, pages = row.split("|")
        if not EDITION.fullmatch(prefix):
            raise ValueError("Unexpected edition key")
        files = ["score.pdf", "score.mid"]
        if int(pages) > 0:
            files.extend(["full.json", "preview.png", "preview.json"])
        for name in files:
            if objects.get(f"data/scores/{prefix}/{name}", empty) == empty:
                raise ValueError("Missing or empty edition file")
    images = sql("""SELECT original_key,checksum FROM media_assets
        UNION ALL SELECT object_key,checksum FROM media_variants""").splitlines()
    for row in images:
        key, digest = row.split("|")
        if (
            not ASSET.fullmatch(key)
            or digest == empty
            or objects.get("data/scores/" + key) != digest
        ):
            raise ValueError("Missing or altered media object")
    broken = sql("""SELECT count(*) FROM media_assets a WHERE status='ready'
        AND (SELECT count(*) FROM media_variants WHERE asset_id=a.id)<>4""")
    if broken != "0":
        raise ValueError("Ready asset missing image variants")
    if (
        sql("""SELECT count(*) FROM purchases p LEFT JOIN orders o ON o.id=p.order_id
        WHERE o.id IS NULL OR (o.buyer_id, o.score_id, o.status) IS DISTINCT FROM
        (p.buyer_id,p.score_id,'paid'::text)""")
        != "0"
    ):
        raise ValueError("Purchase not backed by a matching paid order")
    purchases = int(sql("SELECT count(*) FROM purchases"))
    revisions = int(
        sql("""SELECT count(*) FROM purchases p JOIN scores old ON old.id=p.score_id
        WHERE EXISTS(SELECT FROM scores newer WHERE newer.work_id=old.work_id
        AND newer.published_at>old.published_at)""")
    )
    return dict(
        editions=len(editions),
        images=len(images),
        purchases=purchases,
        purchases_before_update=revisions,
    )


def verify_backup(directory, expected):
    path = directory / "backup.json"
    if file_hash(path) != expected:
        raise ValueError("Unexpected backup manifest digest")
    manifest = json.loads(path.read_bytes())
    if manifest["version"] != 1 or manifest["files"] != {
        n: file_hash(directory / n) for n in FILES
    }:
        raise ValueError("Unsupported or damaged backup")
    return manifest, objects_in(directory / "objects.tar")
