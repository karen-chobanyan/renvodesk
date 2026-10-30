// Pure data contract shared with the browser. No credentials, Node imports or IO.
export const receiptMimes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;
export const receiptCategories = [
  "materials",
  "labor",
  "subcontractors",
  "other",
] as const;
export type ReceiptExtraction = {
  documentKind:
    | "receipt"
    | "supplier_invoice"
    | "credit_note"
    | "other"
    | "unknown";
  documentCount: "one" | "multiple" | "unknown";
  currency: string | null;
  supplier: string | null;
  reference: string | null;
  date: string | null;
  net: string | null;
  gross: string | null;
  tax: string | null;
  description: string | null;
  category: (typeof receiptCategories)[number] | null;
  evidence: { field: string; text: string; page: number | null }[];
  warnings: string[];
};
export function receiptCents(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,7}(\.\d{1,2})?$/.test(value))
    return null;
  const [whole, fraction = ""] = value.split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return cents <= 999999999n ? Number(cents) : null;
}
export function receiptDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    value >= "1900-01-01" &&
    value <= "2100-12-31"
  );
}
export function receiptAmount(result: ReceiptExtraction) {
  const net = receiptCents(result.net),
    gross = receiptCents(result.gross),
    tax = receiptCents(result.tax);
  const mismatch =
    net !== null && gross !== null && tax !== null && net + tax !== gross;
  const derived = net === null && gross !== null && tax !== null && gross > tax;
  return {
    cents: mismatch
      ? null
      : (net ?? (derived ? (gross ?? 0) - (tax ?? 0) : null)),
    derived,
    mismatch,
  };
}
export function receiptBlocked(result: ReceiptExtraction) {
  return (
    !["receipt", "supplier_invoice"].includes(result.documentKind) ||
    result.documentCount !== "one" ||
    (result.currency !== null && result.currency !== "EUR") ||
    (result.net !== null && receiptCents(result.net) === 0)
  );
}
export function parseReceipt(value: unknown, pages = 5): ReceiptExtraction {
  if (!value || typeof value !== "object") throw new Error("proposal_invalid");
  const r = value as ReceiptExtraction;
  if (
    ![
      "receipt",
      "supplier_invoice",
      "credit_note",
      "other",
      "unknown",
    ].includes(r.documentKind) ||
    !["one", "multiple", "unknown"].includes(r.documentCount)
  )
    throw new Error("proposal_invalid");
  for (const [key, max] of [
    ["currency", 3],
    ["supplier", 200],
    ["reference", 100],
    ["date", 10],
    ["net", 20],
    ["gross", 20],
    ["tax", 20],
    ["description", 200],
  ] as const) {
    if (r[key] !== null && (typeof r[key] !== "string" || r[key].length > max))
      throw new Error("proposal_invalid");
  }
  if (r.category !== null && !receiptCategories.includes(r.category))
    throw new Error("proposal_invalid");
  if (
    !Array.isArray(r.evidence) ||
    r.evidence.length > 12 ||
    r.evidence.some(
      (e) =>
        !e ||
        typeof e.field !== "string" ||
        e.field.length > 30 ||
        typeof e.text !== "string" ||
        e.text.length > 300 ||
        (e.page !== null &&
          (!Number.isInteger(e.page) || e.page < 1 || e.page > pages)),
    )
  )
    throw new Error("proposal_invalid");
  if (
    !Array.isArray(r.warnings) ||
    r.warnings.length > 10 ||
    r.warnings.some((w) => typeof w !== "string" || w.length > 300)
  )
    throw new Error("proposal_invalid");
  // A signed credit amount must not become a positive gross-minus-tax proposal.
  if (
    [r.net, r.gross, r.tax].some(
      (v) => typeof v === "string" && /^\s*-/.test(v),
    )
  )
    throw new Error("proposal_invalid");
  // Invalid optional fields become blanks, never guessed defaults.
  return {
    ...r,
    date: receiptDate(r.date) ? r.date : null,
    net: receiptCents(r.net) === null ? null : r.net,
    gross: receiptCents(r.gross) === null ? null : r.gross,
    tax: receiptCents(r.tax) === null ? null : r.tax,
  };
}
export const receiptSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "documentKind",
    "documentCount",
    "currency",
    "supplier",
    "reference",
    "date",
    "net",
    "gross",
    "tax",
    "description",
    "category",
    "evidence",
    "warnings",
  ],
  properties: {
    documentKind: {
      type: "string",
      enum: ["receipt", "supplier_invoice", "credit_note", "other", "unknown"],
    },
    documentCount: { type: "string", enum: ["one", "multiple", "unknown"] },
    ...Object.fromEntries(
      [
        "currency",
        "supplier",
        "reference",
        "date",
        "net",
        "gross",
        "tax",
        "description",
      ].map((key) => [key, { type: ["string", "null"] }]),
    ),
    category: { type: ["string", "null"], enum: [...receiptCategories, null] },
    evidence: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["field", "text", "page"],
        properties: {
          field: { type: "string" },
          text: { type: "string" },
          page: { type: ["integer", "null"] },
        },
      },
    },
    warnings: { type: "array", maxItems: 10, items: { type: "string" } },
  },
};
