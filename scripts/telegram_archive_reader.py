#!/usr/bin/env python3
"""Download Telegram channel files through Bot API and safely unpack ZIP archives."""
import hashlib, json, os, shutil, zipfile
from pathlib import Path, PurePosixPath
import requests

ROOT = Path("work")
INBOX = ROOT / "telegram-originals"
OUT = ROOT / "extracted"
BRIDGE_URL = os.environ.get("BRIDGE_URL", "https://tesltec-telegram-bridge.ilia-ghasemipor.workers.dev")
MAX_ENTRY = 250 * 1024 * 1024
MAX_TOTAL = 1500 * 1024 * 1024
MAX_ENTRIES = 5000
MAX_DEPTH = 3

def sha256(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()

def safe_target(base: Path, name: str):
    p = PurePosixPath(name.replace("\\", "/"))
    if p.is_absolute() or any(part in ("", ".", "..") for part in p.parts):
        raise ValueError("unsafe archive path")
    target = (base / Path(*p.parts)).resolve()
    if base.resolve() not in target.parents and target != base.resolve():
        raise ValueError("archive path escaped destination")
    return target

def unpack_zip(zip_path: Path, dest: Path, depth: int, state: dict):
    if depth > MAX_DEPTH:
        raise ValueError("nested ZIP depth limit exceeded")
    dest.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            state["entries"] += 1
            if state["entries"] > MAX_ENTRIES:
                raise ValueError("archive entry-count limit exceeded")
            if info.file_size > MAX_ENTRY:
                raise ValueError(f"entry too large: {info.filename}")
            state["expanded"] += info.file_size
            if state["expanded"] > MAX_TOTAL:
                raise ValueError("total expanded-size limit exceeded")
            if info.compress_size == 0 and info.file_size > 0:
                raise ValueError("invalid zero-sized compressed entry")
            if info.compress_size and info.file_size / info.compress_size > 1000:
                raise ValueError(f"suspicious compression ratio: {info.filename}")
            mode = (info.external_attr >> 16) & 0o170000
            if mode == 0o120000:
                continue
            target = safe_target(dest, info.filename)
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info) as src, target.open("wb") as dst:
                shutil.copyfileobj(src, dst, 1024 * 1024)
            state["files"].append({
                "path": str(target.relative_to(ROOT)), "name": target.name,
                "bytes": target.stat().st_size, "sha256": sha256(target),
                "extension": target.suffix.lower(), "source_archive": zip_path.name,
            })
            if target.suffix.lower() == ".zip":
                unpack_zip(target, target.with_suffix(""), depth + 1, state)

def download_file(bot_token, file_id, target):
    meta_url = f"https://api.telegram.org/bot{bot_token}/getFile"
    r = requests.get(meta_url, params={"file_id": file_id}, timeout=60)
    if not r.ok:
        raise RuntimeError(f"telegram_getFile_http_{r.status_code}")
    meta = r.json()
    if not meta.get("ok") or not meta.get("result", {}).get("file_path"):
        # Never include the request URL or bot token in logs.
        raise RuntimeError("telegram_getFile_rejected_or_file_over_limit")
    file_url = f"https://api.telegram.org/file/bot{bot_token}/{meta['result']['file_path']}"
    with requests.get(file_url, stream=True, timeout=(60, 300)) as response:
        if not response.ok:
            raise RuntimeError(f"telegram_download_http_{response.status_code}")
        with target.open("wb") as out:
            for chunk in response.iter_content(1024 * 1024):
                if chunk:
                    out.write(chunk)
    return meta["result"].get("file_size") or target.stat().st_size

def main():
    bot_token = os.environ["TELEGRAM_BOT_TOKEN"]
    bridge_secret = os.environ["BRIDGE_ADMIN_SECRET"]
    channel = os.environ.get("TELEGRAM_CHANNEL", "SiteResourcesilianalif").lstrip("@")
    ids = [int(x.strip()) for x in os.environ["MESSAGE_IDS"].split(",") if x.strip()]
    if not ids:
        raise SystemExit("MESSAGE_IDS is empty")

    INBOX.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    r = requests.get(f"{BRIDGE_URL}/updates", params={"limit": 100},
                     headers={"Authorization": f"Bearer {bridge_secret}"}, timeout=60)
    if not r.ok:
        raise SystemExit(f"bridge_updates_http_{r.status_code}")
    updates = r.json().get("updates", [])
    by_id = {str(x.get("message", {}).get("message_id")): x.get("message", {}) for x in updates}
    manifest = {"channel": channel, "message_ids": ids, "downloads": [], "files": []}

    for message_id in ids:
        msg = by_id.get(str(message_id))
        if not msg:
            manifest["downloads"].append({"message_id": message_id, "status": "not_found_in_bridge_updates"})
            continue
        if (msg.get("chat") or {}).get("username") != channel:
            manifest["downloads"].append({"message_id": message_id, "status": "channel_mismatch"})
            continue
        doc = msg.get("document")
        if not doc or not doc.get("file_id"):
            manifest["downloads"].append({"message_id": message_id, "status": "not_a_document_or_missing_file_id"})
            continue
        original_name = Path(doc.get("file_name") or f"telegram-{message_id}.bin").name
        safe_name = original_name.replace("/", "_").replace("\\", "_")
        destination = INBOX / f"{message_id}-{safe_name}"
        try:
            actual_size = download_file(bot_token, doc["file_id"], destination)
            item = {"message_id": message_id, "name": destination.name,
                    "bytes": destination.stat().st_size, "telegram_reported_bytes": actual_size,
                    "sha256": sha256(destination), "status": "downloaded"}
            manifest["downloads"].append(item)
            if destination.suffix.lower() == ".zip":
                state = {"entries": 0, "expanded": 0, "files": manifest["files"]}
                unpack_zip(destination, OUT / f"message-{message_id}", 1, state)
                item["extracted_entries"] = state["entries"]
                item["expanded_bytes"] = state["expanded"]
            else:
                target = OUT / f"message-{message_id}" / destination.name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(destination, target)
                manifest["files"].append({
                    "path": str(target.relative_to(ROOT)), "name": target.name,
                    "bytes": target.stat().st_size, "sha256": sha256(target),
                    "extension": target.suffix.lower(), "source_message_id": message_id,
                })
        except Exception as exc:
            destination.unlink(missing_ok=True)
            manifest["downloads"].append({"message_id": message_id, "status": "failed", "error": str(exc)[:240]})

    (ROOT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "downloaded": len([x for x in manifest["downloads"] if x["status"] == "downloaded"]),
        "failed_or_missing": len([x for x in manifest["downloads"] if x["status"] != "downloaded"]),
        "extracted_files": len(manifest["files"]),
        "manifest": str(ROOT / "manifest.json"),
    }, ensure_ascii=False))

if __name__ == "__main__":
    main()
