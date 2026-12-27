import { normalizeAttachment } from "./contract.js";

const ALLOWED_PROVIDERS = new Set(["bale", "rubika"]);

/**
 * Builds the authenticated internal request used by provider webhooks.
 * The API stores provider as documents.source and deduplicates within that source.
 */
export function createProviderIngestRequest({ provider, event, bytes, documentApiSecret }) {
  if (!ALLOWED_PROVIDERS.has(provider)) throw new TypeError("unsupported_source_provider");
  const normalized = normalizeAttachment(event);
  if (normalized.provider !== provider) throw new TypeError("provider_event_mismatch");
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) throw new TypeError("attachment_bytes_required");
  if (normalized.mimeType !== "application/pdf" &&
      !String(normalized.fileName || "").toLowerCase().endsWith(".pdf")) {
    throw new TypeError("pdf_only_ingestion_supported");
  }
  if (typeof documentApiSecret !== "string" || !documentApiSecret) {
    throw new TypeError("document_api_secret_required");
  }
  return new Request("https://document-api.internal/internal/ingest", {
    method: "POST",
    headers: {
      authorization: "Bearer " + documentApiSecret,
      "content-type": "application/pdf",
      "x-source-provider": provider,
      "x-source-channel": normalized.providerChatId,
      "x-source-message-id": normalized.providerMessageId,
      "x-source-file-unique-id": normalized.providerFileId,
      "x-file-name": encodeURIComponent(normalized.fileName || (provider + "-document.pdf"))
    },
    body: bytes
  });
}
