import { Worker } from "node:worker_threads";
export async function inspectReceipt(
  bytes: Uint8Array,
  mime: string,
  signal: AbortSignal,
): Promise<number> {
  const b = Buffer.from(bytes);
  if (!b.length || b.length > 10 * 1024 * 1024)
    throw new Error("file_too_large");
  if (mime === "application/pdf") {
    if (b.subarray(0, 5).toString() !== "%PDF-") throw new Error("invalid_pdf");
    return new Promise((resolve, reject) => {
      const worker = new Worker(
        new URL("../prompts/receipt-preflight.mjs", import.meta.url),
        {
          workerData: b,
          execArgv: [],
          resourceLimits: { maxOldGenerationSizeMb: 128 },
        },
      );
      const finish = (error?: string, pages?: number) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        void worker.terminate();
        error ? reject(new Error(error)) : resolve(pages ?? 0);
      };
      const abort = () => finish("timeout");
      const timer = setTimeout(abort, 10_000);
      signal.addEventListener("abort", abort, { once: true });
      worker.once("error", () => finish("invalid_pdf"));
      worker.once("message", (r: { pages?: number; error?: string }) =>
        finish(
          r.error ?? (!r.pages || r.pages > 5 ? "too_many_pages" : undefined),
          r.pages,
        ),
      );
      if (signal.aborted) abort();
    });
  }
  let width = 0,
    height = 0;
  if (
    mime === "image/png" &&
    b.length >= 24 &&
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    width = b.readUInt32BE(16);
    height = b.readUInt32BE(20);
  }
  if (mime === "image/jpeg" && b[0] === 255 && b[1] === 216) {
    let i = 2;
    while (i + 4 < b.length) {
      if (b[i] !== 255) break;
      const marker = b[i + 1],
        size = b.readUInt16BE(i + 2);
      if (size < 2 || i + 2 + size > b.length) break;
      if ([192, 193, 194].includes(marker) && size >= 7) {
        height = b.readUInt16BE(i + 5);
        width = b.readUInt16BE(i + 7);
        break;
      }
      i += 2 + size;
    }
  }
  if (
    mime === "image/webp" &&
    b.length >= 30 &&
    b.toString("ascii", 0, 4) === "RIFF" &&
    b.toString("ascii", 8, 12) === "WEBP"
  ) {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8X") {
      width = 1 + b.readUIntLE(24, 3);
      height = 1 + b.readUIntLE(27, 3);
    } else if (
      kind === "VP8 " &&
      b[23] === 157 &&
      b[24] === 1 &&
      b[25] === 42
    ) {
      width = b.readUInt16LE(26) & 16383;
      height = b.readUInt16LE(28) & 16383;
    } else if (kind === "VP8L" && b[20] === 47) {
      const n = b.readUInt32LE(21);
      width = (n & 16383) + 1;
      height = ((n >>> 14) & 16383) + 1;
    }
  }
  if (!width || !height || width * height > 40_000_000)
    throw new Error("invalid_image");
  return 1;
}
