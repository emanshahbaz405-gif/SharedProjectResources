#!/usr/bin/env python3
"""Download Telegram resources, safely unpack ZIPs, and index extracted text in shared D1."""
import hashlib
import json
import mimetypes
import os
import shutil
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path, PurePosixPath

import requests
from pypdf import PdfReader

ROOT = Path("work")
INBOX = ROOT / "telegram-originals"
OUT = ROOT / "extracted"
BRIDGE_URL = os.environ.get("BRIDGE_URL", "https://tesltec-telegram-bridge.ilia-ghasemipor.workers.dev").rstrip("/")
MAX_ENTRY = 250 * 1024 * 1024
MAX_TOTAL = 1500 * 1024 * 1024
MAX_ENTRIES = 5000
MAX_DEPTH = 3
MAX_INDEX_TEXT = 1_000_000
PDF_SEGMENT_TEXT = 500_000
PDF_SEGMENT_PAGES = 80
INDEXABLE = {".pdf", ".txt", ".md", ".csv", ".json", ".xml", ".yaml", ".yml", ".html", ".htm", ".ini", ".cfg", ".log", ".step", ".stp", ".igs", ".iges", ".dxf", ".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp", ".patch", ".diff"}
SESSION = requests.Session()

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
                "path": str(target.resolve().relative_to(ROOT.resolve())), "name": target.name,
                "bytes": target.stat().st_size, "sha256": sha256(target),
                "extension": target.suffix.lower(), "source_archive": zip_path.name,
                "source_message_id": state["message_id"],
            })
            if target.suffix.lower() == ".zip":
                unpack_zip(target, target.with_suffix(""), depth + 1, state)

def unpack_rar(rar_path: Path, dest: Path, depth: int, state: dict):
    """Safely extract RAR4/5 using 7-Zip after validating its directory listing."""
    if depth > MAX_DEPTH:
        raise ValueError("nested RAR depth limit exceeded")
    listing = subprocess.run(
        ["7z", "l", "-slt", str(rar_path)],
        check=False, capture_output=True, text=True, timeout=120,
    )
    if listing.returncode != 0:
        raise ValueError("rar_listing_failed:" + listing.stderr[-240:])
    entries = []
    current = {}
    in_entries = False
    for line in listing.stdout.splitlines():
        if line.strip() == "----------":
            in_entries = True
            current = {}
            continue
        if not in_entries:
            continue
        if not line.strip():
            if current.get("Path") and current["Path"] != str(rar_path):
                entries.append(current)
            current = {}
            continue
        if " = " in line:
            key, value = line.split(" = ", 1)
            current[key] = value
    if current.get("Path") and current["Path"] != str(rar_path):
        entries.append(current)

    files = []
    for entry in entries:
        name = entry.get("Path", "")
        attrs = entry.get("Attributes", "")
        if "D" in attrs:
            continue
        safe_target(dest, name)
        size = int(entry.get("Size", "0") or 0)
        packed = int(entry.get("Packed Size", "0") or 0)
        if size > MAX_ENTRY:
            raise ValueError("rar_entry_too_large:" + name)
        state["entries"] += 1
        state["expanded"] += size
        if state["entries"] > MAX_ENTRIES:
            raise ValueError("archive entry-count limit exceeded")
        if state["expanded"] > MAX_TOTAL:
            raise ValueError("total expanded-size limit exceeded")
        if packed == 0 and size > 0:
            raise ValueError("invalid zero-sized RAR compressed entry")
        if packed and size / packed > 1000:
            raise ValueError("suspicious RAR compression ratio:" + name)
        files.append(name)
    if not files:
        raise ValueError("rar_archive_has_no_files")

    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="rar-stage-", dir=str(ROOT)) as tmp:
        staged = Path(tmp)
        extracted = subprocess.run(
            ["7z", "x", "-y", f"-o{staged}", str(rar_path)],
            check=False, capture_output=True, text=True, timeout=600,
        )
        if extracted.returncode != 0:
            raise ValueError("rar_extract_failed:" + extracted.stderr[-240:])
        for name in files:
            source = safe_target(staged, name)
            if not source.is_file() or source.is_symlink():
                continue
            target = safe_target(dest, name)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
            item = {
                "path": str(target.resolve().relative_to(ROOT.resolve())), "name": target.name,
                "bytes": target.stat().st_size, "sha256": sha256(target),
                "extension": target.suffix.lower(), "source_archive": rar_path.name,
                "source_message_id": state["message_id"],
            }
            state["files"].append(item)
            if target.suffix.lower() == ".zip":
                unpack_zip(target, target.with_suffix(""), depth + 1, state)

