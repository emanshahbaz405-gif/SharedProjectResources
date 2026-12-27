# Implementation status

## Completed and verified

- Preserved the existing Telegram Bridge Worker and its original KV namespace; the webhook and existing media paths were not reset or replaced.
- Deployed the shared EU D1 database and schema for projects, hashed credentials, documents, grants, page text, chunks, and ingestion audit events.
- Deployed `shared-project-resources-api` with its D1 binding and the existing Telegram Bridge service binding.
- Deployed the Telegram Bridge update that forwards new PDF channel posts asynchronously to the shared Document API. A new channel post was received and processed successfully.
- Kept the shared service independent of the Tesltec repository; both IlianaLift and Tesltec have separate project IDs and document grants.
- Successfully ingested `10-HOME-LIFT-COMPONENTS.pdf` from Telegram message 15:
  - Telegram file size: 1,098,692 bytes.
  - 29 pages extracted; all 29 pages contain extracted text.
  - 31 page-aware text chunks indexed.
  - Document status: `indexed`.
  - Document ID: `af13230f-8ccf-4c24-ae62-e2831a724b4f`.
  - Grants exist for both `ilianalift` and `tesltec`.
  - Original binary remains in the Telegram channel; this workflow does not claim an R2 binary archive.
- Confirmed the source PDF contains the Hydronic MINI 80x5 table, including ram/cylinder dimensions, maximum static pressure (5 MPa), and damping stroke (35 mm). The 80x5 row does not publish d3, so its port connection remains unresolved.
- Corrected the indexed document's byte-size metadata using Telegram's recorded file size. The earlier ingestion attempt had failed; the subsequent retry succeeded.
- Added idempotent ingestion keyed by Telegram channel/message or file identity.
- Added project-scoped document listing, text search, and page retrieval with server-side grant checks.
- Added GitHub Actions validation for dependency installation, syntax checks, PDF package exports, and Wrangler bundle dry-run. Latest main run succeeded: `51510859995`.
- Cloudflare Git repository connection is configured for this repository on `main`.
- Specified the multi-messenger architecture for Rubika, Bale, and WhatsApp Cloud API in [docs/multi-messenger-ingestion.md](docs/multi-messenger-ingestion.md). This is an implementation specification, not a deployed adapter.

## Remaining integration work

- No project bearer credentials have been issued yet (`active_credentials = 0`). Issue a separate credential for IlianaLift and Tesltec, store each only in its own consumer's secret store, and never commit or expose the raw values.
- Connect the IlianaLift and Tesltec consumers to their own project-scoped API credentials, then verify document listing, search, and page retrieval independently for each project.
- OCR for future scanned/image-only PDFs is not implemented. This uploaded PDF has text on all 29 pages, so OCR was not needed for this document.
- R2 binary archival remains optional and is not required for the current searchable-text workflow.
- Hydronic MINI 80x5's exact pressure-port location/connector and native STEP/IGES geometry remain unresolved; request the manufacturer's current drawing or written confirmation before creating a pipe route or treating the reconstruction as manufacturing CAD.
- **Multi-messenger implementation is not deployed.** The current public repository contains architecture/status documentation but not the complete source for the deployed Bridge Worker or Document API. Recover and commit the exact deployed source before adding provider webhook routes.
- Create and configure Rubika and Bale bots; obtain their tokens directly in Cloudflare Worker secrets. Validate channel/group attachment delivery and real file-size limits.
- Complete Meta WhatsApp Business onboarding, phone-number registration, permissions, webhook subscription, and access-token setup before testing inbound media.
- Implement and test each provider adapter independently; verify signatures/secret validation, duplicate delivery, download refresh, SHA-256, idempotency, D1 grants, and failure reporting.
- WhatsApp's initial supported workflow is an inbound business-number conversation; do not assume public-channel or group support without explicit eligibility for Meta Groups API.

## Deployment safety

- Existing production Telegram Bridge and its KV namespace remain in place.
- Do not reset the Telegram webhook or set `drop_pending_updates: true`.
- Do not create a second resource channel, bridge, database, or project-specific ingestion pipeline.
- The existing project-specific database `ilianalift-app` remains untouched.
- Do not claim Rubika, Bale, or WhatsApp ingestion operational until a real attachment has been downloaded, hash-verified, indexed, and read back through the project-scoped API.
