# Security

- This repository is public. Commit source and documentation only; never commit live tokens, credentials, private documents, customer records, or signed download URLs.
- Cloudflare secrets: `ADMIN_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`.
- Enforce per-project grants on every document list, search, download, and content endpoint. Do not rely on client-side filtering.
- Store original files in private object storage. Deliver files only through short-lived, authenticated or signed access after checking project authorization.
- Validate Telegram webhook secret tokens, MIME type, file size, and content signatures. Treat filenames and extracted document text as untrusted input.
- Keep audit events for ingestion, access, processing failures, and permission changes.
