import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const workerPath = new URL("../cloudflare-export/tesltec-telegram-bridge/worker.js", import.meta.url);

test("provider bridge worker parses and exposes both provider webhook routes", async () => {
  const source = await readFile(workerPath, "utf8");
  const checked = spawnSync(process.execPath, ["--check", workerPath.pathname], { encoding: "utf8" });
  assert.equal(checked.status, 0, checked.stderr || checked.stdout || "Worker syntax check failed");
  assert.match(source, /\/bale\/webhook\//);
  assert.match(source, /\/rubika\/webhook\//);
  assert.match(source, /updateBotEndpoints/);
  assert.match(source, /provider_webhook_request/);
  assert.match(source, /provider_webhook_processed/);
  assert.match(source, /provider-webhook-attempt:/);
  assert.match(source, /method_not_allowed/);
  assert.match(source, /request\.method==="HEAD"\)return new Response\(null,\{status:200/);
  assert.match(source, /registrationStale/);
  assert.match(source, /60\*60\*1000/);
  assert.match(source, /raw\?\.inline_message\|\|u\?\.inline_message/);
  assert.match(source, /inner\?\.new_message\|\|body\?\.inline_message/);
  assert.match(source, /setWebhook/);
  assert.match(source, /provider-allowed-chat:/);
  assert.match(source, /providerReprocess/);
  assert.match(source, /ensureProviderWebhooks/);
  assert.match(source, /telegram_webhook_reconcile_failed/);
  assert.match(source, /url:markerUrl/);
  assert.match(source, /saved\.url!==markerUrl/);
  assert.match(source, /Telegram and provider webhook reconciliation completed/);
  assert.match(source, /بررسی اتصال و ثبت پیام‌رسان‌ها/);
  assert.match(source, /archive-provider-updates/);
  assert.match(source, /archive-provider-file/);
  assert.match(source, /archive-provider-ack/);
  assert.match(source, /archive_pending/);
  assert.ok(source.includes("20*1024*1024"));
});

test("provider ingress workers expose authenticated archive downloads", async () => {
  for (const worker of ["tesltec-bale-ingress", "tesltec-rubika-ingress"]) {
    const path = new URL(`../cloudflare-export/${worker}/worker.js`, import.meta.url);
    const source = await readFile(path, "utf8");
    const checked = spawnSync(process.execPath, ["--check", path.pathname], { encoding: "utf8" });
    assert.equal(checked.status, 0, checked.stderr || checked.stdout || `${worker} syntax check failed`);
    assert.match(source, /url\.pathname===\"\/archive-file\"/);
    assert.match(source, /authorization.*env\.ADMIN_SECRET/);
    assert.match(source, /await download\(p,env/);
  }
});
