# Implementation status

## Completed
- Preserved the deployed Telegram Bridge source in this public repository.
- Added a deployment configuration snapshot retaining the existing KV namespace binding.
- Added a safe local secrets template; no live secret values are stored in Git.
- Created the dedicated shared D1 database `shared-project-resources` in the EU jurisdiction (database ID is configured in Cloudflare, not a secret).
- Created the initial relational schema for projects, hashed project credentials, documents, project-document grants, page text, chunks, and ingestion audit events.

## Blocked / pending
- R2 is not enabled for this Cloudflare account. The R2 API returns error 10042 and instructs activation in the Cloudflare Dashboard. Durable storage of original PDFs cannot be completed until R2 is enabled.
- The current Telegram Bridge only records document metadata; it does not yet download PDFs into durable storage or extract text.
- PDF text extraction and OCR are not yet deployed. Scanned-PDF OCR needs a selected/verified OCR engine and page-rendering pipeline.
- The existing production Worker has not been redeployed or changed; safe cutover requires preserving all current secret values and verifying bindings first.
- Project credentials, API endpoints, queue processing, indexing, and cross-project integration tests remain to be implemented after storage is enabled.

## Required activation
Enable R2 in Cloudflare Dashboard for this account, then the service can create a private EU bucket and bind it to the document ingestion Worker. Do not upload private source documents to the public GitHub repository.
