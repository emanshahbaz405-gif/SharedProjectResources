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
- Recovered and committed the exact source exports for both deployed Cloudflare Workers plus redacted non-secret settings under `cloudflare-export/`; no production Worker was redeployed by this export.
- Added a provider-neutral ingestion contract with normalization, idempotency keys, byte-length validation, and SHA-256 verification; its GitHub Actions run `52127200547` completed successfully (5/5 tests).
- Added an isolated Rubika adapter in `src/ingestion/rubika.js`: secret-path webhook authorization helper, `NewMessage` attachment normalization, explicit chat allowlist, official `getFile` call, HTTPS download-host allowlist, bounded download reads, size validation, and SHA-256 verification. CI run `52128942065` completed successfully: 11/11 tests passed, 0 failed.

## Remaining integration work

- No project bearer credentials have been issued yet (`active_credentials = 0`). Issue a separate credential for IlianaLift and Tesltec, store each only in its own consumer's secret store, and never commit or expose the raw values.
- Connect the IlianaLift and Tesltec consumers to their own project-scoped API credentials, then verify document listing, search, and page retrieval independently for each project.
- The direct shared Document API PDF route does not run OCR and marks scanned PDFs `ocr_pending`. The GitHub Telegram archive workflow uses Tesseract OCR for scanned PDFs and common image formats; this processing path is not yet connected to Rubika/Bale.
- R2 binary archival remains optional and is not required for the current searchable-text workflow.
- Hydronic MINI 80x5's exact pressure-port location/connector and native STEP/IGES geometry remain unresolved; request the manufacturer's current drawing or written confirmation before creating a pipe route or treating the reconstruction as manufacturing CAD.
- **Rubika adapter is implemented as an isolated, tested module only; no Rubika webhook route is deployed or active.** The recovered Worker sources are archived in GitHub, but production integration still requires a reviewed route in the correct deployed Worker/API source and a controlled deployment.
- Rubika bot/token and Bale bot/token are configured in Cloudflare secret bindings; Bale bot has been added to the target channel as an administrator per owner confirmation. Validate live channel update delivery and real file-size limits before activation.
- Complete Meta WhatsApp Business onboarding, phone-number registration, permissions, webhook subscription, and access-token setup before testing inbound media.
- For Rubika, obtain bot token and approved chat/channel IDs directly in Cloudflare secrets/config; confirm bot membership and real attachment delivery. Capture the official `getFile` hostname from a real response and add it to the allowlist. Then wire the isolated module into the recovered Worker/API source, add replay/idempotency and D1 integration, and run a real file end-to-end test before activation.
- Bale adapter is now implemented and covered by isolated unit tests in `src/ingestion/bale.js` and `test/bale-ingestion.test.mjs`. It is not connected to a production webhook and has not downloaded/indexed a real channel file.
- Register `BALE_WEBHOOK_SECRET` (at least 32 random characters) in the `tesltec-telegram-bridge` Worker secrets; `BALE_BOT_TOKEN` was confirmed present. Then wire the adapter into the recovered Worker with approved channel IDs, webhook registration, replay/idempotency handling, shared Document API forwarding, and D1 read-back verification.
- Implement WhatsApp adapter independently; verify provider authentication, duplicate delivery, download refresh, SHA-256, idempotency, D1 grants, and failure reporting.
- WhatsApp's initial supported workflow is an inbound business-number conversation; do not assume public-channel or group support without explicit eligibility for Meta Groups API.

## Deployment safety

- Existing production Telegram Bridge and its KV namespace remain in place.
- Do not reset the Telegram webhook or set `drop_pending_updates: true`.
- Do not create a second resource channel, bridge, database, or project-specific ingestion pipeline.
- The existing project-specific database `ilianalift-app` remains untouched.
- Do not claim Rubika, Bale, or WhatsApp ingestion operational until a real attachment has been downloaded, hash-verified, indexed, and read back through the project-scoped API.

## Multi-messenger source-aware API work (2026-12-27)

- Added a source-aware internal PDF ingestion route at `POST /internal/ingest` in the recovered API bundle. It accepts only `bale` or `rubika` through the authenticated internal request, and records the provider value in `documents.source` and the ingestion event type.
- Existing `/internal/telegram/ingest` and `/internal/telegram/archive-index` behavior is preserved.
- Added `src/ingestion/provider-forward.js` and `test/provider-forward.test.mjs` to standardize provider identity, channel/message/file metadata and authenticated forwarding.
- The three new provider-forward tests passed locally with Node's test runner.
- This is source preparation only: the API and bridge Worker have not yet been deployed with the new route; Bale and Rubika webhooks are not yet active.
- Production activation still requires the Worker webhook handlers, channel-ID allowlists, Rubika's real `getFile` download hostname verification, live file delivery, and D1 read-back verification. Do not treat either provider as operational until those checks pass.


## Multi-messenger production rollout (2026-12-27, latest)

- Updated the Rubika adapter to accept the official `receiveUpdate` webhook envelope (`{ update: ... }`); added a regression test.
- Added additive Bale and Rubika webhook routes to `cloudflare-export/tesltec-telegram-bridge/worker.js`. Telegram webhook route and scheduled reconciliation remain intact.
- Provider updates are retained in KV; chat allowlisting is enforced before PDF download. The expected channel identity is checked against the supplied channel name/username. Unmatched chats remain pending for admin approval.
- Bale PDF downloads are restricted to HTTPS on `tapi.bale.ai`; Rubika download URLs require an exact host allowlist captured from `getFile` and approved before download.
- PDF-only forwarding calls the source-aware `POST /internal/ingest` API route. The API stores `bale` or `rubika` as `documents.source` and deduplicates by source/chat/message/file identifiers. Existing Telegram endpoints retain their previous behavior.
- CI run #15 passed, including adapter tests, Worker syntax/source checks, and API source contract checks.
- Production API Worker `shared-project-resources-api` deployed successfully (version `c7930ae4-d111-483d-a05c-6481e2a2528a`).
- Production bridge Worker `tesltec-telegram-bridge` deployed successfully (version `2cc86e10-623f-428f-8a8d-3d4565d0572f`). Required secret bindings, service binding, and KV binding were preserved. A stray plain-text binding with a misspelled Bale secret name was removed.
- The bridge has a five-minute Cron trigger. Provider webhook registration and backlog capture are performed by its next scheduled reconciliation. At the time of this status update, the provider registration markers had not yet appeared in KV; do not mark live ingestion complete until registration, real delivery, and D1 read-back are verified.


