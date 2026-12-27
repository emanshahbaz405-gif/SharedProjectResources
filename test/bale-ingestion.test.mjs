import test from "node:test";
import assert from "node:assert/strict";
import {
  isBaleWebhookAuthorized, normalizeBaleUpdate, validateBaleDownloadUrl,
  getBaleDownloadUrl, downloadBaleAttachment
} from "../src/ingestion/bale.js";

const update = {
  update_id: 17,
  channel_post: {
    message_id: 42, date: 1798372800, chat: { id: -10042, type: "channel" },
    caption: "catalog",
    document: { file_id: "bale-file-9", file_name: "catalog.pdf", mime_type: "application/pdf", file_size: 4 }
  }
};
const allow = { accountId: "bale-bot-1", allowedChatIds: ["-10042"] };

test("accepts only the configured high-entropy secret webhook path", () => {
  const secret = "b".repeat(40);
  assert.equal(isBaleWebhookAuthorized(new Request("https://worker.test/bale/webhook/" + secret), secret), true);
  assert.equal(isBaleWebhookAuthorized(new Request("https://worker.test/bale/webhook/wrong"), secret), false);
  assert.equal(isBaleWebhookAuthorized(new Request("https://worker.test/bale/webhook/" + secret), "short"), false);
});

test("normalizes a Bale channel_post document into the shared contract", () => {
  const event = normalizeBaleUpdate(update, allow);
  assert.equal(event.provider, "bale");
  assert.equal(event.providerChatId, "-10042");
  assert.equal(event.providerMessageId, "42");
  assert.equal(event.providerFileId, "bale-file-9");
  assert.equal(event.fileName, "catalog.pdf");
  assert.equal(event.declaredSize, 4);
});

test("supports regular message photos and rejects disallowed or text-only messages", () => {
  const photo = { message: {
    message_id: 9, date: 1798372800, chat: { id: "-10042" },
    photo: [{ file_id: "small" }, { file_id: "large", file_size: 4 }]
  }};
  assert.equal(normalizeBaleUpdate(photo, allow).providerFileId, "large");
  assert.throws(() => normalizeBaleUpdate({ ...update, channel_post: {
    ...update.channel_post, chat: { id: "other" }
  }}, allow), /not_allowed/);
  assert.throws(() => normalizeBaleUpdate({ message: {
    message_id: 1, chat: { id: "-10042" }, text: "hello"
  }}, allow), /file_missing/);
  assert.throws(() => normalizeBaleUpdate(update, { accountId: "bot", allowedChatIds: [] }), /allowlist_required/);
});

test("download URLs must use HTTPS and an explicitly allowed host", () => {
  assert.equal(validateBaleDownloadUrl("https://tapi.bale.ai/file/a", ["tapi.bale.ai"]), "https://tapi.bale.ai/file/a");
  assert.throws(() => validateBaleDownloadUrl("http://tapi.bale.ai/file/a", ["tapi.bale.ai"]), /not_allowed/);
  assert.throws(() => validateBaleDownloadUrl("https://evil.example/file/a", ["tapi.bale.ai"]), /not_allowed/);
  assert.throws(() => validateBaleDownloadUrl("https://user@tapi.bale.ai/file/a", ["tapi.bale.ai"]), /not_allowed/);
});

test("getFile resolves file_path into Bale's HTTPS file endpoint", async () => {
  const url = await getBaleDownloadUrl({
    token: "secret-token", fileId: "bale-file-9",
    fetchImpl: async (requestUrl, init) => {
      assert.match(requestUrl, /^https:\/\/tapi\.bale\.ai\/botsecret-token\/getFile$/);
      assert.equal(init.method, "POST");
      assert.deepEqual(JSON.parse(init.body), { file_id: "bale-file-9" });
      return Response.json({ ok: true, result: { file_path: "documents/catalog.pdf" } });
    }
  });
  assert.equal(url, "https://tapi.bale.ai/file/botsecret-token/documents/catalog.pdf");
});

test("downloads bytes, checks declared size and computes SHA-256", async () => {
  const event = normalizeBaleUpdate(update, allow);
  const result = await downloadBaleAttachment({
    event, token: "secret-token", maxBytes: 16,
    fetchImpl: async (url, init) => init.method === "POST"
      ? Response.json({ ok: true, result: { file_path: "documents/catalog.pdf" } })
      : new Response(new Uint8Array([1, 2, 3, 4]), { headers: { "content-length": "4" } })
  });
  assert.equal(result.byteLength, 4);
  assert.equal(result.sha256, "9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a");
  await assert.rejects(() => downloadBaleAttachment({
    event, token: "secret-token", maxBytes: 3,
    fetchImpl: async (url, init) => init.method === "POST"
      ? Response.json({ ok: true, result: { file_path: "documents/catalog.pdf" } })
      : new Response(new Uint8Array([1, 2, 3, 4]))
  }), /too_large/);
});
