import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("shared document API exposes source-aware Bale/Rubika PDF ingestion", async () => {
  const source = await readFile(new URL("../cloudflare-export/shared-project-resources-api/index.js", import.meta.url), "utf8");
  assert.match(source, /u2\.pathname === "\/internal\/ingest"/);
  assert.match(source, /\["bale", "rubika"\]/);
  assert.match(source, /async function ingest\(request, env, source = "telegram"\)/);
  assert.match(source, /WHERE source=\?/);
  assert.match(source, /source \+ "_pdf_indexed"/);
  assert.match(source, /x-source-file-unique-id/);
});
