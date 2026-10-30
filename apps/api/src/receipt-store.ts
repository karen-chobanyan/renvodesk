import {
  parseReceipt,
  type ReceiptExtraction,
  receiptMimes,
} from "./receipt-contract.js";
import type { SupabaseRest } from "./supabase-rest.js";
export interface ReceiptJobView {
  id: string;
  status: "queued" | "extracting" | "ready" | "failed" | "purged";
  result?: ReceiptExtraction;
  failureReason?: string;
}
export function createReceiptStore(rest: SupabaseRest) {
  const scoped = (
    org: string,
    project: string,
    extra: Record<string, string>,
  ) =>
    new URLSearchParams({
      organization_id: `eq.${org}`,
      project_id: `eq.${project}`,
      ...extra,
    });
  return {
    async begin(
      token: string,
      org: string,
      project: string,
      file: string,
      request: string,
      model: string,
      prompt: string,
    ) {
      const rows = (await rest.rpc("begin_receipt_analysis", token, {
        p_org: org,
        p_project: project,
        p_file: file,
        p_request: request,
        p_model: model,
        p_prompt_version: prompt,
      })) as { analysis_id: string | null; outcome: string }[];
      if (!rows[0]) throw new Error("data_invalid");
      return rows[0];
    },
    async advance(token: string, org: string, id: string, hash: string) {
      return (
        (await rest.rpc("advance_receipt_analysis", token, {
          p_org: org,
          p_id: id,
          p_hash: hash,
        })) === true
      );
    },
    async exactMatch(token: string, org: string, file: string) {
      // Zero is not a valid cost amount, so this existing scoped query returns
      // only exact hashes, including a cost already linked to this same file.
      const matches = await rest.rpc("receipt_duplicate_costs", token, {
        p_org: org,
        p_amount: 0,
        p_date: "1900-01-01",
        p_file: file,
      });
      if (!Array.isArray(matches)) throw new Error("data_invalid");
      return matches.length > 0;
    },

    async complete(
      token: string,
      org: string,
      id: string,
      result: ReceiptExtraction,
      usage: object,
    ) {
      return (
        (await rest.rpc("complete_receipt_analysis", token, {
          p_org: org,
          p_id: id,
          p_result: result,
          p_usage: usage,
        })) === true
      );
    },
    async fail(token: string, org: string, id: string, reason: string) {
      return rest.rpc("fail_receipt_analysis", token, {
        p_org: org,
        p_id: id,
        p_reason: reason,
      });
    },
    async read(
      token: string,
      org: string,
      project: string,
      id: string,
    ): Promise<ReceiptJobView | null> {
      const rows = await rest.readRows(
        `/rest/v1/receipt_analyses?${scoped(org, project, { id: `eq.${id}`, select: "id,status,result,failure_reason,lease_expires_at,purged_at", limit: "1" })}`,
        token,
      );
      const r = rows[0] as
        | {
            id: string;
            status: ReceiptJobView["status"];
            result: unknown;
            failure_reason: string;
            lease_expires_at: string;
            purged_at: string | null;
          }
        | undefined;
      if (!r) return null;
      if (r.purged_at) return { id: r.id, status: "purged" };
      if (
        ["queued", "extracting"].includes(r.status) &&
        Date.parse(r.lease_expires_at) <= Date.now()
      )
        return { id: r.id, status: "failed", failureReason: "lease_expired" };
      return {
        id: r.id,
        status: r.status,
        ...(r.status === "ready" ? { result: parseReceipt(r.result) } : {}),
        ...(r.status === "failed" ? { failureReason: r.failure_reason } : {}),
      };
    },
    async status(token: string, org: string) {
      const rows = (await rest.rpc("receipt_ai_status", token, {
        p_org: org,
      })) as { enabled: boolean; remaining: number }[];
      if (!rows[0]) throw new Error("data_invalid");
      return rows[0];
    },
    async fileStatus(
      token: string,
      org: string,
      project: string,
      file: string,
    ) {
      const links = await rest.readRows(
        `/rest/v1/project_cost_receipts?${scoped(org, project, { file_id: `eq.${file}`, select: "cost_id", limit: "1" })}`,
        token,
      );
      const analyses = await rest.readRows(
        `/rest/v1/receipt_analyses?${scoped(org, project, { file_id: `eq.${file}`, select: "id", order: "created_at.desc", limit: "1" })}`,
        token,
      );
      return {
        costId: (links[0] as { cost_id: string } | undefined)?.cost_id ?? null,
        analysisId: (analyses[0] as { id: string } | undefined)?.id ?? null,
      };
    },
    async download(
      token: string,
      org: string,
      project: string,
      file: string,
      signal: AbortSignal,
    ) {
      const rows = await rest.readRows(
        `/rest/v1/project_files?${scoped(org, project, { id: `eq.${file}`, state: "eq.ready", visibility: "eq.owners", select: "object_key,mime_type,size_bytes", limit: "1" })}`,
        token,
      );
      const f = rows[0] as
        | { object_key: string; mime_type: string; size_bytes: number }
        | undefined;
      if (!f) throw new Error("file_unavailable");
      if (!receiptMimes.includes(f.mime_type as (typeof receiptMimes)[number]))
        throw new Error("unsupported_file");
      if (
        !Number.isInteger(f.size_bytes) ||
        f.size_bytes < 1 ||
        f.size_bytes > 10 * 1024 * 1024
      )
        throw new Error("file_too_large");
      const response = await rest.request(
        `/storage/v1/object/authenticated/project-files/${f.object_key.split("/").map(encodeURIComponent).join("/")}`,
        token,
      );
      if (!response.ok || !response.body) throw new Error("file_unavailable");
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      const abort = () => {
        void reader.cancel();
      };
      signal.addEventListener("abort", abort, { once: true });
      try {
        while (true) {
          signal.throwIfAborted();
          const r = await reader.read();
          if (r.done) break;
          size += r.value.length;
          if (size > f.size_bytes) {
            await reader.cancel();
            throw new Error("storage_size_mismatch");
          }
          chunks.push(r.value);
        }
      } finally {
        signal.removeEventListener("abort", abort);
      }
      if (size !== f.size_bytes) throw new Error("storage_size_mismatch");
      return { bytes: Buffer.concat(chunks), mime: f.mime_type };
    },
  };
}
export type ReceiptStore = ReturnType<typeof createReceiptStore>;
