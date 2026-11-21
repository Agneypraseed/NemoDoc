import type JSZip from "jszip";

/** Stop inflating an entry as soon as it exceeds the caller's byte budget. */
export function readZipEntry(
  entry: JSZip.JSZipObject,
  limit: number,
  message: string,
): Promise<Uint8Array<ArrayBuffer>> {
  // JSZip exposes this streaming API at runtime but omits it from ZipObject's types.
  const stream = (
    entry as JSZip.JSZipObject & {
      internalStream(type: "uint8array"): JSZip.JSZipStreamHelper<Uint8Array>;
    }
  ).internalStream("uint8array");
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let length = 0;
    let failed = false;
    stream.on("data", (chunk) => {
      if (failed) return;
      length += chunk.byteLength;
      if (length > limit) {
        failed = true;
        stream.pause();
        chunks.length = 0;
        reject(new Error(message));
        return;
      }
      chunks.push(chunk);
    });
    stream.on("error", reject);
    stream.on("end", () => {
      if (failed) return;
      const result = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
      }
      resolve(result);
    });
    stream.resume();
  });
}
