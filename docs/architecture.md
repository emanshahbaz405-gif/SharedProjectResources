# Shared Project Resources Architecture

This repository hosts reusable infrastructure consumed by IlianaLift, Tesltec, and future projects. It is not owned by any single project.

## Current baseline

- Existing Telegram webhook Worker is preserved at `services/telegram-bridge/src/index.js`.
- Existing Cloudflare KV binding `UPDATES` is retained for Telegram update metadata.
- Existing bot token, admin secret, and webhook secret remain Cloudflare secrets and are never committed.
- The current Worker records Telegram message metadata and can proxy media temporarily; it does not yet persist PDFs or extract their contents.

## Target document pipeline

1. Telegram webhook receives a channel post and records document metadata.
2. An authenticated ingestion job resolves the Telegram file and downloads the original bytes.
3. Original files are stored durably in R2; D1 stores metadata, project grants, processing state, extracted text and page/chunk references.
4. PDF text extraction runs asynchronously. Scanned pages are routed through OCR; results retain page numbers and provenance.
5. Search API enforces project-level authorization before returning document matches or content.
6. Each project assistant uses the same service API with its own scoped credential; no project receives another project's documents by default.

## Deployment safety

Do not deploy over the live Worker until its existing secrets, KV binding, webhook URL and allowed updates are verified. Never call Telegram setWebhook with `drop_pending_updates: true`. The current live Worker remains the production source of truth until a safe cutover is explicitly validated.

## Storage decision

R2 is required for durable original PDF storage. The Cloudflare account currently reports R2 is not enabled. Do not substitute KV for large or permanent documents. Existing D1 database `ilianalift-app` is project-specific and must not be repurposed as the shared cross-project document database.
