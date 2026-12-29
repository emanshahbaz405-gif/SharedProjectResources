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
