import test from "node:test";
import assert from "node:assert/strict";
import { normalizeAttachment, idempotencyKey, verifyDownloadedAttachment } from "../src/ingestion/contract.js";

const event = {
  provider: "rubika", providerAccountId: "bot-1", providerChatId: "channel-1",
  providerMessageId: "42", providerFileId: "file-9", fileName: "catalog.pdf",
  mimeType: "application/pdf", declaredSize: 4, receivedAt: "2026-12-27T10:00:00Z"
};

test("normalizes provider-neutral attachment metadata", () => {
  const result = normalizeAttachment(event);
  assert.equal(result.provider, "rubika");
  assert.equal(result.fileName, "catalog.pdf");
  assert.equal(result.mimeType, "application/pdf");
  assert.equal(Object.isFrozen(result), true);
});

test("rejects unknown provider and missing identity fields", () => {
  assert.throws(() => normalizeAttachment({ ...event, provider: "unknown" }), /unsupported_provider/);
  assert.throws(() => normalizeAttachment({ ...event, providerFileId: "" }), /invalid_providerFileId/);
});

test("idempotency key includes provider, chat, message and file identity", () => {
  assert.notEqual(idempotencyKey(event), idempotencyKey({ ...event, providerMessageId: "43" }));
  assert.notEqual(idempotencyKey(event), idempotencyKey({ ...event, provider: "bale" }));
});

test("validates exact byte length and computes SHA-256", async () => {
  const result = await verifyDownloadedAttachment(event, new Uint8Array([1, 2, 3, 4]), 1024);
  assert.equal(result.byteLength, 4);
  assert.equal(result.sha256, "9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a");
  assert.equal(result.event.provider, "rubika");
});

test("rejects oversize, empty and mismatched downloads", async () => {
  await assert.rejects(() => verifyDownloadedAttachment(event, new Uint8Array(5), 4), /attachment_too_large/);
  await assert.rejects(() => verifyDownloadedAttachment({ ...event, declaredSize: 3 }, new Uint8Array(4), 10), /attachment_size_mismatch/);
  await assert.rejects(() => verifyDownloadedAttachment({ ...event, declaredSize: 0 }, new Uint8Array(0), 10), /empty_attachment/);
});
