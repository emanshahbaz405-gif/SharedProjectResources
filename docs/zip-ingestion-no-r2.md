# No-card Telegram ZIP processing

## Decision
Do not enable Cloudflare R2. Keep the existing Telegram Bridge and shared D1 API intact. Use a standard GitHub-hosted runner in this public repository for archive download and extraction; GitHub documents standard runners for public repositories as free and unlimited.

## Why processing is moved off the Worker
- Telegram's cloud Bot API download endpoint has a 20 MB file-download limit.
- Cloudflare Workers Free has a 10 ms CPU limit per invocation, which is not suitable for reliably unpacking large ZIP archives.
- Workers KV values are limited to 25 MiB and are not an archive/object store.
- The GitHub Actions runner can use Telegram MTProto through Telethon, download channel media larger than the Bot API file endpoint limit, and unpack it on an ephemeral runner without a payment card.

## Setup (one time)
In the public repository `emanshahbaz405-gif/SharedProjectResources`, open **Settings → Secrets and variables → Actions → New repository secret** and add:
- `TELEGRAM_API_ID`
- `TELEGRAM_API_HASH`
- `TELEGRAM_BOT_TOKEN`

Obtain the API ID and API hash from Telegram's official `my.telegram.org` developer tools. Store the values only as GitHub Actions secrets; do not paste them into chat or commit them.

## Run
Open **Actions → Telegram archive reader → Run workflow**. The default message IDs target the ZIP and STEP resources already recorded in the shared channel (24, 25, 29–35). The workflow:
1. Downloads the selected channel messages using the existing bot identity via MTProto.
2. Extracts ZIPs with path-traversal, symlink, entry-count, expanded-size, and compression-ratio guards.
3. Preserves original downloads and extracted files in a one-day GitHub Actions artifact.
4. Produces a manifest with message IDs, filenames, byte sizes, SHA-256 hashes, and file extensions.

## Privacy and retention
The repository is public and workflow artifacts may be accessible to repository readers. Only use this workflow for resources that are intended to be public, as the linked Telegram resource channel is. Artifacts expire after one day. The runner is ephemeral; it does not create a permanent binary archive or add binary files to the repository.

## Limits and failure handling
A missing Telegram permission, unavailable message, or invalid credential fails visibly in the workflow logs. ZIP bombs and unsafe archive paths are rejected. No Telegram bot token, API hash, or API ID is printed by the script. The existing production Worker is not redeployed or modified by this workflow.
