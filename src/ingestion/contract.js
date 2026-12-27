const PROVIDERS = new Set(["telegram", "rubika", "bale", "whatsapp"]);

export function normalizeAttachment(input) {
  if (!input || typeof input !== "object") throw new TypeError("attachment_event_required");
  const required = ["provider", "providerAccountId", "providerChatId", "providerMessageId", "providerFileId"];
  for (const key of required) {
    if (typeof input[key] !== "string" || !input[key].trim()) throw new TypeError("invalid_" + key);
  }
  if (!PROVIDERS.has(input.provider)) throw new TypeError("unsupported_provider");
  const declaredSize = input.declaredSize == null ? null : Number(input.declaredSize);
  if (declaredSize !== null && (!Number.isSafeInteger(declaredSize) || declaredSize < 0)) {
    throw new TypeError("invalid_declared_size");
  }
  const receivedAt = input.receivedAt || new Date().toISOString();
  if (!Number.isFinite(Date.parse(receivedAt))) throw new TypeError("invalid_received_at");
  return Object.freeze({
    provider: input.provider,
    providerAccountId: input.providerAccountId.trim(),
    providerChatId: input.providerChatId.trim(),
    providerMessageId: input.providerMessageId.trim(),
    providerFileId: input.providerFileId.trim(),
    fileName: typeof input.fileName === "string" ? input.fileName.slice(0, 512) : null,
    mimeType: typeof input.mimeType === "string" ? input.mimeType.slice(0, 255).toLowerCase() : null,
    declaredSize,
    caption: typeof input.caption === "string" ? input.caption.slice(0, 4096) : null,
    senderId: typeof input.senderId === "string" ? input.senderId.slice(0, 256) : null,
    receivedAt: new Date(receivedAt).toISOString()
  });
}

export function idempotencyKey(event) {
  const e = normalizeAttachment(event);
  return [e.provider, e.providerAccountId, e.providerChatId, e.providerMessageId, e.providerFileId]
    .map(encodeURIComponent).join(":");
}

export async function sha256Hex(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyDownloadedAttachment(event, bytes, maxBytes) {
  const normalized = normalizeAttachment(event);
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new TypeError("invalid_max_bytes");
  if (data.byteLength === 0) throw new Error("empty_attachment");
  if (data.byteLength > maxBytes) throw new Error("attachment_too_large");
  if (normalized.declaredSize !== null && normalized.declaredSize !== data.byteLength) {
    throw new Error("attachment_size_mismatch");
  }
  return Object.freeze({
    event: normalized,
    byteLength: data.byteLength,
    sha256: await sha256Hex(data),
    idempotencyKey: idempotencyKey(normalized)
  });
}
