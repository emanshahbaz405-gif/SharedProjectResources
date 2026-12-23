# Security

- This repository is public. Commit source and documentation only; never commit live tokens, credentials, private documents, customer records, or signed download URLs.
- The production Telegram Bridge retains its existing secrets: `ADMIN_SECRET`, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_WEBHOOK_SECRET`.
- The new Document API uses a separate `ADMIN_SECRET`; the Bridge uses `DOCUMENT_API_SECRET` with the same randomly generated value and a non-secret `DOCUMENT_API_URL`.
- Keep all secret values in Cloudflare Worker secret bindings. Never ask the owner to paste tokens into chat.
- Enforce per-project grants on every document list, search, download, and content endpoint. Do not rely on client-side filtering.
- Validate Telegram webhook secret tokens, MIME type, file size, and PDF signatures. Treat filenames and extracted document text as untrusted input.
- Keep audit events for ingestion, access, processing failures, and permission changes.
- Original PDFs remain in the private Telegram resources channel; the API does not expose Telegram bot tokens or Telegram file download URLs.