def github_oidc_token():  # OIDC-refresh-retry-v1
    url = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL")
    request_token = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if not url or not request_token:
        raise RuntimeError("github_oidc_environment_unavailable")
    response = SESSION.get(url, params={"audience": "shared-project-resources-archive"},
                           headers={"Authorization": f"Bearer {request_token}"}, timeout=30)
    if not response.ok:
        raise RuntimeError(f"github_oidc_token_http_{response.status_code}")
    token = response.json().get("value")
    if not token:
        raise RuntimeError("github_oidc_token_missing")
    return token

def download_file(oidc_token, message_id, target, file_unique_id=None):
    # OIDC tokens are short-lived; refresh after potentially long extraction/indexing steps.
    oidc_token = github_oidc_token()
    params = {"message_id": message_id}
    if file_unique_id:
        params["file_unique_id"] = file_unique_id
    response = SESSION.get(f"{BRIDGE_URL}/archive-file", params=params,
                           headers={"Authorization": f"Bearer {oidc_token}"},
                           stream=True, timeout=(60, 300))
    if response.status_code == 401:
        oidc_token = github_oidc_token()
        response = SESSION.get(f"{BRIDGE_URL}/archive-file", params=params,
                               headers={"Authorization": f"Bearer {oidc_token}"},
                               stream=True, timeout=(60, 300))
    if not response.ok:
        try:
            error = response.json().get("error", "bridge_download_failed")
        except Exception:
            error = "bridge_download_failed"
        raise RuntimeError(f"{error}_http_{response.status_code}")
    with target.open("wb") as out:
        for chunk in response.iter_content(1024 * 1024):
            if chunk:
                out.write(chunk)
    if not target.exists() or not target.stat().st_size:
        raise RuntimeError("empty_telegram_download")
    return target.stat().st_size

_MTPROTO_CONFIG_CACHE = None
_MTPROTO_CONFIG_ERROR = None


def get_mtproto_config(oidc_token):
    """Fetch MTProto credentials once per run; cache permanent missing-secret failures."""
    global _MTPROTO_CONFIG_CACHE, _MTPROTO_CONFIG_ERROR
    if _MTPROTO_CONFIG_CACHE is not None:
        return _MTPROTO_CONFIG_CACHE
    if _MTPROTO_CONFIG_ERROR is not None:
        raise RuntimeError(_MTPROTO_CONFIG_ERROR)
    token = github_oidc_token()
    response = SESSION.get(
        f"{BRIDGE_URL}/archive-mtproto-config",
        headers={"Authorization": f"Bearer {token}"},
        timeout=30,
    )
    if response.status_code == 401:
        token = github_oidc_token()
        response = SESSION.get(
            f"{BRIDGE_URL}/archive-mtproto-config",
            headers={"Authorization": f"Bearer {token}"},
            timeout=30,
        )
    if not response.ok:
        try:
            reason = response.json().get("error", "mtproto_config_unavailable")
        except Exception:
            reason = "mtproto_config_unavailable"
        error = f"{reason}_http_{response.status_code}"
        if reason in {"telegram_mtproto_credentials_not_configured", "telegram_mtproto_api_id_invalid"}:
            _MTPROTO_CONFIG_ERROR = error
        raise RuntimeError(error)
    config = response.json()
    if not config.get("api_id") or not config.get("api_hash") or not config.get("bot_token"):
        _MTPROTO_CONFIG_ERROR = "telegram_mtproto_credentials_incomplete"
        raise RuntimeError(_MTPROTO_CONFIG_ERROR)
    _MTPROTO_CONFIG_CACHE = config
    return config


