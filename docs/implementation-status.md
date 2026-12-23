# Implementation status

## Completed
- Preserved the deployed Telegram Bridge source and its existing KV binding in this public repository.
- Created the dedicated shared EU D1 database and schema for projects, hashed credentials, documents, grants, page text, chunks, and ingestion audit events.
- Seeded the shared D1 project registry with active project IDs `ilianalift` and `tesltec`; no project bearer credentials have been issued yet.
- Implemented an R2-free Document API that accepts PDF bytes from the Telegram Bridge, extracts text with `unpdf`, and stores page text and page-accurate chunks in D1.
- Added idempotent ingestion keyed by Telegram channel/message or file identity. PDFs with no extractable text are marked `ocr_pending` instead of being reported as fully indexed.
- Added project-scoped document listing, text search, and page retrieval with server-side grant checks. New channel PDFs are intended to be granted to both registered projects under the shared-channel policy.
- Added Telegram Bridge source changes to forward new PDF channel posts asynchronously to the shared Document API. These changes are in GitHub only and have not yet been deployed to the live Bridge.
- Added GitHub Actions validation: dependency install, syntax check, PDF package export check, and Wrangler bundle dry-run. Latest run succeeded: `51400721502`.
- Created the Cloudflare Git repository connection for `SharedProjectResources` on `main`.
- Located the existing channel metadata for `10-HOME-LIFT-COMPONENTS.pdf` in the Bridge KV namespace (Telegram message 12, 1,098,692 bytes). Its content has not yet been downloaded or indexed.

## Pending deployment and integration
- The Document API Worker `shared-project-resources-api` has not yet been deployed.
- Cloudflare Git Builds deployment setup is pending. The connected Cloudflare API session lacks the API Tokens Write permission needed to create a dedicated build token through the API. Complete the Git-connected Worker build setup in the Cloudflare Dashboard, or reconnect Cloudflare with the required narrowly scoped permissions.
- After deployment, set a randomly generated shared ingestion secret as `ADMIN_SECRET` on the Document API and `DOCUMENT_API_SECRET` on the Telegram Bridge. Set `DOCUMENT_API_URL` on the Bridge to the new Worker URL. Never place these values in GitHub or chat.
- Deploy the Bridge code update through the content-only Worker script endpoint, preserving its existing Telegram bot token, webhook secret, KV binding, and webhook URL.
- Ingest and validate the existing `10-HOME-LIFT-COMPONENTS.pdf` file; then verify page text, search results, project grants, and duplicate-delivery handling.
- Provision separate project bearer credentials for IlianaLift and Tesltec and store them securely in their respective consumers.
- OCR for scanned/image-only pages is not implemented yet.

## Deployment safety
- Existing production Telegram Bridge remains unchanged and live.
- Do not reset the Telegram webhook or set `drop_pending_updates: true`.
- R2 is optional for the searchable-text workflow; it remains a future option for durable binary copies.
- Existing project-specific database `ilianalift-app` remains untouched.
