import { describe, expect, it } from "vitest";
import { receiptFixture } from "../tests/receipt-fixture";
import {
  parseReceipt,
  type ReceiptExtraction,
  receiptAmount,
  receiptBlocked,
  receiptCents,
  receiptDate,
} from "./receipt-contract";

describe("receipt validation", () => {
  it("uses exact cents and refuses exponent, formatted, negative and overflowing amounts", () => {
    expect(receiptCents("0.29")).toBe(29);
    for (const s of ["1e2", "1,20", "-1", "99999999", "1.234", "NaN"])
      expect(receiptCents(s)).toBeNull();
  });
  it("derives net only from explicit gross/tax, and never assumes a tax rate", () => {
    expect(receiptAmount({ ...receiptFixture, net: null })).toEqual({
      cents: 10000,
      derived: true,
      mismatch: false,
    });
    expect(
      receiptAmount({ ...receiptFixture, net: null, tax: null }).cents,
    ).toBeNull();
    expect(receiptAmount({ ...receiptFixture, net: "99.99" }).mismatch).toBe(
      true,
    );
  });
  it("rejects malformed dates without using today", () => {
    expect(receiptDate("2024-02-29")).toBe(true);
    expect(receiptDate("2025-02-29")).toBe(false);
    expect(
      parseReceipt({ ...receiptFixture, date: "10/11/26" }).date,
    ).toBeNull();
  });
  it("blocks unsupported documents and currencies", () => {
    for (const extra of [
      { currency: "USD" },
      { documentKind: "credit_note" },
      { documentCount: "multiple" },
      { net: "0" },
    ])
      expect(
        receiptBlocked({ ...receiptFixture, ...extra } as ReceiptExtraction),
      ).toBe(true);
  });
  it("rejects unbounded or misleading page evidence", () => {
    expect(() =>
      parseReceipt(
        {
          ...receiptFixture,
          evidence: [{ field: "net", text: "100", page: 2 }],
        },
        1,
      ),
    ).toThrow();
    expect(() =>
      parseReceipt({ ...receiptFixture, description: "x".repeat(201) }),
    ).toThrow();
  });
});

it("never derives a positive proposal from a negative printed amount", () => {
  expect(() => parseReceipt({ ...receiptFixture, net: "-100.00" })).toThrow(
    "proposal_invalid",
  );
});
