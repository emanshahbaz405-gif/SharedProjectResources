#!/usr/bin/env python3
"""Process approved Bale and Rubika channel attachments through the shared archive pipeline."""
import json
import mimetypes
import os
import shutil
import time
from pathlib import Path

import requests
import telegram_archive_reader as archive

BRIDGE = os.environ.get("BRIDGE_URL", archive.BRIDGE_URL).rstrip("/")
ROOT = Path("work")
INBOX = ROOT / "provider-originals"
OUT = ROOT / "provider-extracted"
MAX_FILE = 20 * 1024 * 1024
SESSION = requests.Session()


def token():
    return archive.github_oidc_token()


def api(method, path, *, params=None, payload=None, stream=False):
    last = None
    for attempt in range(5):
        bearer = token()
        try:
            response = SESSION.request(
                method, BRIDGE + path, params=params, json=payload,
                headers={"Authorization": "Bearer " + bearer},
                stream=stream, timeout=(60, 300) if stream else (30, 90),
            )
        except requests.RequestException as exc:
            last = str(exc)
            if attempt < 4:
                time.sleep(min(2 ** attempt, 16))
                continue
            raise
        if response.status_code == 401 and attempt < 4:
            continue
        if response.status_code in {408, 425, 429, 500, 502, 503, 504} and attempt < 4:
            time.sleep(min(2 ** attempt, 16))
            continue
        if not response.ok:
            try:
                body = response.json()
                detail = body.get("detail") or body.get("error") or response.text[:600]
            except Exception:
                detail = response.text[:600]
            raise RuntimeError(f"{path}_http_{response.status_code}:{detail}")
        return response
    raise RuntimeError(last or "provider_api_retry_exhausted")


def download(provider, item, target):
    response = api("GET", "/archive-provider-file", params={
        "provider": provider, "chat_id": item["chat_id"],
        "message_id": item["message_id"], "file_id": item["file_id"],
    }, stream=True)
    total = 0
    with target.open("wb") as out:
        for chunk in response.iter_content(1024 * 512):
            if not chunk:
                continue
            total += len(chunk)
            if total > MAX_FILE:
                raise RuntimeError("provider_download_exceeds_20_mib")
            out.write(chunk)
    if total <= 0:
        raise RuntimeError("provider_download_empty")
    if item.get("byte_size") and total != int(item["byte_size"]):
        raise RuntimeError(f"provider_download_size_mismatch:{total}:{item['byte_size']}")
    return total