def download_large_file_mtproto(oidc_token, channel, message_id, target):
    """Download a channel post through MTProto when the hosted Bot API 20MB cap is hit."""
    import asyncio
    from telethon import TelegramClient
    from telethon.sessions import StringSession

    config = get_mtproto_config(oidc_token)
    try:
        api_id = int(config["api_id"])
    except (TypeError, ValueError) as exc:
        raise RuntimeError("telegram_mtproto_api_id_invalid") from exc
    if api_id <= 0:
        raise RuntimeError("telegram_mtproto_api_id_invalid")

    async def transfer():
        client = TelegramClient(StringSession(), api_id, str(config["api_hash"]))
        try:
            await client.start(bot_token=str(config["bot_token"]))
            entity = await client.get_entity("@" + channel.lstrip("@"))
            message = await client.get_messages(entity, ids=int(message_id))
            if not message or not getattr(message, "media", None):
                raise RuntimeError("telegram_mtproto_message_media_unavailable")
            downloaded = await client.download_media(message, file=str(target))
            if not downloaded or not target.exists():
                raise RuntimeError("telegram_mtproto_download_empty")
            return target.stat().st_size
        finally:
            await client.disconnect()

    return asyncio.run(transfer())


def download_with_size_fallback(oidc_token, channel, message_id, target, file_unique_id=None, reported_size=0):
    """Prefer the existing Bot API path; use MTProto for oversized or rejected files."""
    if int(reported_size or 0) > 20 * 1024 * 1024:
        return download_large_file_mtproto(oidc_token, channel, message_id, target)
    try:
        return download_file(oidc_token, message_id, target, file_unique_id)
    except RuntimeError as exc:
        reason = str(exc)
        if "telegram_hosted_bot_api_file_limit" not in reason and "telegram_file_unavailable" not in reason:
            raise
        return download_large_file_mtproto(oidc_token, channel, message_id, target)


def split_text_pages(value, method):
    return [{"text": value[i:i + 180000], "method": method}
            for i in range(0, len(value), 180000)] or [{"text": "", "method": method}]

def extract_av_text(path: Path):
    """Extract sampled video-frame OCR and, when available, speech transcription."""
    ext = path.suffix.lower()
    video_ext = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}
    audio_ext = {".mp3", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".wav", ".flac"}
    if ext not in video_ext | audio_ext:
        return None
    pages = []
    with tempfile.TemporaryDirectory(prefix="av-extract-", dir=str(ROOT)) as tmp:
        tmpdir = Path(tmp)
        if ext in video_ext:
            frames = tmpdir / "frame-%04d.jpg"
            probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration",
                 "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
                check=False, capture_output=True, text=True, timeout=60,
            )
            try:
                duration = max(1.0, float(probe.stdout.strip()))
            except Exception:
                duration = 160.0
            interval = max(2.0, duration / 80.0)
            result = subprocess.run(
                ["ffmpeg", "-nostdin", "-v", "error", "-i", str(path),
                 "-vf", f"fps=1/{interval:.3f},scale=1600:-1", "-frames:v", "80", str(frames)],
                check=False, capture_output=True, text=True, timeout=900,
            )
            if result.returncode != 0:
                raise ValueError("video_frame_extract_failed:" + result.stderr[-180:])
            for frame in sorted(tmpdir.glob("frame-*.jpg")):
                ocr = subprocess.run(
                    ["tesseract", str(frame), "stdout", "-l", "fas+eng+chi_sim", "--psm", "11"],
                    check=False, capture_output=True, text=True, timeout=180,
                )
                if ocr.returncode != 0:
                    raise ValueError("video_frame_ocr_failed:" + ocr.stderr[-160:])
                if ocr.stdout.strip():
                    pages.append({"text": ocr.stdout[:180000], "method": "video_frame_ocr"})
        audio = tmpdir / "audio.wav"
        audio_result = subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-i", str(path), "-t", "3600",
             "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", str(audio)],
            check=False, capture_output=True, text=True, timeout=1200,
        )
        if audio_result.returncode == 0 and audio.exists() and audio.stat().st_size > 44:
            try:
                from faster_whisper import WhisperModel
                model = WhisperModel("tiny", device="cpu", compute_type="int8")
                segments, _ = model.transcribe(str(audio), beam_size=3, vad_filter=True)
                transcript = "\\n".join(f"[{s.start:.1f}-{s.end:.1f}] {s.text.strip()}" for s in segments)
                if transcript.strip():
                    pages.extend(split_text_pages(transcript[:900000], "whisper_tiny_transcript"))
            except Exception as exc:
                pages.append({"text": "Audio transcription unavailable: " + str(exc)[:300],
                              "method": "transcription_error"})
    return pages, "video_audio_visual" if ext in video_ext else "audio_transcription"


