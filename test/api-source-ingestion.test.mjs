import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("shared document API exposes source-aware provider attachment ingestion", async () => {
  const source = await readFile(new URL("../cloudflare-export/shared-project-resources-api/index.js", import.meta.url), "utf8");
  assert.match(source, /u2\.pathname === "\/internal\/ingest"/);
  assert.match(source, /\["bale", "rubika"\]/);
  assert.match(source, /async function ingest\(request, env, source = "telegram"\)/);
  assert.match(source, /WHERE source=\?/);
  assert.match(source, /source \+ "_attachment_indexed"/);
  assert.match(source, /x-source-file-unique-id/);
  assert.match(source, /MAX_ATTACHMENT_BYTES/);
  assert.match(source, /unsupported_attachment_for_inline_indexing/);
  assert.match(source, /new TextDecoder\("utf-8", \{ fatal: true \}\)/);
  assert.match(source, /const provider = String\(body\.source_provider \|\| "telegram"\)/);
  assert.match(source, /const source = provider === "telegram" \? "telegram_archive" : provider \+ "_archive"/);
  assert.match(source, /WHERE d\.source=\? AND d\.source_file_unique_id=\?/);
});
