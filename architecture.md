# Shared Project Resources Architecture

This repository hosts reusable infrastructure consumed by IlianaLift, Tesltec, and future projects. It is not owned by any single project.

## R2-free storage decision
R2 activation requires account/billing details unavailable to the owner. The initial workflow keeps original files in the existing Telegram resources channel and stores searchable metadata and extracted text in the dedicated shared D1 database. No private PDFs are committed to this public repository.

## Data flow
1. The existing Telegram Bridge receives channel posts and records document metadata in its existing KV namespace.
2. An authenticated ingestion endpoint uses the Telegram Bot API to download a PDF from its Telegram file ID, extract text, and store metadata, page text, searchable chunks, and audit events in shared D1.
3. Original PDF bytes are not retained by this service; Telegram remains the source of truth.
4. The project-scoped API exposes document lists, text search, and page text only after checking a hashed project credential and an explicit project-document grant.
5. IlianaLift, Tesltec, and future projects consume the same API with separate credentials.

## Endpoints
- GET /health
- POST /internal/projects/provision (admin-only; returns a project token once)
- POST /internal/telegram/ingest (admin-only; accepts file_id, file_name, mime_type, channel, message_id, and project_ids)
- GET /v1/documents
- GET /v1/search?q=...
- GET /v1/documents/{document_id}

## Security and limits
- Admin secret protects provisioning and ingestion; project bearer tokens are stored as SHA-256 hashes.
- Project grants are enforced server-side for listing, search, and page retrieval.
- PDFs only; default maximum size 20 MiB.
- Telegram bot tokens and download URLs are never returned to project clients.
- Extracted document text is untrusted input.
- Original binaries are not retained permanently by the shared D1 API. The direct PDF API route marks scanned PDFs as `ocr_pending`; the GitHub Telegram archive workflow uses Tesseract for scanned PDFs and common image formats. That OCR path is currently Telegram-only and is not yet connected to Rubika/Bale.
- R2 or another object store can be added later without changing the project-level API contract.

## Multi-messenger extension
The intended next architecture adds independent Rubika, Bale, and WhatsApp Business Platform ingress adapters. Each adapter normalizes its provider webhook into a common attachment event, downloads and verifies the media server-side, then hands it to the same shared ingestion/idempotency and project-grant pipeline. The existing Telegram bridge remains active during rollout.

The provider-specific contracts, secret names, WhatsApp one-to-one/group constraints, retry model, security controls, and acceptance tests are specified in [docs/multi-messenger-ingestion.md](docs/multi-messenger-ingestion.md).

## Deployment safety
The production Telegram Bridge is preserved and is not redeployed by this documentation change. Do not reset the Telegram webhook or set drop_pending_updates to true. Keep all secrets in Cloudflare Worker secrets, never in Git.
