import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { readZipEntry } from "../src/lib/zip-entry.ts";

test("ZIP reads preserve exact bytes and stop a compressed entry at its budget", async () => {
  const bytes = new Uint8Array(2_000_000).fill(65);
  const zip = new JSZip();
  zip.file("large", bytes);
  const loaded = await JSZip.loadAsync(
    await zip.generateAsync({
      type: "uint8array",
      compression: "DEFLATE",
    }),
  );
  await assert.rejects(
    readZipEntry(loaded.file("large")!, 1000, "Entry too large"),
    /Entry too large/,
  );
  const result = await readZipEntry(
    loaded.file("large")!,
    bytes.length,
    "Entry too large",
  );
  assert.deepEqual(result, bytes);
  await assert.rejects(
    readZipEntry(loaded.file("large")!, 0, "Budget exhausted"),
    /Budget exhausted/,
  );
});