def extract_index_pages(path: Path):
    ext = path.suffix.lower()
    av = extract_av_text(path)
    if av is not None:
        return av
    if ext not in INDEXABLE:
        return None, "unsupported_binary"
    if ext == ".pdf":
        reader = PdfReader(str(path), strict=False)
        pages = []
        ocr_count = 0
        with tempfile.TemporaryDirectory(prefix="pdf-ocr-", dir=str(ROOT)) as tmp:
            tmpdir = Path(tmp)
            for page_number, page in enumerate(reader.pages, start=1):
                value = (page.extract_text() or "")[:200000]
                method = "pdf_text"
                if len(value.strip()) < 40:
                    image_base = tmpdir / f"page-{page_number}"
                    rendered = subprocess.run(
                        ["pdftoppm", "-f", str(page_number), "-l", str(page_number),
                         "-singlefile", "-scale-to", "2400", "-gray", "-png",
                         str(path), str(image_base)],
                        check=False, capture_output=True, text=True, timeout=90,
                    )
                    image_path = image_base.with_suffix(".png")
                    if rendered.returncode != 0 or not image_path.exists():
                        raise ValueError(f"PDF page {page_number} render failed: {rendered.stderr[-180:]}")
                    recognized = subprocess.run(
                        ["tesseract", str(image_path), "stdout", "-l", "fas+eng+chi_sim", "--psm", "11"],
                        check=False, capture_output=True, text=True, timeout=180,
                    )
                    if recognized.returncode != 0:
                        raise ValueError(f"PDF page {page_number} OCR failed: {recognized.stderr[-180:]}")
                    value = recognized.stdout[:200000]
                    method = "pdf_ocr_fas_eng_chi_sim"
                    ocr_count += 1
                pages.append({"text": f"[Original PDF page {page_number}]\n{value}", "method": method, "page_number": page_number})
        return pages, "pdf_ocr" if ocr_count else "pdf"
    if ext in {".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp"}:
        recognized = subprocess.run(["tesseract", str(path), "stdout", "-l", "fas+eng+chi_sim", "--psm", "11"], check=False, capture_output=True, text=True, timeout=180)
        if recognized.returncode != 0:
            raise ValueError(f"image OCR failed: {recognized.stderr[-180:]}")
        text = recognized.stdout.strip()
        if not text:
            text = (f"Image OCR completed but no readable text was detected. "
                    f"Filename: {path.name}. Bytes: {path.stat().st_size}. "
                    f"SHA-256: {sha256(path)}.")
            return split_text_pages(text, "image_ocr_no_text"), "image_ocr_no_text"
        return split_text_pages(text, "image_ocr_fas_eng_chi_sim"), "image_ocr"
    raw = path.read_bytes()
    if b"\x00" in raw[:8192]:
        return None, "binary_content"
    step_ext = {".step", ".stp", ".igs", ".iges"}
    method = "step_text" if ext in step_ext else "plain_text"
    if ext in step_ext and len(raw) > MAX_INDEX_TEXT:
        raw = raw[:850000] + b"\n\n[STEP text excerpt truncated; full original remains in Telegram.]\n\n" + raw[-100000:]
        method = "step_text_partial"
    elif len(raw) > MAX_INDEX_TEXT:
        raise ValueError("text file exceeds indexing size limit")
    try:
        value = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        value = raw.decode("latin-1")
    if len(value) > MAX_INDEX_TEXT:
        raise ValueError("text file exceeds indexing size limit")
    return split_text_pages(value, method), "step_partial" if method == "step_text_partial" else ("step" if ext in step_ext else "text")

