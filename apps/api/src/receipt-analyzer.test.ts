import { expect, it, vi } from "vitest";
import { receiptFixture } from "../tests/receipt-fixture";
import { createReceiptAnalyzer } from "./receipt-analyzer";

const input = {
  bytes: new Uint8Array([1, 2]),
  mime: "image/png",
  pages: 1,
  signal: AbortSignal.timeout(10000),
};
const response = (value: unknown) => ({
  status: "completed",
  output: [
    {
      type: "message",
      content: [{ type: "output_text", text: JSON.stringify(value) }],
    },
  ],
});
it("sends only selected inline bytes, disables provider storage and requires structured output", async () => {
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    expect(body.store).toBe(false);
    expect(body.text.format.strict).toBe(true);
    expect(body.input[0].content).toEqual([
      {
        type: "input_image",
        image_url: "data:image/png;base64,AQI=",
        detail: "high",
      },
    ]);
    expect(body.tools).toBeUndefined();
    return Response.json(response(receiptFixture));
  });
  const r = await createReceiptAnalyzer(
    "fixture-key",
    "https://api.openai.com",
    "fixture",
    fetcher,
  ).extract(input);
  expect(r.result).toEqual(receiptFixture);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("rejects refusals, incomplete output, malformed JSON and invalid evidence", async () => {
  const cases = [
    { status: "incomplete", output: [] },
    {
      status: "completed",
      output: [{ type: "message", content: [{ type: "refusal" }] }],
    },
    {
      status: "completed",
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: "not JSON" }],
        },
      ],
    },
    response({
      ...receiptFixture,
      evidence: [{ field: "net", text: "100", page: 6 }],
    }),
  ];
  for (const body of cases) {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(body));
    await expect(
      createReceiptAnalyzer(
        "fixture-key",
        "https://api.openai.com",
        "fixture",
        fetcher,
      ).extract(input),
    ).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});
it("uses a base64 file input for PDF and never creates a provider File", async () => {
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    expect(String(url)).toBe("https://api.openai.com/v1/responses");
    expect(JSON.parse(String(init?.body)).input[0].content[0]).toEqual({
      type: "input_file",
      filename: "receipt.pdf",
      file_data: "data:application/pdf;base64,AQI=",
    });
    return Response.json(response(receiptFixture));
  });
  await createReceiptAnalyzer(
    "fixture-key",
    "https://api.openai.com",
    "fixture",
    fetcher,
  ).extract({ ...input, mime: "application/pdf" });
});
