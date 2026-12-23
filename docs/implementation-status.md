# Implementation status

## Completed
- Preserved the deployed Telegram Bridge source and its existing KV binding in this public repository.
- Created the dedicated shared EU D1 database and its schema for projects, hashed credentials, documents, grants, page text, chunks, and ingestion audit events.
- Added an R2-free document API source on main. It downloads PDFs from Telegram on an authenticated ingestion request, extracts text, and stores searchable text and metadata in shared D1.
- Added project-scoped document listing, text search, and page retrieval with server-side grant checks.
- Kept original PDFs in Telegram; no source files or live secrets are committed to GitHub.

## Not yet completed / deployment required
- The document API Worker has not been deployed. Configure ADMIN_SECRET and TELEGRAM_BOT_TOKEN as Cloudflare Worker secrets first.
- Initial project credentials have not been provisioned; each returned token must be stored securely by its consumer.
- Telegram Bridge currently records PDF metadata but does not automatically invoke ingestion. An authorized admin request must provide the Telegram file_id; automatic event forwarding is a later integration.
- PDF extraction uses unpdf but has not yet been build-verified or validated against the channel sample.
- Scanned-PDF OCR is not implemented.
- API deployment, ingestion, authorization, and retrieval have not been end-to-end tested. Do not treat cross-project PDF reading as operational yet.

## Deployment safety
- Existing production Telegram Bridge remains unchanged and live.
- Do not reset the Telegram webhook or set drop_pending_updates to true.
- R2 is optional for the initial searchable-text workflow; it remains a future option for durable binary copies.
- Existing project-specific database ilianalift-app remains untouched.