RETRYABLE_HTTP = {408, 425, 429, 500, 502, 503, 504}


def post_archive_api(path, payload, timeout, error_prefix):
    """Retry transient bridge failures and pace D1 writes to avoid burst-induced 503s."""
    token = github_oidc_token()
    last_error = None
    for attempt in range(5):
        try:
            response = SESSION.post(
                f"{BRIDGE_URL}{path}",
                headers={"Authorization": f"Bearer {token}"},
                json=payload,
                timeout=timeout,
            )
        except requests.RequestException as exc:
            last_error = f"{error_prefix}_network_error:{str(exc)[:180]}"
            if attempt < 4:
                time.sleep(min(2 ** attempt, 16))
                continue
            raise RuntimeError(last_error) from exc

        if response.status_code == 401 and attempt < 4:
            token = github_oidc_token()
            continue
        if response.status_code in RETRYABLE_HTTP and attempt < 4:
            time.sleep(min(2 ** attempt, 16))
            continue
        if not response.ok:
            raise RuntimeError(f"{error_prefix}_http_{response.status_code}:{response.text[:180]}")
        result = response.json()
        if not result.get("ok"):
            raise RuntimeError(f"{error_prefix}_rejected:" + str(result.get("error", "unknown"))[:180])
        time.sleep(0.2)
        return result
    raise RuntimeError(last_error or f"{error_prefix}_retry_exhausted")


def index_file(item, oidc_token, channel, provider="telegram"):
    path = ROOT / item["path"]
    pages, kind = extract_index_pages(path)
    if pages is None:
        summary = f"Binary resource metadata only. Filename: {item['name']}. Extension: {item['extension']}. Bytes: {item['bytes']}. SHA-256: {item['sha256']}. Original binary remains in its source channel; geometry is not extracted."
        pages = [{"text": summary, "method": "binary_metadata", "page_number": 1}]
        kind = "binary_metadata"
    relative = item["path"]
    unique = hashlib.sha256((str(item["source_message_id"]) + ":" + relative + ":" + item["sha256"]).encode()).hexdigest()
    segments = [pages]
    if path.suffix.lower() == ".pdf":
        segments, current, chars = [], [], 0
        for page in pages:
            page_chars = len(page.get("text", ""))
            if current and (len(current) >= PDF_SEGMENT_PAGES or chars + page_chars > PDF_SEGMENT_TEXT):
                segments.append(current); current, chars = [], 0
            current.append(page); chars += page_chars
        if current:
            segments.append(current)
    indexed_docs = []
    for segment in segments:
        first_page = int(segment[0].get("page_number", 1))
        last_page = int(segment[-1].get("page_number", first_page))
        segment_name = item["name"]
        segment_unique = "archive:" + unique + (":text-v2" if path.suffix.lower() in {".patch", ".diff"} else "")
        if path.suffix.lower() == ".pdf":
            segment_name = f"{item['name']} [pages {first_page}-{last_page}]"
            segment_unique += f":pages:{first_page}-{last_page}"
        payload = {
            "filename": segment_name,
            "mime_type": mimetypes.guess_type(item["name"])[0] or "application/octet-stream",
            "byte_size": item["bytes"],
            "sha256": item["sha256"],
            "source_provider": provider,
            "source_channel": channel,
            "source_message_id": str(item["source_message_id"]),
            "source_file_unique_id": segment_unique,
            "pages": segment,
        }
        result = post_archive_api("/archive-index", payload, (30, 180), "archive_index")
        indexed_docs.append(result.get("document", {}))
    item["index_status"] = "indexed" if any(not d.get("duplicate") for d in indexed_docs) else "already_indexed"
    item["document_ids"] = [d.get("document_id") for d in indexed_docs if d.get("document_id")]
    item["document_id"] = item["document_ids"][0] if item["document_ids"] else None
    item["chunks"] = sum(int(d.get("chunks", 0)) for d in indexed_docs)
    item["index_kind"] = kind
    item["pdf_segments"] = len(segments) if path.suffix.lower() == ".pdf" else None
    item["extracted_text_chars"] = sum(len(page.get("text", "")) for page in pages)
    item["ocr_completed"] = kind.startswith("image_ocr") or (path.suffix.lower() == ".pdf" and kind == "pdf_ocr")

