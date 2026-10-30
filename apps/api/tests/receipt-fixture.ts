import type { ReceiptExtraction } from "../src/receipt-contract";
export const receiptFixture: ReceiptExtraction = {
  documentKind: "receipt",
  documentCount: "one",
  currency: "EUR",
  supplier: "Synthetic supplier",
  reference: "TEST-1",
  date: "2026-10-19",
  net: "100.00",
  gross: "121.00",
  tax: "21.00",
  description: "Paint",
  category: "materials",
  evidence: [{ field: "net", text: "Net 100.00", page: 1 }],
  warnings: [],
};
