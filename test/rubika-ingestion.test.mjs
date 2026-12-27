import test from "node:test";
import assert from "node:assert/strict";
import {
  isRubikaWebhookAuthorized, normalizeRubikaUpdate, validateRubikaDownloadUrl,
  getRubikaDownloadUrl, downloadRubikaAttachment
} from "../src/ingestion/rubika.js";

const update = {
  type: "NewMessage", chat_id: "channel-1",
  new_message: {
    message_id: "m-42", time: 1798372800, text: "catalog",
    sender_id: "user-7",
    file: { file_id: "file-9", file_name: "catalog.pdf", mime_type: "application/pdf", size: "4" }
  }
};
const allow = { accountId: "rubika-bot-1", allowedChatIds: ["channel-1"] };

test("accepts only secret-path webhook requests", () => {
  const secret = "a".repeat(40);
  assert.equal(isRubikaWebhookAuthorized(new Request("https://worker.test/rubika/webhook/" + secret), secret), true);
  assert.equal(isRubikaWebhookAuthorized(new Request("https://worker.test/rubika/webhook/wrong"), secret), false);
  assert.equal(isRubikaWebhookAuthorized(new Request("https://worker.test/rubika/webhook/" + secret), "short"), false);
});

test("normalizes both direct and official receiveUpdate-wrapped Rubika file events", () => {
  const event = normalizeRubikaUpdate(update, allow);
  const wrapped = normalizeRubikaUpdate({ update }, allow);
  assert.equal(wrapped.provider, "rubika");
  assert.equal(wrapped.providerChatId, "channel-1");
  assert.equal(wrapped.providerFileId, "file-9");
  assert.equal(event.provider, "rubika");
  assert.equal(event.providerChatId, "channel-1");
  assert.equal(event.providerFileId, "file-9");
  assert.equal(event.declaredSize, 4);
  assert.equal(event.fileName, "catalog.pdf");
});

test("rejects non-new messages and chats outside the allowlist", () => {
  assert.throws(() => normalizeRubikaUpdate({ ...update, type: "UpdatedMessage" }, allow), /not_new_message/);
  assert.throws(() => normalizeRubikaUpdate({ ...update, chat_id: "other" }, allow), /not_allowed/);
  assert.throws(() => normalizeRubikaUpdate(update, { accountId: "bot-1", allowedChatIds: [] }), /allowlist_required/);
});

test("download URL must be HTTPS and on an explicit host allowlist", () => {
  assert.equal(validateRubikaDownloadUrl("https://files.rubika.ir/a/b", ["files.rubika.ir"]), "https://files.rubika.ir/a/b");
  assert.throws(() => validateRubikaDownloadUrl("http://files.rubika.ir/a", ["files.rubika.ir"]), /not_allowed/);
  assert.throws(() => validateRubikaDownloadUrl("https://evil.example/a", ["files.rubika.ir"]), /not_allowed/);
  assert.throws(() => validateRubikaDownloadUrl("https://user@files.rubika.ir/a", ["files.rubika.ir"]), /not_allowed/);
});

test("getFile uses the official API and extracts download_url", async () => {
  let called = false;
  const result = await getRubikaDownloadUrl({
    token: "secret-token", fileId: "file-9",
    fetchImpl: async (url, init) => {
      called = true;
      assert.match(url, /^https:\/\/botapi\.rubika\.ir\/v3\/secret-token\/getFile$/);
      assert.equal(init.method, "POST");
      assert.deepEqual(JSON.parse(init.body), { file_id: "file-9" });
      return Response.json({ status: "OK", data: { download_url: "https://files.rubika.ir/a" } });
    }
  });
  assert.equal(called, true);
  assert.equal(result, "https://files.rubika.ir/a");
});

test("downloads bytes, checks declared size and computes shared SHA-256", async () => {
  const event = normalizeRubikaUpdate(update, allow);
  const result = await downloadRubikaAttachment({
    event, token: "secret-token", maxBytes: 16, allowedDownloadHosts: ["files.rubika.ir"],
    fetchImpl: async (url, init) => {
      if (init.method === "POST") return Response.json({ status: "OK", data: { download_url: "https://files.rubika.ir/a" } });
      return new Response(new Uint8Array([1, 2, 3, 4]), { headers: { "content-length": "4" } });
    }
  });
  assert.equal(result.byteLength, 4);
  assert.equal(result.sha256, "9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a");
  await assert.rejects(() => downloadRubikaAttachment({
    event, token: "secret-token", maxBytes: 3, allowedDownloadHosts: ["files.rubika.ir"],
    fetchImpl: async (url, init) => init.method === "POST"
      ? Response.json({ status: "OK", data: { download_url: "https://files.rubika.ir/a" } })
      : new Response(new Uint8Array([1, 2, 3, 4]))
  }), /too_large/);
});
