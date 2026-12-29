import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workers = [
  "../cloudflare-export/tesltec-bale-ingress/worker.js",
  "../cloudflare-export/tesltec-rubika-ingress/worker.js"
];

for (const relativePath of workers) {
  test(relativePath + " persists webhook failure and returns a retryable HTTP status", async () => {
    const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
    assert.match(source, /provider-webhook-last:/);
    assert.match(source, /return json\(\{ok:false,error\},503\)/);
    assert.doesNotMatch(source, /return json\(\{ok:false,error\},200\)/);
  });
}

for (const relativePath of [
  "../cloudflare-export/tesltec-bale-ingress/worker.js",
  "../cloudflare-export/tesltec-rubika-ingress/worker.js"
]) {
  test(relativePath + " registers the exact generated webhook URL", async () => {
    const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
    assert.equal((source.match(/updateBotEndpoints",\{url:webhook,type:"ReceiveUpdate"\}/g) || []).length, 2);
    assert.doesNotMatch(source, /updateBotEndpoints",\{url,type:"ReceiveUpdate"\}/);
    assert.match(source, /const webhook=publicBase/);
    assert.match(source, /encodeURIComponent\(env\.WEBHOOK_SECRET\)/);
  });
}

for (const relativePath of [
  "../cloudflare-export/tesltec-bale-ingress/worker.js",
  "../cloudflare-export/tesltec-rubika-ingress/worker.js"
]) {
  test(relativePath + " follows Bale's documented webhook contract", async () => {
    const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
    assert.equal((source.match(/api\(env,"setWebhook",\{url:webhook\}\)/g) || []).length, 2);
    assert.equal((source.match(/api\(env,"getWebhookInfo",\{\}\)/g) || []).length, 2);
    assert.equal((source.match(/info\?\.url!==webhook/g) || []).length, 2);
    assert.doesNotMatch(source, /allowed_updates|drop_pending_updates/);
  });
}

test("Rubika receiver recognizes the documented receiveUpdate NewMessage envelope", async () => {
  const source = await readFile(new URL("../cloudflare-export/tesltec-rubika-ingress/worker.js", import.meta.url), "utf8");
  assert.match(source, /raw\?\.update\s*\|\|\s*raw/);
  assert.match(source, /u\?\.new_message/);
  assert.match(source, /u\?\.type!=="NewMessage"/);
});

import baleIngress from "../cloudflare-export/tesltec-bale-ingress/worker.js";
import rubikaIngress from "../cloudflare-export/tesltec-rubika-ingress/worker.js";

function memoryKV(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    async get(key) { return values.get(key) ?? null; },
    async put(key, value) { values.set(key, String(value)); }
  };
}

for (const [provider, worker, update] of [
  ["bale", baleIngress, { update_id: 1, message: { message_id: 1, chat: { id: 123, type: "private" }, text: "contract test" } }],
  ["rubika", rubikaIngress, { update: { type: "NewMessage", chat_id: "rubika-chat", new_message: { message_id: "rubika-message", text: "contract test", sender_type: "User" } } }]
]) {
  test(provider + " webhook accepts the documented update envelope with a long configured secret", async () => {
    const secret = "s".repeat(43);
    const chat = provider === "bale" ? "123" : "rubika-chat";
    const kv = memoryKV({ ["provider-allowed-chat:" + provider + ":" + chat]: JSON.stringify({ approved: true }) });
    const env = { PROVIDER: provider, WEBHOOK_SECRET: secret, UPDATES: kv };
    const response = await worker.fetch(new Request("https://worker.example/webhook/" + encodeURIComponent(secret), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(update)
    }), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.result.status, "no_file");
    assert.ok(kv.values.has("provider-webhook-attempt:" + provider));
  });

  test(provider + " webhook rejects a short or mismatched secret on POST", async () => {
    const env = { PROVIDER: provider, WEBHOOK_SECRET: "s".repeat(43), UPDATES: memoryKV() };
    const response = await worker.fetch(new Request("https://worker.example/webhook/short", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(update)
    }), env);
    assert.equal(response.status, 401);
  });
}

for (const [provider, worker] of [["bale", baleIngress], ["rubika", rubikaIngress]]) {
  test(provider + " webhook HEAD probe validates the same secret as POST", async () => {
    const secret = "h".repeat(43);
    const env = { PROVIDER: provider, WEBHOOK_SECRET: secret, UPDATES: memoryKV() };
    const accepted = await worker.fetch(new Request("https://worker.example/webhook/" + encodeURIComponent(secret), { method: "HEAD" }), env);
    const rejected = await worker.fetch(new Request("https://worker.example/webhook/wrong", { method: "HEAD" }), env);
    assert.equal(accepted.status, 200);
    assert.equal(rejected.status, 401);
  });
}
