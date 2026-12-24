# No-card Telegram ZIP processing

## Decision
Do not enable Cloudflare R2. Keep the existing Telegram Bridge and shared D1 API intact. Use a standard GitHub-hosted runner in this public repository for archive extraction. GitHub documents standard runners for public repositories as free and unlimited.

## Why processing is moved off the Worker
- Telegram's hosted Bot API download endpoint is limited to 20 MB per file.
- Cloudflare Workers Free has a 10 ms CPU limit per invocation, which is not suitable for reliably unpacking large ZIP archives.
- Workers KV values are limited to 25 MiB and are not an archive/object store.
- GitHub Actions can perform ZIP extraction on an ephemeral runner without a payment card or a separate server.

## One-time setup (no phone-based Telegram API registration)
In `emanshahbaz405-gif/SharedProjectResources`, open **Settings → Secrets and variables → Actions → New repository secret** and add:
- `TELEGRAM_BOT_TOKEN`: the existing bot token used by the Telegram Bridge.
- `BRIDGE_ADMIN_SECRET`: the existing bridge admin secret used to read update metadata.

Store both only as GitHub Actions secrets. Do not paste them into chat or commit them. No Telegram API ID/hash or new phone-number registration is needed.

## Run
Open **Actions → Telegram archive reader → Run workflow**. The default message IDs target the ZIP and STEP resources already recorded in the shared channel (24, 25, 29–35). The workflow:
1. Reads file metadata from the existing Bridge's authenticated `/updates` endpoint.
2. Downloads each file through the existing Telegram Bot API identity.
3. Extracts ZIPs with path-traversal, symlink, entry-count, expanded-size, and compression-ratio guards.
4. Preserves original downloads and extracted files in a one-day GitHub Actions artifact.
5. Produces a manifest with message IDs, filenames, byte sizes, SHA-256 hashes, and file extensions.

## Privacy and retention
The repository is public and workflow artifacts may be accessible to repository readers. Only use this workflow for resources intended to be public, as the linked Telegram resource channel is. Artifacts expire after one day. The runner is ephemeral; it does not create a permanent binary archive or add binary files to the repository.

## Limits and failure handling
Telegram Bot API download is limited to 20 MB per file. Files larger than this (notably the 104 MB ZIP at message 35, and potentially any file exceeding the Bot API cap) are recorded as failed rather than silently skipped. Those require splitting into smaller Telegram documents or a separately hosted local Bot API server. ZIP bombs and unsafe archive paths are rejected. The script does not print bot tokens or signed URLs.

## Production safety
This workflow does not modify or redeploy the production Telegram Bridge. It is an on-demand extraction worker attached to the existing shared infrastructure, not a second document database or project-specific service.
