import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { authenticate, ownerProject, uuid } from "./http.js";
import type { createJobCapacity } from "./job-capacity.js";
import type { ProjectContextGateway } from "./project-context.js";
import type { ReceiptAnalyzer } from "./receipt-analyzer.js";
import { inspectReceipt } from "./receipt-preflight.js";
import type { ReceiptStore } from "./receipt-store.js";
import { SupabaseForbiddenError } from "./supabase-rest.js";
export function registerReceiptRoutes(
  app: FastifyInstance,
  deps: {
    gateway: ProjectContextGateway;
    store: ReceiptStore;
    analyzer?: ReceiptAnalyzer;
    capacity: ReturnType<typeof createJobCapacity>;
    inspect?: typeof inspectReceipt;
  },
) {
  const { gateway, store, analyzer } = deps;
  const base = "/api/v1/organizations/:organizationId/projects/:projectId";
  type Params = {
    organizationId: string;
    projectId: string;
    fileId: string;
    analysisId: string;
  };
  const params = (...ids: string[]) => ({
    type: "object",
    required: ids,
    properties: Object.fromEntries(ids.map((id) => [id, uuid])),
    additionalProperties: false,
  });
  app.get<{ Params: { organizationId: string } }>(
    "/api/v1/organizations/:organizationId/receipt-ai-status",
    { schema: { params: params("organizationId") } },
    async (req, reply) => {
      reply.header("Cache-Control", "no-store");
      const caller = await authenticate(gateway, req, reply);
      if (!caller) return reply;
      let status: { enabled: boolean; remaining: number };
      try {
        status = await store.status(
          caller.accessToken,
          req.params.organizationId,
        );
      } catch (error) {
        if (error instanceof SupabaseForbiddenError)
          return reply.code(403).send({ error: "forbidden" });
        throw error;
      }
      return { ...status, configured: !!analyzer };
    },
  );
  for (const [suffix, kind] of [
    ["/receipt-analyses/:analysisId", "analysis"],
    ["/files/:fileId/receipt-status", "file"],
  ] as const) {
    app.get<{ Params: Params }>(
      base + suffix,
      {
        schema: {
          params: params(
            "organizationId",
            "projectId",
            kind === "file" ? "fileId" : "analysisId",
          ),
        },
      },
      async (req, reply) => {
        reply.header("Cache-Control", "no-store");
        const caller = await authenticate(gateway, req, reply);
        if (!caller) return reply;
        const p = req.params;
        if (
          !(await ownerProject(
            gateway,
            caller,
            p.organizationId,
            p.projectId,
            reply,
          ))
        )
          return reply;
        const result =
          kind === "file"
            ? await store.fileStatus(
                caller.accessToken,
                p.organizationId,
                p.projectId,
                p.fileId,
              )
            : await store.read(
                caller.accessToken,
                p.organizationId,
                p.projectId,
                p.analysisId,
              );
        return result ?? reply.code(404).send({ error: "unavailable" });
      },
    );
  }
  app.post<{ Params: Params; Body: { requestId: string } }>(
    `${base}/files/:fileId/receipt-analysis`,
    {
      schema: {
        params: params("organizationId", "projectId", "fileId"),
        body: {
          type: "object",
          additionalProperties: false,
          required: ["requestId"],
          properties: { requestId: uuid },
        },
      },
    },
    async (req, reply) => {
      reply.header("Cache-Control", "no-store");
      const caller = await authenticate(gateway, req, reply);
      if (!caller) return reply;
      const p = req.params;
      if (
        !(await ownerProject(
          gateway,
          caller,
          p.organizationId,
          p.projectId,
          reply,
        ))
      )
        return reply;
      if (!analyzer) return reply.code(503).send({ error: "not_configured" });
      const begin = await store.begin(
        caller.accessToken,
        p.organizationId,
        p.projectId,
        p.fileId,
        req.body.requestId,
        analyzer.model,
        analyzer.promptVersion,
      );
      if (!begin.analysis_id)
        return reply
          .code(
            begin.outcome === "disabled"
              ? 403
              : ["company_daily", "global_monthly", "user_running"].includes(
                    begin.outcome,
                  )
                ? 429
                : 400,
          )
          .send({ error: begin.outcome });
      const id = begin.analysis_id;
      if (begin.outcome === "created")
        void deps.capacity(async () => {
          const started = Date.now(),
            signal = AbortSignal.timeout(240_000);
          try {
            const current = await store.read(
              caller.accessToken,
              p.organizationId,
              p.projectId,
              id,
            );
            if (current?.status !== "queued") return;
            const source = await store.download(
              caller.accessToken,
              p.organizationId,
              p.projectId,
              p.fileId,
              signal,
            );
            const pages = await (deps.inspect ?? inspectReceipt)(
              source.bytes,
              source.mime,
              signal,
            );
            const hash = createHash("sha256")
              .update(source.bytes)
              .digest("hex");
            if (
              !(await store.advance(
                caller.accessToken,
                p.organizationId,
                id,
                hash,
              ))
            )
              throw new Error("lease_expired");
            if (
              await store.exactMatch(
                caller.accessToken,
                p.organizationId,
                p.fileId,
              )
            )
              throw new Error("duplicate_receipt");
            const result = await analyzer.extract({ ...source, pages, signal });
            if (
              !(await store.complete(
                caller.accessToken,
                p.organizationId,
                id,
                result.result,
                result.usage,
              ))
            )
              throw new Error("result_rejected");
            app.log.info(
              {
                analysisId: id,
                durationMs: Date.now() - started,
                model: analyzer.model,
              },
              "receipt_ready",
            );
          } catch (error) {
            const known = [
              "duplicate_receipt",
              "file_unavailable",
              "unsupported_file",
              "file_too_large",
              "invalid_pdf",
              "invalid_image",
              "too_many_pages",
              "storage_size_mismatch",
              "provider_failed",
              "provider_refused",
              "proposal_invalid",
              "lease_expired",
              "result_rejected",
            ];
            const reason =
              error instanceof Error && known.includes(error.message)
                ? error.message
                : signal.aborted
                  ? "timeout"
                  : "analysis_failed";
            try {
              await store.fail(
                caller.accessToken,
                p.organizationId,
                id,
                reason,
              );
            } catch {
              app.log.warn({ analysisId: id }, "receipt_failure_not_recorded");
            }
            app.log.warn({ analysisId: id, reason }, "receipt_failed");
          }
        });
      return reply
        .code(begin.outcome === "reused" ? 200 : 202)
        .send({ analysisId: id });
    },
  );
}
