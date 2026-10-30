import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  parseReceipt,
  type ReceiptExtraction,
  receiptSchema,
} from "./receipt-contract.js";
import { readUsage } from "./site-note-analysis.js";

const instructions = readFileSync(
  new URL("../prompts/receipt-instructions.md", import.meta.url),
  "utf8",
);
export const receiptPromptVersion = createHash("sha256")
  .update(`schema-v1\n${instructions}`)
  .digest("hex")
  .slice(0, 12);
export interface ReceiptAnalyzer {
  model: string;
  promptVersion: string;
  extract(input: {
    bytes: Uint8Array;
    mime: string;
    pages: number;
    signal: AbortSignal;
  }): Promise<{ result: ReceiptExtraction; usage: object }>;
}
export function createReceiptAnalyzer(
  apiKey: string,
  origin: string,
  model = "gpt-6-luna",
  fetcher: typeof fetch = fetch,
): ReceiptAnalyzer {
  return {
    model,
    promptVersion: receiptPromptVersion,
    async extract({ bytes, mime, pages, signal }) {
      const data = `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
      const response = await fetcher(`${origin}/v1/responses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
        body: JSON.stringify({
          model,
          store: false,
          instructions,
          max_output_tokens: 4000,
          input: [
            {
              role: "user",
              content: [
                mime === "application/pdf"
                  ? {
                      type: "input_file",
                      filename: "receipt.pdf",
                      file_data: data,
                    }
                  : { type: "input_image", image_url: data, detail: "high" },
              ],
            },
          ],
          text: {
            format: {
              type: "json_schema",
              name: "receipt",
              strict: true,
              schema: receiptSchema,
            },
          },
        }),
      });
      if (!response.ok) throw new Error("provider_failed");
      const body = (await response.json()) as {
        status?: string;
        output?: {
          type: string;
          content?: { type: string; text?: string }[];
        }[];
      };
      if (body.status !== "completed") throw new Error("proposal_invalid");
      const parts =
        body.output?.flatMap((o) =>
          o.type === "message" ? (o.content ?? []) : [],
        ) ?? [];
      if (parts.some((p) => p.type === "refusal"))
        throw new Error("provider_refused");
      const texts = parts.filter((p) => p.type === "output_text");
      if (texts.length !== 1 || !texts[0].text || texts[0].text.length > 32768)
        throw new Error("proposal_invalid");
      return {
        result: parseReceipt(JSON.parse(texts[0].text), pages),
        usage: readUsage(body),
      };
    },
  };
}
