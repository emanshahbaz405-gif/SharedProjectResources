import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const workers = [
  "../cloudflare-export/tesltec-bale-ingress/worker.js",
  "../cloudflare-export/tesltec-rubika-ingress/worker.js"
];

test("provider ingress Workers parse and use validated manual redirects", async () => {
  for (const relativePath of workers) {
    const url = new URL(relativePath, import.meta.url);
    const source = await readFile(url, "utf8");
    const checked = spawnSync(process.execPath, ["--check", url.pathname], { encoding: "utf8" });
    assert.equal(checked.status, 0, checked.stderr || checked.stdout || relativePath + " syntax check failed");
    assert.match(source, /redirect:"manual"/);
    assert.doesNotMatch(source, /redirect:"error"/);
    assert.match(source, /download_redirect_limit_exceeded/);
    assert.match(source, /provider-host-pending:rubika:/);
    assert.match(source, /env\.DOCUMENT_API_SECRET/);
    assert.doesNotMatch(source, /authorization:"Bearer "\+env\.ADMIN_SECRET,"content-type":"application\/pdf"/);
    assert.match(source, /async function retryPending\(p,env\)/);
    assert.match(source, /provider-retry-count:/);
    assert.ok(source.includes('provider-webhook-last:"+p'));
    assert.ok(source.includes('source:"scheduled_retry"'));
    const retryIndex = source.indexOf("await retryPending(p,env);");
    const registerMarker = relativePath.includes("bale") ? 'await api(env,"setWebhook"' : 'await api(env,"updateBotEndpoints"';
    const registerIndex = source.indexOf(registerMarker);
    assert.ok(retryIndex >= 0 && registerIndex >= 0 && retryIndex < registerIndex, relativePath + " must retry before webhook refresh");
  }
});