def acknowledge_message(oidc_token, message_id, channel):
    post_archive_api(
        "/archive-ack",
        {"message_id": str(message_id), "channel": channel},
        (30, 60),
        "archive_ack",
    )
def main():
    oidc_token = github_oidc_token()
    channel = os.environ.get("TELEGRAM_CHANNEL", "SiteResourcesilianalif").lstrip("@")
    ids_value = os.environ.get("MESSAGE_IDS", "pending").strip()
    pending_mode = ids_value.lower() in {"pending", "latest"}
    ids = [] if pending_mode else [int(x.strip()) for x in ids_value.split(",") if x.strip()]
    if not pending_mode and not ids:
        raise SystemExit("MESSAGE_IDS is empty")

    INBOX.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    r = SESSION.get(f"{BRIDGE_URL}/archive-updates", params={"limit": 1000},
                    headers={"Authorization": f"Bearer {oidc_token}"}, timeout=60)
    if r.status_code == 401:
        oidc_token = github_oidc_token()
        r = SESSION.get(f"{BRIDGE_URL}/archive-updates", params={"limit": 1000},
                        headers={"Authorization": f"Bearer {oidc_token}"}, timeout=60)
    if not r.ok:
        raise SystemExit(f"bridge_updates_http_{r.status_code}")
    updates = r.json().get("updates", [])
    if pending_mode:
        candidates = [x.get("message", {}) for x in updates if (x.get("message", {}).get("chat") or {}).get("username") == channel and (x.get("message", {}).get("media") or x.get("message", {}).get("document") or x.get("message", {}).get("photos") or x.get("message", {}).get("text") or x.get("message", {}).get("caption"))]
        ids = sorted({int(m["message_id"]) for m in candidates if m.get("message_id") is not None}, reverse=True)
    by_id = {str(x.get("message", {}).get("message_id")): x.get("message", {}) for x in updates}
    manifest = {"channel": channel, "message_ids": ids, "downloads": [], "files": []}
    failed_messages = set()

    for message_id in ids:
        msg = by_id.get(str(message_id))
        if not msg:
            manifest["downloads"].append({"message_id": message_id, "status": "not_found_in_bridge_updates"})
            failed_messages.add(message_id)
            continue
        if (msg.get("chat") or {}).get("username") != channel:
            manifest["downloads"].append({"message_id": message_id, "status": "channel_mismatch"})
            failed_messages.add(message_id)
            continue
        media = msg.get("media") or []
        if not media and msg.get("document"):
            media = [dict(msg["document"], type="document")]
        if not media and msg.get("photos"):
            media = [dict(msg["photos"][-1], type="photo", file_name="telegram-photo.jpg", mime_type="image/jpeg")]
        text_value = "\\n\\n".join(x for x in [msg.get("text"), msg.get("caption")] if x)
        if text_value.strip():
            text_path = OUT / f"message-{message_id}" / "message-text.txt"
            text_path.parent.mkdir(parents=True, exist_ok=True)
            text_path.write_text(text_value, encoding="utf-8")
            manifest["files"].append({"path": str(text_path.resolve().relative_to(ROOT.resolve())), "name": text_path.name, "bytes": text_path.stat().st_size, "sha256": sha256(text_path), "extension": ".txt", "source_message_id": message_id})
        if not media:
            manifest["downloads"].append({"message_id": message_id, "status": "text_only_or_no_supported_media"})
        for media_index, entry in enumerate(media):
            if not entry.get("file_id") or not entry.get("file_unique_id"):
                failed_messages.add(message_id)
                manifest["downloads"].append({"message_id": message_id, "media_index": media_index, "status": "missing_file_identifier"})
                continue
            media_type = entry.get("type", "document")
            mime = entry.get("mime_type") or ""
            original_name = Path(entry.get("file_name") or f"telegram-{message_id}-{media_index}{mimetypes.guess_extension(mime) or '.bin'}").name
            safe_name = original_name.replace("/", "_").replace("\\\\", "_")
            destination = INBOX / f"{message_id}-{media_index}-{safe_name}"
            try:
                actual_size = download_with_size_fallback(oidc_token, channel, message_id, destination, entry["file_unique_id"], entry.get("file_size", 0))
                item = {"message_id": message_id, "media_index": media_index, "media_type": media_type, "name": destination.name, "bytes": destination.stat().st_size, "telegram_reported_bytes": actual_size, "sha256": sha256(destination), "status": "downloaded"}
                manifest["downloads"].append(item)
                if destination.suffix.lower() in {".zip", ".rar"}:
                    state = {"entries": 0, "expanded": 0, "files": manifest["files"], "message_id": message_id}
                    with destination.open("rb") as source:
                        signature = source.read(8)
                    target_dir = OUT / f"message-{message_id}"
                    if signature.startswith(b"Rar!"):
                        unpack_rar(destination, target_dir, 1, state); item["container_format"] = "RAR"
                    else:
                        unpack_zip(destination, target_dir, 1, state); item["container_format"] = "ZIP"
                    item["extracted_entries"] = state["entries"]; item["expanded_bytes"] = state["expanded"]
                else:
                    target = OUT / f"message-{message_id}" / destination.name
                    target.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(destination, target)
                    manifest["files"].append({"path": str(target.resolve().relative_to(ROOT.resolve())), "name": target.name, "bytes": target.stat().st_size, "sha256": sha256(target), "extension": target.suffix.lower(), "source_message_id": message_id, "media_type": media_type})
            except Exception as exc:
                failed_messages.add(message_id)
                header = b""
                if destination.exists():
                    with destination.open("rb") as source: header = source.read(64)
                manifest["downloads"].append({"message_id": message_id, "media_index": media_index, "media_type": media_type, "status": "downloaded_but_unpacked_failed", "error": str(exc)[:240], "preserved_original": str(destination.relative_to(ROOT)) if destination.exists() else None, "bytes": destination.stat().st_size if destination.exists() else 0, "header_hex": header.hex(), "header_ascii": "".join(chr(b) if 32 <= b < 127 else "." for b in header)})

    for item in manifest["files"]:
        try:
            index_file(item, oidc_token, channel)
        except Exception as exc:
            item["index_status"] = "failed"
            item["index_error"] = str(exc)[:240]
            failed_messages.add(int(item["source_message_id"]))

    for message_id in ids:
        if message_id not in failed_messages:
            try:
                acknowledge_message(oidc_token, message_id, channel)
            except Exception as exc:
                failed_messages.add(message_id)
                manifest["downloads"].append({"message_id": message_id, "status": "ack_failed", "error": str(exc)[:240]})

    (ROOT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "downloaded": len([x for x in manifest["downloads"] if x["status"] == "downloaded"]),
        "failed_or_missing": len([x for x in manifest["downloads"] if x["status"] != "downloaded"]),
        "extracted_files": len(manifest["files"]),
        "indexed": len([x for x in manifest["files"] if x.get("index_status") in ("indexed", "already_indexed")]),
        "index_failed": len([x for x in manifest["files"] if x.get("index_status") == "failed"]),
        "manifest": str(ROOT / "manifest.json"),
    }, ensure_ascii=False))

if __name__ == "__main__":
    main()