def main():
    INBOX.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {"providers": {}, "files": [], "downloads": []}
    failures = 0
    for provider in ("bale", "rubika"):
        updates = []
        cursor = None
        while True:
            params = {"provider": provider}
            if cursor:
                params["cursor"] = cursor
            page = api("GET", "/archive-provider-updates", params=params).json()
            updates.extend(page.get("updates", []))
            cursor = page.get("next_cursor")
            if not cursor:
                break
        retry_only = os.environ.get("RETRY_FAILED_ONLY", "").lower() in {"1", "true", "yes"}
        retry_hashes = {value.strip().lower() for value in os.environ.get("RETRY_FAILED_SHA256", "").split(",") if value.strip()}
        retry_messages = {value.strip() for value in os.environ.get("RETRY_PROVIDER_MESSAGES", "").split(",") if value.strip()}
        if retry_only:
            if not retry_hashes or not retry_messages:
                raise RuntimeError("retry_failed_only_requires_hashes_and_provider_message_ids")
            updates = [item for item in updates if f'{provider}:{item.get("message_id")}' in retry_messages]
        stats = {"pending": len(updates), "downloaded": 0, "indexed": 0, "failed": 0, "acknowledged": 0}
        for item in updates:
            item_failed = False
            identity = f'{provider}-{item["message_id"]}-{item["file_id"]}'
            safe_name = Path(item.get("file_name") or "").name
            if not safe_name or safe_name in {".", ".."}:
                ext = mimetypes.guess_extension(item.get("mime_type") or "") or ".bin"
                safe_name = identity + ext
            target = INBOX / (identity + "-" + safe_name.replace("/", "_").replace("\\\\", "_"))
            try:
                actual = download(provider, item, target)
                stats["downloaded"] += 1
                entry = {
                    "path": str(target.resolve().relative_to(archive.ROOT.resolve())),
                    "name": target.name, "bytes": actual,
                    "sha256": archive.sha256(target),
                    "extension": target.suffix.lower(),
                    "source_message_id": str(item["message_id"]),
                    "provider": provider, "chat_id": str(item["chat_id"]),
                    "file_id": str(item["file_id"]),
                }
                signature = target.read_bytes()[:8]
                extracted = []
                if target.suffix.lower() == ".zip" or signature.startswith(b"PK\\x03\\x04"):
                    state = {"entries": 0, "expanded": 0, "files": extracted, "message_id": str(item["message_id"])}
                    archive.unpack_zip(target, OUT / identity, 1, state)
                    entry["archive_format"] = "ZIP"
                    entry["extracted_entries"] = state["entries"]
                elif target.suffix.lower() == ".rar" or signature.startswith(b"Rar!"):
                    state = {"entries": 0, "expanded": 0, "files": extracted, "message_id": str(item["message_id"])}
                    archive.unpack_rar(target, OUT / identity, 1, state)
                    entry["archive_format"] = "RAR"
                    entry["extracted_entries"] = state["entries"]
                else:
                    copied = OUT / identity / target.name
                    copied.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(target, copied)
                    extracted.append({
                        "path": str(copied.resolve().relative_to(archive.ROOT.resolve())),
                        "name": copied.name, "bytes": copied.stat().st_size,
                        "sha256": archive.sha256(copied), "extension": copied.suffix.lower(),
                        "source_message_id": str(item["message_id"]),
                    })
                manifest["downloads"].append({**entry, "status": "downloaded"})
                all_files = extracted
                for file_item in all_files:
                    if retry_only and str(file_item.get("sha256", "")).lower() not in retry_hashes:
                        file_item["index_status"] = "skipped_not_in_retry_allowlist"
                        manifest["files"].append(file_item)
                        continue
                    try:
                        archive.index_file(file_item, None, str(item["chat_id"]), provider=provider)
                        stats["indexed"] += 1
                        manifest["files"].append(file_item)
                    except Exception as exc:
                        failures += 1
                        stats["failed"] += 1
                        item_failed = True
                        file_item["index_status"] = "failed"
                        file_item["index_error"] = str(exc)[:240]
                        manifest["files"].append(file_item)
                if not item_failed:
                    api("POST", "/archive-provider-ack", payload={
                        "provider": provider, "chat_id": str(item["chat_id"]),
                        "message_id": str(item["message_id"]), "file_id": str(item["file_id"]),
                    })
                    stats["acknowledged"] += 1
            except Exception as exc:
                failures += 1
                stats["failed"] += 1
                error = str(exc)[:700]
                print(json.dumps({"provider": provider, "message_id": item.get("message_id"),
                                  "file_id": item.get("file_id"), "status": "failed", "error": error},
                                 ensure_ascii=False))
                manifest["downloads"].append({
                    "provider": provider, "message_id": item.get("message_id"),
                    "file_id": item.get("file_id"), "status": "failed",
                    "error": error,
                })
        manifest["providers"][provider] = stats
    ROOT.mkdir(exist_ok=True)
    (ROOT / "provider-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    # Source files and extracted working copies are temporary; only the manifest is retained by CI.
    shutil.rmtree(INBOX, ignore_errors=True)
    shutil.rmtree(OUT, ignore_errors=True)
    print(json.dumps({"providers": manifest["providers"], "failures": failures}, ensure_ascii=False))
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
