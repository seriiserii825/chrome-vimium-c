#!/usr/bin/env python3
"""Native messaging host: reads a WordPress plugin zip from disk for `wai` / `wami` / `wsi`.

A content script can't read local files, so the extension asks this host for the bytes and
puts them into WordPress's "Upload Plugin" form.

  {"action": "read", "path": "~/Documents/plugins-wp/x.zip", "offset": 0}
      -> {"ok": true, "name": "x.zip", "size": N, "offset": 0, "data": "<base64 chunk>"}

Only *.zip files inside PLUGINS_DIR are served, plus the single-file mu-plugins listed in
MU_PLUGINS (`wsi`): WordPress can't upload into mu-plugins, so the .php is wrapped on the fly
in an installer plugin (mu_installer.php) that copies it there on activation.

Chrome caps a host reply at 1 MB, so bigger
zips come in chunks: the extension asks again with offset += decoded chunk length until size.

Log: ~/.cache/vimium-plugin-zip.log
"""
import base64
import hashlib
import io
import json
import os
import struct
import sys
import zipfile
from datetime import datetime

PLUGINS_DIR = os.path.realpath(os.path.expanduser("~/Documents/plugins-wp"))
LOG_FILE = os.path.expanduser("~/.cache/vimium-plugin-zip.log")
# 600 KB of bytes -> 800 KB of base64, under the 1 MB reply cap with room for the JSON.
CHUNK = 600 * 1024
# requires_wp: WordPress refuses to install the zip on an older version.
MU_PLUGINS = {
    # It calls wp_get_wp_version(), added in WP 6.7: a fatal error on every page before that.
    "wp-security.php": {"title": "WP Security", "requires_wp": "6.7"},
}


def log(msg: str) -> None:
    os.makedirs(os.path.dirname(LOG_FILE), exist_ok=True)
    with open(LOG_FILE, "a") as f:
        f.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}\n")


def read_message() -> dict:
    raw_len = sys.stdin.buffer.read(4)
    if len(raw_len) < 4:
        sys.exit(0)
    (length,) = struct.unpack("<I", raw_len)
    return json.loads(sys.stdin.buffer.read(length))


def send_message(obj: dict) -> None:
    data = json.dumps(obj).encode()
    sys.stdout.buffer.write(struct.pack("<I", len(data)))
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def mu_installer_zip(path: str) -> tuple[str, bytes]:
    """Zip name and bytes; the same source always gives the same bytes (chunked reads)."""
    file = os.path.basename(path)
    info = MU_PLUGINS[file]
    slug = f"set-{file.removesuffix('.php')}-mu-plugin"
    with open(path, "rb") as f:
        content = f.read()
    with open(os.path.join(os.path.dirname(os.path.realpath(__file__)), "mu_installer.php")) as f:
        installer = f.read()
    for key, value in {"TITLE": info["title"], "FILE": file, "REQUIRES_WP": info["requires_wp"]}.items():
        installer = installer.replace("{{" + key + "}}", value)
    payload = (
        "<?php\ndefined( 'ABSPATH' ) || exit;\nreturn array(\n"
        f"  'name'   => '{file}',\n"
        f"  'sha256' => '{hashlib.sha256(content).hexdigest()}',\n"
        f"  'data'   => '{base64.b64encode(content).decode()}',\n);\n"
    )
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for name, text in ((f"{slug}.php", installer), ("payload.php", payload)):
            entry = zipfile.ZipInfo(f"{slug}/{name}")  # fixed 1980 date
            entry.compress_type = zipfile.ZIP_DEFLATED
            entry.external_attr = 0o644 << 16
            z.writestr(entry, text)
    return f"{slug}.zip", out.getvalue()


def handle(msg: dict) -> dict:
    if msg.get("action") != "read":
        return {"ok": False, "error": f"unknown action: {msg.get('action')}"}
    path = os.path.realpath(os.path.expanduser(str(msg.get("path", ""))))
    is_mu = os.path.dirname(path) == PLUGINS_DIR and os.path.basename(path) in MU_PLUGINS
    if not is_mu and (not path.startswith(PLUGINS_DIR + os.sep) or not path.endswith(".zip")):
        return {"ok": False, "error": f"not a zip in {PLUGINS_DIR}: {path}"}
    if not os.path.isfile(path):
        return {"ok": False, "error": f"file not found: {path}"}
    offset = max(0, int(msg.get("offset", 0)))
    if is_mu:
        name, data = mu_installer_zip(path)
        size = len(data)
        chunk = data[offset:offset + CHUNK]
    else:
        name = os.path.basename(path)
        size = os.path.getsize(path)
        with open(path, "rb") as f:
            f.seek(offset)
            chunk = f.read(CHUNK)
    if offset == 0:
        log(f"read {path} ({size} bytes)")
    return {
        "ok": True,
        "name": name,
        "size": size,
        "offset": offset,
        "data": base64.b64encode(chunk).decode(),
    }


def main() -> None:
    try:
        reply = handle(read_message())
    except Exception as e:  # noqa: BLE001 — report anything to the extension
        log(f"error: {e!r}")
        reply = {"ok": False, "error": str(e)}
    send_message(reply)


if __name__ == "__main__":
    main()
