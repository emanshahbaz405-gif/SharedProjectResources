import { normalizeAttachment } from "./contract.js";

const ALLOWED_PROVIDERS = new Set(["bale", "rubika"]);
const MAX_PROVIDER_BYTES = 20 * 1024 * 1024;

/**
 * Builds the authenticated internal request used by provider webhooks.
 * File bytes are forwarded unchanged; the canonical Document API validates
 * the declared MIME type, size and file signature before indexing.
 */
export function createProviderIngestRequest({ provider, event, bytes, documentApiSecret, maxBytes = MAX_PROVIDER_BYTES }) {
  if (!ALLOWED_PROVIDERS.has(provider)) throw new TypeError("unsupported_source_provider");
  const normalized = normalizeAttachment(event);
  if (normalized.provider !== provider) throw new TypeError("provider_event_mismatch");
  if (typeof documentApiSecret !== "string" || !documentApiSecret) {
    throw new TypeError("document_api_secret_required");
  }
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) throw new TypeError("attachment_bytes_required");
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || bytes.byteLength > maxBytes) {
    throw new TypeError("attachment_too_large");
  }
  if (normalized.declaredSize !== null && normalized.declaredSize !== bytes.byteLength) {
    throw new TypeError("attachment_size_mismatch");
  }
  const mimeType = normalized.mimeType || "application/octet-stream";
  return new Request("https://document-api.internal/internal/ingest", {
    method: "POST",
    headers: {
      authorization: "Bearer " + documentApiSecret,
      "content-type": mimeType,
      "x-source-provider": provider,
      "x-source-channel": normalized.providerChatId,
      "x-source-message-id": normalized.providerMessageId,
      "x-source-file-unique-id": normalized.providerFileId,
      "x-file-name": encodeURIComponent(normalized.fileName || (provider + "-attachment"))
    },
    body: bytes
  });
}
