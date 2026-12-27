import test from "node:test";
import assert from "node:assert/strict";
import { createProviderIngestRequest } from "../src/ingestion/provider-forward.js";

const bytes = new Uint8Array([37, 80, 68, 70, 45, 49]);
const event = {
  provider: "bale", providerAccountId: "bot-1", providerChatId: "-100",
  providerMessageId: "42", providerFileId: "file-1", fileName: "catalog.pdf",
  mimeType: "application/pdf", declaredSize: 6, receivedAt: "2026-12-27T00:00:00.000Z"
};

test("builds source-aware Bale request with channel and file identity", async () => {
  const request = createProviderIngestRequest({
    provider: "bale", event, bytes, documentApiSecret: "internal-secret"
  });
  assert.equal(new URL(request.url).pathname, "/internal/ingest");
  assert.equal(request.headers.get("x-source-provider"), "bale");
  assert.equal(request.headers.get("x-source-channel"), "-100");
  assert.equal(request.headers.get("x-source-message-id"), "42");
  assert.equal(request.headers.get("x-source-file-unique-id"), "file-1");
  assert.equal(request.headers.get("content-type"), "application/pdf");
  assert.equal(new TextDecoder().decode(await request.arrayBuffer()), "%PDF-1");
});

test("supports Rubika while rejecting provider mismatch and non-PDF files", () => {
  const rubikaEvent = { ...event, provider: "rubika" };
  assert.equal(createProviderIngestRequest({
    provider: "rubika", event: rubikaEvent, bytes, documentApiSecret: "s"
  }).headers.get("x-source-provider"), "rubika");
  assert.throws(() => createProviderIngestRequest({
    provider: "rubika", event, bytes, documentApiSecret: "s"
  }), /provider_event_mismatch/);
  assert.throws(() => createProviderIngestRequest({
    provider: "bale", event: { ...event, mimeType: "image/png", fileName: "photo.png" },
    bytes, documentApiSecret: "s"
  }), /pdf_only/);
});

test("requires a non-empty attachment and internal API secret", () => {
  assert.throws(() => createProviderIngestRequest({
    provider: "bale", event, bytes: new Uint8Array(), documentApiSecret: "s"
  }), /bytes_required/);
  assert.throws(() => createProviderIngestRequest({
    provider: "bale", event, bytes, documentApiSecret: ""
  }), /secret_required/);
});
