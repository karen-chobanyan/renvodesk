import type { CostInput } from "@/features/costs/cost-model";
import { requireSupabase } from "@/lib/supabase/client";
import type { Database, Json } from "@/lib/supabase/database.types";
import { receiptMimes } from "../../../apps/api/src/receipt-contract";
import type { ReceiptJobView } from "../../../apps/api/src/receipt-store";
export type ReceiptLink = Pick<
  Database["public"]["Tables"]["project_cost_receipts"]["Row"],
  "organization_id" | "project_id" | "file_id" | "cost_id"
> & {
  source_state?: string;
};
export async function receiptRequest<T>(
  path: string,
  body?: object,
): Promise<T> {
  const { data } = await requireSupabase().auth.getSession();
  if (!data.session) throw new Error("unauthorized");
  const r = await fetch(`/api/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${data.session.access_token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error("failed");
  return r.json();
}
export const receiptBase = (org: string, project: string) =>
  `organizations/${org}/projects/${project}`;
export const readReceiptJob = (org: string, project: string, id: string) =>
  receiptRequest<ReceiptJobView>(
    `${receiptBase(org, project)}/receipt-analyses/${id}`,
  );
export async function receiptFiles(org: string, project: string, offset = 0) {
  const { data, error } = await requireSupabase()
    .from("project_files")
    .select("*")
    .eq("organization_id", org)
    .eq("project_id", project)
    .eq("state", "ready")
    .in("mime_type", [...receiptMimes])
    .order("created_at", { ascending: false })
    .order("id")
    .range(offset, offset + 19);
  if (error) throw error;
  return data;
}
export async function receiptLinks(org: string, project: string) {
  // Fetch only display identifiers, in stable pages. Per-file discovery remains
  // authoritative for acceptance; these rows are never used for financial totals.
  const links: ReceiptLink[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await requireSupabase()
      .from("project_cost_receipts")
      .select(
        "organization_id, project_id, file_id, cost_id, project_files(state)",
      )
      .eq("organization_id", org)
      .eq("project_id", project)
      .order("file_id")
      .range(offset, offset + 999);
    if (error) throw error;
    links.push(
      ...data.map((row) => ({
        ...row,
        source_state: row.project_files?.state,
      })),
    );
    if (data.length < 1000) return links;
  }
}

export async function restrictReceipt(
  org: string,
  project: string,
  file: string,
) {
  const { data, error } = await requireSupabase().rpc("restrict_receipt", {
    p_org: org,
    p_project: project,
    p_file: file,
  });
  if (error) throw error;
  return data;
}
export async function saveReceiptCost(
  org: string,
  project: string,
  file: string,
  request: string,
  cost: string,
  input: CostInput,
  analysis: string | null,
  duplicateState: string,
  duplicateReason = "",
) {
  const { data, error } = await requireSupabase().rpc(
    "create_cost_from_receipt",
    {
      p_org: org,
      p_project: project,
      p_file: file,
      p_request: request,
      p_cost: cost,
      p_input: input as unknown as Json,
      p_analysis: analysis as unknown as string,
      p_ack: {
        reviewed: true,
        duplicates_checked: true,
        duplicate_state: duplicateState,
        duplicate_reason: duplicateReason,
      },
    },
  );
  if (error) throw error;
  return data;
}
export async function duplicateCosts(
  org: string,
  amount: number,
  date: string,
  file: string,
) {
  const { data, error } = await requireSupabase().rpc(
    "receipt_duplicate_costs",
    { p_org: org, p_amount: amount, p_date: date, p_file: file },
  );
  if (error) throw error;
  return data;
}
export async function attachReceipt(
  org: string,
  project: string,
  file: string,
  request: string,
  cost: string,
  revision: number,
) {
  const { data, error } = await requireSupabase().rpc(
    "attach_receipt_to_cost",
    {
      p_org: org,
      p_project: project,
      p_file: file,
      p_request: request,
      p_cost: cost,
      p_revision: revision,
      p_ack: { reviewed: true, duplicates_checked: true, attach: true },
    },
  );
  if (error) throw error;
  return data;
}

export async function receiptStatus(
  org: string,
  project: string,
  file: string,
) {
  const client = requireSupabase();
  const [link, analysis] = await Promise.all([
    client
      .from("project_cost_receipts")
      .select("cost_id, project_costs(voided)")
      .eq("organization_id", org)
      .eq("project_id", project)
      .eq("file_id", file)
      .limit(1),
    client
      .from("receipt_analyses")
      .select("id")
      .eq("organization_id", org)
      .eq("project_id", project)
      .eq("file_id", file)
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  if (link.error) throw link.error;
  // Manual recording remains available if AI status cannot be loaded.
  return {
    costId: link.data[0]?.cost_id ?? null,
    costVoided: link.data[0]?.project_costs?.voided ?? false,
    analysisId: analysis.data?.[0]?.id ?? null,
  };
}
