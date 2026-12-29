# Multi-messenger ingestion architecture

Status: **Bale and Rubika ingress Workers are deployed; end-to-end attachment ingestion is not yet verified.**

This design extends the existing shared ingestion system. It does not replace the current Telegram bridge, shared Document API, D1 database, KV namespace, or project grants.

## Goals

- Receive files from Rubika, Bale, and WhatsApp Business Platform without requiring ChatGPT uploads.
- Normalize provider-specific events into one internal envelope.
- Download each source file server-side, verify it, and submit it to the existing shared Document API.
- Preserve the original filename, provider, chat/message identity, byte length, MIME type, SHA-256, and source timestamp.
- Make retries idempotent and prevent one provider outage from affecting the others.
- Keep provider credentials in Cloudflare Worker secrets only.

## Existing deployed topology (must be preserved)

- `tesltec-telegram-bridge` remains deployed and retains its `UPDATES` KV binding and `DOCUMENT_API` service binding.
- `shared-project-resources-api` remains the canonical document API and retains its existing D1 binding.
- Telegram is not removed during migration. Its webhook, archive workflow, and MTProto fallback remain untouched unless a separate, verified migration is approved.
- No second D1 database, resource channel, or project-specific ingestion service is introduced.

## Proposed topology

Each provider has an independent ingress adapter, but all adapters call one shared ingestion function:

1. `POST /webhooks/rubika` — Rubika Bot API update receiver.
2. `POST /webhooks/bale` — Bale Bot API update receiver.
3. `GET|POST /webhooks/whatsapp` — Meta webhook verification and inbound message receiver.
4. Provider adapters authenticate and validate their webhook, extract attachment metadata, and normalize the event.
5. The adapter downloads media using the provider's official API and streams it to a bounded staging/ingestion path.
6. Shared ingestion computes SHA-256, validates MIME/signature/size, applies idempotency, and forwards the file to the existing Document API.
7. Existing project grants determine which projects can search and read extracted content.

The three provider routes may live in the existing Bridge Worker only after its complete source and current bindings are recovered into the public GitHub repository and reviewed. Do not deploy a replacement Worker from an incomplete source snapshot.

## Normalized event contract

All adapters must produce this provider-neutral structure before download:

```ts
type MessengerProvider = "rubika" | "bale" | "whatsapp";

interface IncomingAttachmentEvent {
  provider: MessengerProvider;
  providerAccountId: string;      // bot/business phone-number/account identifier
  providerChatId: string;         // channel/chat/conversation identifier
  providerMessageId: string;      // stable source message identifier
  providerFileId: string;         // provider's media/file identifier
  fileName: string | null;
  mimeType: string | null;
  declaredSize: number | null;
  caption: string | null;
  senderId: string | null;
  receivedAt: string;             // ISO-8601
  sourceUrl?: string;             // never expose outside server-side adapter
}
```

The provider adapter must not pass bot tokens, access tokens, signed media URLs, or webhook secrets into D1 records, client responses, logs, or GitHub artifacts.

## Provider adapter requirements

### Rubika

- Use the official Rubika Bot API v3 over HTTPS POST.
- Register a bot through Rubika's bot creation flow and store its token as `RUBIKA_BOT_TOKEN`.
- Configure the update endpoint using the documented bot endpoint method and a secret, unguessable webhook path or provider-supported verification.
- Normalize supported document/photo/video attachment updates. Preserve the source chat ID and message ID.
- Resolve file IDs through `getFile`, then download the returned URL server-side. Treat the returned URL as a short-lived secret.
- Confirm the bot can receive messages in the intended channel/group and test actual file-size limits before enabling production ingestion.
- Rubika's response envelope and method names differ from Telegram; do not reuse Telegram request/response parsing.

Official reference: https://rubika.ir/botapi

### Bale

- Use Bale's official Bot API endpoint and documented update delivery method (webhook or polling, whichever the account/API version supports).
- Store the token as `BALE_BOT_TOKEN`.
- Normalize document/photo/video attachment updates and preserve chat/message/file IDs.
- Resolve file metadata/download URL using the official file API. Download immediately; do not assume a Telegram-compatible URL shape or size limit.
- Test channel/group membership, attachment update shape, maximum downloadable file size, and webhook retry behavior against a real bot before production.
- Keep Bale-specific parsing in its adapter; never make the shared ingestion service depend on Bale's JSON schema.

