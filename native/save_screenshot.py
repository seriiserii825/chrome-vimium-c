#!/usr/bin/env python3
"""Native messaging host: saves a screenshot (`Spo` / `Spa`) straight into ~/Downloads.

chrome.downloads opens a save dialog for every file when "Ask where to save each file" is on
in Chrome; writing the file here never asks.

  {"action": "save", "folder": "site.it", "name": "Home.jpg", "data": "<base64>"}
      -> {"ok": true, "path": "/home/me/Downloads/site.it/Home.jpg"}

`folder` may be empty. An existing file is never overwritten: "Home (1).jpg".
"""
import base64
import json
import os
import struct
import sys

DOWNLOADS_DIR = os.path.realpath(os.path.expanduser("~/Downloads"))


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


def plain_name(value: object) -> str:
    """One path component: no separators, not hidden."""
    return str(value or "").replace("/", " ").replace("\0", "").strip().lstrip(".")


def cut_bytes(text: str, limit: int) -> str:
    return text.encode()[:limit].decode(errors="ignore")


def handle(msg: dict) -> dict:
    if msg.get("action") != "save":
        return {"ok": False, "error": f"unknown action: {msg.get('action')}"}
    stem, ext = os.path.splitext(plain_name(msg.get("name")))
    if ext.lower() != ".jpg":
        return {"ok": False, "error": "only .jpg files are saved"}
    stem = cut_bytes(stem, 230)  # file names are limited to 255 bytes
    data = base64.b64decode(msg["data"], validate=True)

    folder = os.path.realpath(os.path.join(DOWNLOADS_DIR, plain_name(msg.get("folder"))))
    if folder != DOWNLOADS_DIR and not folder.startswith(DOWNLOADS_DIR + os.sep):
        return {"ok": False, "error": f"not inside {DOWNLOADS_DIR}: {folder}"}
    os.makedirs(folder, exist_ok=True)

    n = 0
    while True:
        path = os.path.join(folder, f"{stem}{f' ({n})' if n else ''}{ext}")
        try:
            with open(path, "xb") as f:
                f.write(data)
            return {"ok": True, "path": path}
        except FileExistsError:
            n += 1


def main() -> None:
    try:
        reply = handle(read_message())
    except Exception as e:  # noqa: BLE001 — report anything to the extension
        reply = {"ok": False, "error": str(e)}
    send_message(reply)


if __name__ == "__main__":
    main()
