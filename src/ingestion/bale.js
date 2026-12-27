import { normalizeAttachment, verifyDownloadedAttachment } from "./contract.js";

const BALE_API_BASE = "https://tapi.bale.ai/bot";
const BALE_FILE_BASE = "https://tapi.bale.ai/file/bot";

function safeEqual(a, b) {
  const left = new TextEncoder().encode(String(a));
  const right = new TextEncoder().encode(String(b));
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    diff |= (left[i] || 0) ^ (right[i] || 0);
  }
  return diff === 0;
}

/** Bale documents a secret URL as webhook protection; it does not document a signed webhook header. */
export function isBaleWebhookAuthorized(request, expectedSecret) {
  if (typeof expectedSecret !== "string" || expectedSecret.length < 32) return false;
  const url = new URL(request.url);
  const prefix = "/bale/webhook/";
  if (!url.pathname.startsWith(prefix)) return false;
  let supplied;
  try { supplied = decodeURIComponent(url.pathname.slice(prefix.length)); } catch { return false; }
  return supplied.length >= 32 && safeEqual(supplied, expectedSecret);
}

function timestamp(value) {
  if (value == null || value === "") return new Date().toISOString();
  const numeric = Number(value);
  const date = Number.isFinite(numeric)
    ? new Date(numeric < 1e12 ? numeric * 1000 : numeric)
    : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError("invalid_bale_message_time");
  return date.toISOString();
}

function attachmentFromMessage(message) {
  if (!message || typeof message !== "object") return null;
  if (message.document?.file_id) {
    return { file: message.document, mimeType: message.document.mime_type || null };
  }
  for (const kind of ["video", "audio", "voice", "animation"]) {
    if (message[kind]?.file_id) return { file: message[kind], mimeType: message[kind].mime_type || null };
  }
  if (Array.isArray(message.photo) && message.photo.length) {
    const photo = [...message.photo].reverse().find(item => item?.file_id);
    if (photo) return { file: photo, mimeType: "image/jpeg" };
  }
  return null;
}

/** Supports ordinary messages and channel posts with document/media attachments. */
export function normalizeBaleUpdate(update, { accountId, allowedChatIds } = {}) {
  if (!update || typeof update !== "object") throw new TypeError("invalid_bale_update");
  if (typeof accountId !== "string" || !accountId.trim()) throw new TypeError("bale_account_id_required");
  if (!Array.isArray(allowedChatIds) || allowedChatIds.length === 0) {
    throw new TypeError("bale_chat_allowlist_required");
  }
  const message = update.channel_post || update.message;
  if (!message || !message.chat || message.message_id == null) {
    throw new TypeError("bale_message_missing");
  }
  const chatId = String(message.chat.id ?? "").trim();
  if (!chatId || !allowedChatIds.map(String).includes(chatId)) {
    throw new Error("bale_chat_not_allowed");
  }
  const found = attachmentFromMessage(message);
  if (!found || typeof found.file.file_id !== "string" || !found.file.file_id.trim()) {
    throw new TypeError("bale_message_file_missing");
  }
  return normalizeAttachment({
    provider: "bale",
    providerAccountId: accountId,
    providerChatId: chatId,
    providerMessageId: String(message.message_id),
    providerFileId: found.file.file_id,
    fileName: found.file.file_name || null,
    mimeType: found.mimeType,
    declaredSize: found.file.file_size == null ? null : found.file.file_size,
    caption: message.caption || message.text || null,
    senderId: message.from?.id == null ? null : String(message.from.id),
    receivedAt: timestamp(message.date)
  });
}

export function validateBaleDownloadUrl(downloadUrl, allowedHosts = ["tapi.bale.ai"]) {
  if (!Array.isArray(allowedHosts) || allowedHosts.length === 0) {
    throw new TypeError("bale_download_host_allowlist_required");
  }
  let url;
  try { url = new URL(downloadUrl); } catch { throw new TypeError("invalid_bale_download_url"); }
  const hosts = new Set(allowedHosts.map(host => String(host).toLowerCase()));
  if (url.protocol !== "https:" || url.username || url.password ||
      (url.port && url.port !== "443") || !hosts.has(url.hostname.toLowerCase())) {
    throw new Error("bale_download_url_not_allowed");
  }
  return url.toString();
}

async function baleApi({ token, method, payload, fetchImpl }) {
  if (typeof token !== "string" || !token.trim()) throw new TypeError("bale_bot_token_required");
  const response = await fetchImpl(BALE_API_BASE + encodeURIComponent(token) + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload || {})
  });
  if (!response.ok) throw new Error("bale_" + method.toLowerCase() + "_http_" + response.status);
  const data = await response.json();
  if (data?.ok !== true || !data?.result) throw new Error("bale_" + method.toLowerCase() + "_failed");
  return data.result;
}

export async function getBaleDownloadUrl({ token, fileId, fetchImpl = fetch }) {
  if (typeof fileId !== "string" || !fileId.trim()) throw new TypeError("bale_file_id_required");
  const file = await baleApi({ token, method: "getFile", payload: { file_id: fileId }, fetchImpl });
  if (typeof file.file_path !== "string" || !file.file_path.trim()) {
    throw new Error("bale_getfile_path_missing");
  }
  const path = file.file_path.replace(/^\/+/, "");
  const url = BALE_FILE_BASE + encodeURIComponent(token) + "/" +
    path.split("/").map(encodeURIComponent).join("/");
  return validateBaleDownloadUrl(url);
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

export async function downloadBaleAttachment({
  event, token, maxBytes, fetchImpl = fetch
}) {
  const normalized = normalizeAttachment(event);
  const url = await getBaleDownloadUrl({ token, fileId: normalized.providerFileId, fetchImpl });
  const response = await fetchImpl(url, { method: "GET", redirect: "error" });
  if (!response.ok) throw new Error("bale_media_download_http_" + response.status);
  const bytes = await readLimitedBody(response, maxBytes);
  return verifyDownloadedAttachment(normalized, bytes, maxBytes);
}
