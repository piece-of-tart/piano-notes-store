"""Read-only external checks shared by delivery, rollback and recovery drills."""

import base64
import json
import os
import ssl
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # Never forward the demo password to another host.


def verify(base, feature):
    url = urllib.parse.urlsplit(base)
    if (
        url.scheme != "https"
        and not (url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1"))
    ) or (
        not url.hostname
        or url.username
        or url.password
        or url.path not in ("", "/")
        or url.query
        or url.fragment
    ):
        raise ValueError("Expected an HTTPS origin or local test address")
    auth = os.environ.get("DEMO_AUTH")
    headers = {}
    ctx = ssl.create_default_context(cafile=os.environ.get("DEMO_CA") or None)
    client = urllib.request.build_opener(
        NoRedirect(), urllib.request.HTTPSHandler(context=ctx)
    )

    def get(path, status=200):
        req = urllib.request.Request(base.rstrip("/") + path, headers=headers)
        try:
            with client.open(req, timeout=15) as result:
                data = result.read(8 * 1024 * 1024)
                code = result.status
        except urllib.error.HTTPError as error:
            code = error.code
            error.close()
            data = b""
        if code != status:
            raise RuntimeError(f"{path} returned {code}, expected {status}")
        return data

    if url.scheme == "https":
        if not auth or ":" not in auth:
            raise ValueError("Supply DEMO_AUTH for the private demo")
        get("/", 401)
        get("/api/scores?limit=1", 401)
        headers["Authorization"] = "Basic " + base64.b64encode(auth.encode()).decode()

    if b"<html" not in get("/") or get("/admin") != get("/"):
        raise RuntimeError("SPA entry point missing")
    get("/metrics", 404)
    get("/ready", 404)
    search = urllib.parse.urlencode({"q": "Бетховен", "limit": 1})
    item = json.loads(get("/api/scores?" + search))["items"][0]
    edition = urllib.parse.quote(item["id"], safe="")
    if not get(f"/api/media/{edition}/preview.png").startswith(b"\x89PNG"):
        raise RuntimeError("No sheet preview")
    cover = get(f"/media/images/{int(item['cover'])}/small")
    if cover[:4] != b"RIFF" or cover[8:12] != b"WEBP":
        raise RuntimeError("Missing WebP artwork")
    if not any(
        item["kind"] == "article" for item in json.loads(get("/api/editorial"))["items"]
    ):
        raise RuntimeError("No published articles")
    path = "/api/scores?sort=duration&limit=5"
    if feature == "legacy":
        get(path, 400)
    elif feature == "duration":
        values = [v["durationMs"] for v in json.loads(get(path))["items"]]
        if (
            len(values) != 5
            or any(type(v) is not int or v <= 0 for v in values)
            or values != sorted(values)
        ):
            raise RuntimeError(f"Unexpected duration order {values}")
        print(f"Durations (ms) {values}")
    else:
        raise ValueError("Unknown release feature")
    print(f"External smoke passed ({feature})")
