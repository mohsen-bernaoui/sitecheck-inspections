"""End-to-end check against a running server with demo data: python scripts/smoke.py [base-url]"""

import json
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8600"


def call(method, path, body=None, token=None, expect=200, content_type="application/json"):
    data = body if isinstance(body, bytes) else None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(BASE + path, method=method, data=data, headers={"Content-Type": content_type})
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            status, raw = response.status, response.read()
    except urllib.error.HTTPError as error:
        status, raw = error.code, error.read()
    assert status == expect, f"{method} {path}: expected {expect}, got {status}: {raw[:300]!r}"
    if raw[:1] in (b"{", b"["):
        return json.loads(raw)
    return raw


def main():
    call("GET", "/health")
    call("POST", "/sync", {"cursor": 0, "changes": []}, expect=401)
    login = {"email": "inspector@sitecheck.test", "password": "demo1234"}
    token = call("POST", "/auth/login", login)["token"]

    data = call("POST", "/sync", {"cursor": 0, "changes": []}, token)
    assert len(data["sites"]) >= 2 and data["findings"], "demo data is missing"

    inspection, finding, photo = (str(uuid.uuid4()) for _ in range(3))
    changes = [
        {"kind": "inspection", "id": inspection, "base": None,
         "values": {"site_id": data["sites"][0]["id"], "title": "Smoke test visit"}},
        {"kind": "finding", "id": finding, "base": None,
         "values": {"inspection_id": inspection, "title": "Boxes against the emergency door", "result": "defect"}},
    ]
    first = call("POST", "/sync", {"cursor": data["cursor"], "changes": changes}, token)
    assert [r["status"] for r in first["results"]] == ["applied", "applied"], first["results"]
    again = call("POST", "/sync", {"cursor": first["cursor"], "changes": changes}, token)
    assert not again["findings"], "sending the same changes twice must change nothing"

    jpeg = bytes([0xFF, 0xD8, 0xFF, 0xE0]) + bytes(64)
    call("PUT", f"/photos/{photo}?finding={finding}", jpeg, token, content_type="image/jpeg")
    assert call("GET", f"/photos/{photo}", token=token) == jpeg

    query = urllib.parse.urlencode({"q": "boxes stacked in front of the fire exit door"})
    matches = call("GET", f"/defects/similar?{query}", token=token)["matches"]
    assert matches and matches[0]["title"] == "Fire exit blocked", matches
    print(f"all checks passed; closest past defect: {matches[0]['title']!r} -> {matches[0]['fix']!r}")


if __name__ == "__main__":
    main()
