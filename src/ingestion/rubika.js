import { normalizeAttachment, verifyDownloadedAttachment } from "./contract.js";

const RUBIKA_API_BASE = "https://botapi.rubika.ir/v3/";

function safeEqual(a, b) {
  const left = new TextEncoder().encode(String(a));
  const right = new TextEncoder().encode(String(b));
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

/**
 * Rubika's documented webhook endpoint has no documented signature header.
 * Use a high-entropy secret path and a chat allowlist; do not treat this as
 * equivalent to a provider-signed webhook.
 */
export function isRubikaWebhookAuthorized(request, expectedSecret) {
  if (typeof expectedSecret !== "string" || expectedSecret.length < 32) return false;
  const url = new URL(request.url);
  const prefix = "/rubika/webhook/";
  if (!url.pathname.startsWith(prefix)) return false;
  const supplied = decodeURIComponent(url.pathname.slice(prefix.length));
  return supplied.length >= 32 && safeEqual(supplied, expectedSecret);
}

function messageTimestamp(value) {
  if (value == null || value === "") return new Date().toISOString();
  const numeric = Number(value);
  const date = Number.isFinite(numeric)
    ? new Date(numeric < 1e12 ? numeric * 1000 : numeric)
    : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError("invalid_rubika_message_time");
  return date.toISOString();
}

/** Converts only a new message carrying a file into the shared event contract. */
export function normalizeRubikaUpdate(update, {
  accountId,
  allowedChatIds
} = {}) {
  if (!update || typeof update !== "object") throw new TypeError("invalid_rubika_update");
  // Official receiveUpdate webhook wraps the Update object in { update: ... }.
  update = update.update && typeof update.update === "object" ? update.update : update;
  if (update.type !== "NewMessage") throw new TypeError("rubika_update_not_new_message");
  if (typeof accountId !== "string" || !accountId.trim()) throw new TypeError("rubika_account_id_required");
  if (!Array.isArray(allowedChatIds) || allowedChatIds.length === 0) {
    throw new TypeError("rubika_chat_allowlist_required");
  }

  const chatId = String(update.chat_id || "").trim();
  if (!chatId || !allowedChatIds.map(String).includes(chatId)) {
    throw new Error("rubika_chat_not_allowed");
  }

  const message = update.new_message;
  const file = message?.file;
  if (!message || typeof message.message_id !== "string" || !file ||
      typeof file.file_id !== "string" || !file.file_id.trim()) {
    throw new TypeError("rubika_message_file_missing");
  }

  return normalizeAttachment({
    provider: "rubika",
    providerAccountId: accountId,
    providerChatId: chatId,
    providerMessageId: message.message_id,
    providerFileId: file.file_id,
    fileName: file.file_name || null,
    mimeType: file.mime_type || null,
    declaredSize: file.size == null ? null : file.size,
    caption: message.text || null,
    senderId: message.sender_id || null,
    receivedAt: messageTimestamp(message.time)
  });
}

export function validateRubikaDownloadUrl(downloadUrl, allowedHosts) {
  if (!Array.isArray(allowedHosts) || allowedHosts.length === 0) {
    throw new TypeError("rubika_download_host_allowlist_required");
  }
  let url;
  try { url = new URL(downloadUrl); } catch { throw new TypeError("invalid_rubika_download_url"); }
  const hosts = new Set(allowedHosts.map(x => String(x).toLowerCase()));
  if (url.protocol !== "https:" || url.username || url.password ||
      (url.port && url.port !== "443") || !hosts.has(url.hostname.toLowerCase())) {
    throw new Error("rubika_download_url_not_allowed");
  }
  return url.toString();
}

export async function getRubikaDownloadUrl({
  token, fileId, fetchImpl = fetch
}) {
  if (typeof token !== "string" || !token.trim()) throw new TypeError("rubika_bot_token_required");
  if (typeof fileId !== "string" || !fileId.trim()) throw new TypeError("rubika_file_id_required");
  const response = await fetchImpl(RUBIKA_API_BASE + encodeURIComponent(token) + "/getFile", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file_id: fileId })
  });
  if (!response.ok) throw new Error("rubika_getfile_http_" + response.status);
  const payload = await response.json();
  if (payload?.status !== "OK" || typeof payload?.data?.download_url !== "string") {
    throw new Error("rubika_getfile_failed");
  }
  return payload.data.download_url;
}

async function readLimitedBody(response, maxBytes) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("attachment_too_large");
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new Error("attachment_too_large");
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("attachment_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export async function downloadRubikaAttachment({
  event, token, maxBytes, allowedDownloadHosts, fetchImpl = fetch
}) {
  const normalized = normalizeAttachment(event);
  const rawUrl = await getRubikaDownloadUrl({ token, fileId: normalized.providerFileId, fetchImpl });
  const safeUrl = validateRubikaDownloadUrl(rawUrl, allowedDownloadHosts);
  const response = await fetchImpl(safeUrl, { method: "GET", redirect: "error" });
  if (!response.ok) throw new Error("rubika_media_download_http_" + response.status);
  const bytes = await readLimitedBody(response, maxBytes);
  return verifyDownloadedAttachment(normalized, bytes, maxBytes);
}
