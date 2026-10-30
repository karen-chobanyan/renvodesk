import { jsPDF } from "jspdf";
import { expect, it } from "vitest";
import { inspectReceipt } from "./receipt-preflight";

it("accepts a real bounded PDF through the isolated parser", async () => {
  const pdf = new jsPDF();
  pdf.text("Synthetic receipt", 10, 10);
  expect(
    await inspectReceipt(
      new Uint8Array(pdf.output("arraybuffer")),
      "application/pdf",
      AbortSignal.timeout(10000),
    ),
  ).toBe(1);
});
it("rejects PDFs over five pages and corrupt files", async () => {
  const pdf = new jsPDF();
  for (let i = 0; i < 5; i++) pdf.addPage();
  await expect(
    inspectReceipt(
      new Uint8Array(pdf.output("arraybuffer")),
      "application/pdf",
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow("too_many_pages");
  await expect(
    inspectReceipt(
      Buffer.from("invalid"),
      "application/pdf",
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow("invalid_pdf");
});
it("bounds image dimensions before decoding", async () => {
  const b = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(b);
  b.writeUInt32BE(100000, 16);
  b.writeUInt32BE(100000, 20);
  await expect(
    inspectReceipt(b, "image/png", AbortSignal.timeout(1000)),
  ).rejects.toThrow("invalid_image");
});