Official reference: https://docs.bale.ai/

### Bale

- Added an isolated adapter at `src/ingestion/bale.js`; it accepts Bale-style `message` and `channel_post` updates, supports document/photo/video/audio/voice/animation file metadata, and enforces an explicit chat allowlist.
- The adapter uses `getFile` to resolve `file_path`, then downloads from the HTTPS Bale file endpoint on the exact `tapi.bale.ai` host. Downloads are bounded and checked against declared size before SHA-256 verification.
- Configure `BALE_BOT_TOKEN` and a separate high-entropy `BALE_WEBHOOK_SECRET` as Worker secrets. The intended endpoint path is `/bale/webhook/<secret>`; no provider-signed webhook header is assumed.
- The actual channel update payload, file download limit, and successful file response still require a live controlled test with this bot. Do not treat adapter unit tests as proof of production connectivity or real channel delivery.

Official developer reference: https://docs.bale.ai/
API base documented by Bale ecosystem implementations: https://tapi.bale.ai/bot<TOKEN>/METHOD_NAME. Confirm exact response fields and limits against a live bot before production activation.

### WhatsApp Business Platform

- Use Meta's official WhatsApp Cloud API only; the legacy On-Premises API is sunset.
- Store `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and `WHATSAPP_API_VERSION` as Worker secrets/configuration (the API version is non-secret but must be pinned).
- Verify the webhook challenge on GET and validate POST signatures using the app secret before accepting events.
- For inbound media, extract the media ID from the webhook, request media metadata from Graph API, then download the temporary media URL with the access token. Download immediately and persist the verified bytes/hash; do not persist temporary URLs.
- WhatsApp Cloud API is a business-number conversation integration, not a drop-in replacement for a public channel. The initial workflow must use an inbound one-to-one business chat unless the account is explicitly eligible for and configured with Meta's Groups API. Do not assume group support.
- Documents have different media size limits from images/audio/video. Validate the returned media size and actual download response; do not hardcode a universal 100 MB assumption.
- The business number, Meta app, business verification/permissions, webhook subscription, and user-initiated inbound message path must be configured before this adapter can work.

Official references:
- https://developers.facebook.com/documentation/business-messaging/whatsapp/overview
- https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks
- https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media

## Shared ingestion and idempotency

Use a provider-neutral idempotency key:

```
(provider, providerAccountId, providerChatId, providerMessageId, providerFileId)
```

If the same attachment is forwarded or re-delivered with a different message ID, also compare SHA-256 and file size to identify exact duplicate bytes. Do not collapse distinct source messages merely because their filenames match.

Suggested metadata fields (additive migration only, after reviewing the deployed D1 schema):

- `source_provider`
- `source_account_id`
- `source_chat_id`
- `source_message_id`
- `source_file_id`
- `source_received_at`
- `source_caption`
- `sha256`
- `byte_length`
- `mime_type`
- `ingestion_status`

Keep existing Telegram identity fields readable for backward compatibility. Existing project-document grants remain the only authorization mechanism for project consumers.

## Security requirements

- One secret set per provider; no shared token across providers.
- Webhook authentication before parsing or downloading attachments.
- Verify Meta's `X-Hub-Signature-256`; use provider-supported verification for Rubika/Bale, otherwise use high-entropy endpoint secrets plus strict source validation and replay protection.
- Apply request-body, attachment-count, per-file-size, expanded-archive-size, and processing-time limits.
- Validate file signatures, not just file extensions or MIME headers.
- Stream large files with bounded memory. Never buffer unbounded user-supplied media in Worker memory.
- Do not log access tokens, bot tokens, signed URLs, full phone numbers, or private message bodies.
- Store only metadata and extracted content in the current D1 workflow unless a separately approved object-storage design is implemented. Do not claim original binaries are permanently archived.
- Maintain audit records for accepted, rejected, duplicate, downloaded, indexed, and failed events.
- Apply rate limits per provider/account/chat and reject replayed webhook deliveries safely.

## Failure and retry model

- A webhook should acknowledge only after the event is durably recorded or safely queued.
- Retry transient provider download failures with bounded exponential backoff and jitter.
- Treat expired media URLs as refreshable: request a fresh URL by provider file/media ID.
- Permanent errors (revoked token, bot removed from channel, unsupported media, oversize file) must be visible in the ingestion manifest and must not be reported as successful.
- One provider's failure must not stop other provider routes.
- Preserve a dead-letter record with provider/message IDs and a redacted error code; never store the secret URL.

## Acceptance tests (required before enabling any provider)

1. Webhook authentication rejects invalid signatures/tokens.
2. Duplicate webhook delivery produces one document ingestion.
3. A text-only message is ignored or recorded without pretending it contains a file.
4. PDF, JPEG/PNG, ZIP, STEP/STP, and a generic binary attachment are classified correctly.
5. A file below 20 MiB downloads and hashes correctly.
6. A file above 20 MiB is tested against the provider's actual documented/observed limit; no universal limit is assumed.
7. Downloaded byte count and SHA-256 match the provider response or source fixture.
8. Expired media URL is refreshed and retried.
9. Revoked credentials and bot removal produce explicit failed states.
10. A provider outage does not block the other adapters or existing Telegram ingestion.
11. Project A cannot list/search/read a document without a grant; project B's grants remain isolated.
12. Logs, artifacts, and API responses contain no secrets or signed media URLs.

## Rollout sequence

1. Recover and commit the exact current Worker source and deployment configuration to `main`; verify it matches the deployed production version and bindings.
2. Add the normalized event contract and shared ingestion tests without changing production routes.
3. Implement and test Rubika adapter in isolation.
4. Implement and test Bale adapter in isolation.
5. Implement WhatsApp Cloud API adapter after Meta business onboarding and webhook configuration.
6. Run staging/controlled test attachments, including files above 20 MiB where supported.
7. Enable each provider independently using secrets supplied through Cloudflare's secret manager; never ask the owner to paste secrets into chat.
8. Verify D1 ingestion, SHA-256, idempotency, project grants, and audit records before declaring that provider operational.
9. Keep Telegram active until all required file workflows are verified on the replacement providers.

## Current implementation boundary

The exact deployed source exports for both existing Cloudflare Workers and redacted non-secret settings are now version-controlled under `cloudflare-export/`. The common ingestion contract and an isolated Rubika normalization/download module are also in `src/ingestion/`, with Node tests. The Rubika module is not yet wired to a production webhook route and has not been deployed. Its file-download hostname allowlist must be populated from an actual successful `getFile` response; do not assume a hostname or file-size limit. Production activation remains blocked on bot credentials, approved chat IDs, verified media-host details, end-to-end D1 ingestion, and read-back tests. Keep Telegram live throughout.


## Live verification update — 2026-12-29

- `tesltec-bale-ingress` and `tesltec-rubika-ingress` are deployed at 100% traffic. Their five-minute schedules, shared KV binding, Document API service binding, and provider secret bindings were preserved during the latest controlled deployment.
- Both provider webhook registration markers were refreshed after deployment. This confirms registration/reconciliation only; it is not proof of a delivered attachment.
- Bale has delivered authenticated webhook POSTs, but the observed user photo/message was sent to the bot's private chat, not the approved `Site Resources IlianaLift.ir` channel. The only observed channel event was the bot-join event. No Bale document is indexed in D1.
- Rubika has only produced an authenticated HEAD verification callback so far. No POST update or Rubika document is present in KV/D1.
- Provider ingress currently forwards PDF files only. Non-PDF photos and other media are acknowledged as `ignored_non_pdf`; image OCR and the Telegram archive runner are not yet wired into these provider paths. The current provider download cap is 20 MiB.
- On processing exceptions, both ingress Workers now return HTTP 503 after recording a redacted failure marker, allowing provider retry behavior instead of falsely acknowledging a failed ingestion. This change is deployed from commit `8ae6c163580e581ba8b32d46f7a9a55d041994c5`.
- The Telegram archive workflow remains green (run `52449713028`) and its temporary artifact now expires after one day. D1 currently contains 1,500 indexed `telegram_archive` records and no `bale`/`rubika` records.
- `project_credentials` currently has zero active credentials; app-level project API access is therefore not yet provisioned.

Do not mark Bale/Rubika ingestion complete until a real file posted in the approved source channel is downloaded, hash-verified, indexed, and read back through the project-scoped API.