import test from "node:test";
import assert from "node:assert/strict";
import { createProviderIngestRequest } from "../src/ingestion/provider-forward.js";

const event = {
  provider: "bale", providerAccountId: "bot-1", providerChatId: "-100",
  providerMessageId: "42", providerFileId: "file-1", fileName: "catalog.pdf",
  mimeType: "application/pdf", declaredSize: 6, receivedAt: "2026-12-27T00:00:00.000Z"
};

test("builds source-aware Bale request and preserves PDF bytes", async () => {
  const bytes = new Uint8Array([37, 80, 68, 70, 45, 49]);
  const request = createProviderIngestRequest({ provider: "bale", event, bytes, documentApiSecret: "internal-secret" });
  assert.equal(new URL(request.url).pathname, "/internal/ingest");
  assert.equal(request.headers.get("x-source-provider"), "bale");
  assert.equal(request.headers.get("x-source-channel"), "-100");
  assert.equal(request.headers.get("x-source-message-id"), "42");
  assert.equal(request.headers.get("x-source-file-unique-id"), "file-1");
  assert.equal(request.headers.get("content-type"), "application/pdf");
  assert.equal(new TextDecoder().decode(await request.arrayBuffer()), "%PDF-1");
});

test("forwards non-PDF image and text attachments without changing their bytes", async () => {
  for (const [mimeType, fileName, bytes] of [
    ["image/png", "shaft.png", new Uint8Array([137, 80, 78, 71])],
    ["text/plain", "notes.txt", new TextEncoder().encode("shaft dimensions")],
    ["application/zip", "drawings.zip", new Uint8Array([80, 75, 3, 4])]
  ]) {
    const request = createProviderIngestRequest({
      provider: "rubika",
      event: { ...event, provider: "rubika", mimeType, fileName, declaredSize: bytes.byteLength },
      bytes, documentApiSecret: "s"
    });
    assert.equal(request.headers.get("content-type"), mimeType);
    assert.deepEqual(new Uint8Array(await request.arrayBuffer()), bytes);
  }
});

test("rejects provider mismatch, incorrect declared size and oversized attachments", () => {
  const bytes = new Uint8Array([37, 80, 68, 70, 45, 49]);
  assert.throws(() => createProviderIngestRequest({
    provider: "rubika", event, bytes, documentApiSecret: "s"
  }), /provider_event_mismatch/);
  assert.throws(() => createProviderIngestRequest({
    provider: "bale", event: { ...event, declaredSize: 9 }, bytes, documentApiSecret: "s"
  }), /size_mismatch/);
  assert.throws(() => createProviderIngestRequest({
    provider: "bale", event, bytes, documentApiSecret: "s", maxBytes: 3
  }), /too_large/);
});

test("requires non-empty attachment bytes and internal API secret", () => {
  assert.throws(() => createProviderIngestRequest({
    provider: "bale", event, bytes: new Uint8Array(), documentApiSecret: "s"
  }), /bytes_required/);
  assert.throws(() => createProviderIngestRequest({
    provider: "bale", event, bytes: new Uint8Array([1]), documentApiSecret: ""
  }), /secret_required/);
});
