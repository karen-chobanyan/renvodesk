import { parentPort, workerData } from "node:worker_threads";

// Node 20 is the repository baseline; isolate this standards-compatible shim
// to the parsing worker (PDF.js uses withResolvers even in its legacy build).
if (!Promise.withResolvers)
  Promise.withResolvers = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  };
try {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loading = getDocument({
    data: new Uint8Array(workerData),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: true,
  });
  const doc = await loading.promise;
  const pages = doc.numPages;
  await loading.destroy();
  parentPort.postMessage({ pages });
} catch {
  parentPort.postMessage({ error: "invalid_pdf" });
}
