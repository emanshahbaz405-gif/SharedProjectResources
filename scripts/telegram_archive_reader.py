#!/usr/bin/env python3
"""Download Telegram channel files through MTProto and safely unpack ZIP archives."""
import asyncio, hashlib, json, os, shutil, sys, zipfile
from pathlib import Path, PurePosixPath
from telethon import TelegramClient

ROOT = Path("work")
INBOX = ROOT / "telegram-originals"
OUT = ROOT / "extracted"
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
            # Reject symlinks and path traversal.
            mode = (info.external_attr >> 16) & 0o170000
            if mode == 0o120000:
                continue
            target = safe_target(dest, info.filename)
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info) as src, target.open("wb") as dst:
                shutil.copyfileobj(src, dst, 1024 * 1024)
            state["files"].append({
                "path": str(target.relative_to(ROOT)),
                "name": target.name,
                "bytes": target.stat().st_size,
                "sha256": sha256(target),
                "extension": target.suffix.lower(),
                "source_archive": zip_path.name,
            })
            if target.suffix.lower() == ".zip":
                child = target.with_suffix("")
                unpack_zip(target, child, depth + 1, state)

async def main():
    api_id = int(os.environ["TELEGRAM_API_ID"])
    api_hash = os.environ["TELEGRAM_API_HASH"]
    bot_token = os.environ["TELEGRAM_BOT_TOKEN"]
    channel = os.environ.get("TELEGRAM_CHANNEL", "SiteResourcesilianalif").lstrip("@")
    ids = [int(x.strip()) for x in os.environ["MESSAGE_IDS"].split(",") if x.strip()]
    if not ids:
        raise SystemExit("MESSAGE_IDS is empty")

    INBOX.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    client = TelegramClient("archive-reader-session", api_id, api_hash)
    await client.start(bot_token=bot_token)
    manifest = {"channel": channel, "message_ids": ids, "downloads": [], "files": []}
    try:
        entity = await client.get_entity(channel)
        for message_id in ids:
            message = await client.get_messages(entity, ids=message_id)
            if not message or not message.media:
                manifest["downloads"].append({"message_id": message_id, "status": "missing_or_no_media"})
                continue
            original_name = getattr(message.file, "name", None) or f"telegram-{message_id}.bin"
            safe_name = Path(original_name).name.replace("/", "_").replace("\\", "_")
            destination = INBOX / f"{message_id}-{safe_name}"
            downloaded = await client.download_media(message, file=str(destination))
            if not downloaded:
                manifest["downloads"].append({"message_id": message_id, "status": "download_failed"})
                continue
            path = Path(downloaded)
            item = {"message_id": message_id, "name": path.name, "bytes": path.stat().st_size, "sha256": sha256(path), "status": "downloaded"}
            manifest["downloads"].append(item)
            ext = path.suffix.lower()
            if ext == ".zip":
                unpack_zip(path, OUT / f"message-{message_id}", 1, {"entries": 0, "expanded": 0, "files": manifest["files"]})
            else:
                target = OUT / f"message-{message_id}" / path.name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(path, target)
                manifest["files"].append({"path": str(target.relative_to(ROOT)), "name": target.name, "bytes": target.stat().st_size, "sha256": sha256(target), "extension": target.suffix.lower(), "source_message_id": message_id})
    finally:
        await client.disconnect()

    (ROOT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"downloaded": len([x for x in manifest["downloads"] if x["status"] == "downloaded"]), "extracted_files": len(manifest["files"]), "manifest": str(ROOT / "manifest.json")}, ensure_ascii=False))

if __name__ == "__main__":
    asyncio.run(main())