## Webhook secret hardening and provider validation (2026-12-27)

- Rotated `BALE_WEBHOOK_SECRET` and `RUBIKA_WEBHOOK_SECRET` to fresh 256-bit random values stored only as Cloudflare secret bindings; values are not recorded in GitHub or this status file.
- Updated the bridge so webhook marker records store only a redacted path placeholder, never the secret-bearing webhook URL. Previous KV marker URLs were overwritten to remove the old path values and force re-registration.
- CI run #19 passed, including Worker syntax/source checks for secret-redacted markers and adapter/API tests.
- Bale backlog identified the intended channel as chat ID `4379269512`, title `Site Resources IlianaLift.ir`, username `siteresourcesilianaliftir`; it was auto-approved. A separate private chat was kept pending and is not allowed.
- The captured Bale channel event was the bot-join event and contained no file. The captured private `/start` messages were not ingested.
- Rubika webhook registration previously returned success and two backlog updates were reported, but neither produced a normalized message record in KV. A real channel file event is still needed to verify the Rubika payload and download hostname.
- After secret rotation, the marker records are deliberately marked for reconciliation. Do not mark the rotated webhooks active until the next scheduled reconciliation updates both markers and a real delivery is accepted.
- No PDF has yet been confirmed in D1 from Bale or Rubika.


## Admin-triggered webhook reconciliation (2026-12-27)

- CI run #21 passed after adding an admin-triggered reconciliation action to the existing `/setup` page.
- Bridge Worker latest deployment: `4fa818fa-5df8-491e-8f4f-2d6a13a3acc2`.
- The setup page button now reads «بررسی اتصال و ثبت پیام‌رسان‌ها» and calls the existing admin-protected `/register` route; that route reconciles Telegram, Bale, and Rubika without returning webhook secrets.
- Provider secret bindings have been rotated; the old secret-bearing KV marker URLs have been replaced with a non-secret pending marker. Final webhook re-registration remains pending until this admin action runs or the next confirmed scheduled execution.


## Rubika webhook route investigation — 2026-12-27

- Confirmed the Rubika API endpoint registration call uses `updateBotEndpoints` with `type: "ReceiveUpdate"` and the configured Worker URL. This confirms API acceptance only; Rubika does not expose a matching read-back verification in the current integration.
- Found a payload compatibility gap: the Worker parser handled the wrapped `update.new_message` envelope but did not handle the documented legacy `inline_message` envelope for `ReceiveUpdate`. Added support for both shapes in parsing and safe webhook diagnostics.
- Enabled Cloudflare Worker Observability. Persistent custom logs are enabled at 100% sampling; automatic invocation logs and traces are disabled so the secret-bearing webhook URL path is not copied into telemetry. The Worker emits only redacted provider/method/status log markers. Previously observability was unset, so the earlier message cannot be reconstructed from Cloudflare logs.
- CI run #28 passed for commit `42f58a36ab41c1617d344d1573affa406b6025b8`; CI run #29 passed for commit `c61ea73250a1fa1ff17ba6d6e4beb2c24921672d`.
- Deployed Worker version 39 (`a4626478-ef68-4d7f-a61a-fb9b52d15933`) to 100% traffic; deployment `31fe9488-3183-4cba-a9ed-2f698c9eb6a9`. Follow-up safe logging deployed as version 40 (`32f54db2-786a-48a6-a16e-a4886dae113e`) to 100%; deployment `cadf5c1e-bfd4-4b50-b74a-e312cd81c5ec`.
- Real Rubika callback delivery remains unverified until a new message arrives after this deployment. Do not mark ingestion complete until `provider-webhook-last:rubika` is populated and the event shape/chat/message identifiers are confirmed.


## Current production verification — 2026-12-29

This section supersedes earlier rollout bullets that described provider ingress as not deployed.

- Production ingress versions for Bale and Rubika were uploaded and deployed to 100% traffic. The KV, service, provider secret, and five-minute Cron bindings were verified after deployment.
- Both provider registration markers refreshed successfully after deployment. Bale's last actual POST came from a private chat; the approved resource channel has only produced the bot-join event. Rubika has only produced a HEAD verification callback, with no POST update.
- No D1 documents currently have `source='bale'` or `source='rubika'`. Do not claim live ingestion for either provider.
- Both provider Workers now return HTTP 503 on processing exceptions so failed downloads/indexing are not acknowledged as successful. Contract CI run `52449712895` passed.
- The provider adapters still accept only PDF for Document API ingestion. Photos and non-PDF documents are currently recorded/ignored, not OCR-indexed. The Telegram archive workflow supports Tesseract OCR for images and scanned PDFs, but that runner is not connected to provider ingress.
- The Telegram archive workflow run `52449713028` completed successfully; its temporary artifact expires after one day. D1 has 1,500 indexed Telegram archive records.
- There are zero active project bearer credentials in `project_credentials`; IlianaLift and Tesltec client authentication still needs provisioning.
