import Fastify from "fastify";
import { expect, it, vi } from "vitest";
import { receiptFixture } from "../tests/receipt-fixture";
import { createJobCapacity } from "./job-capacity";
import type { ProjectContextGateway } from "./project-context";
import { registerReceiptRoutes } from "./receipt-routes";
import type { ReceiptStore } from "./receipt-store";

const org = "11111111-1111-4111-8111-111111111111",
  project = "22222222-2222-4222-8222-222222222222",
  file = "33333333-3333-4333-8333-333333333333",
  id = "44444444-4444-4444-8444-444444444444";
const path = `/api/v1/organizations/${org}/projects/${project}/files/${file}/receipt-analysis`;
function fixture(outcome = "created", owner = true) {
  const app = Fastify();
  const gateway: ProjectContextGateway = {
    authenticate: vi.fn(async () => ({ userId: id, accessToken: "token" })),
    readOwnerProject: vi.fn(async () =>
      owner
        ? {
            kind: "found",
            project: {
              id: project,
              organizationId: org,
              name: "Test",
              clientName: "Test",
              city: "Test",
              address: null,
              status: "active",
              revision: 1,
            },
          }
        : { kind: "forbidden" },
    ),
    readOwnerAudio: vi.fn(),
    readAssignableMembers: vi.fn(),
  };
  const store: ReceiptStore = {
    begin: vi.fn(async () => ({
      analysis_id: ["created", "existing", "reused"].includes(outcome)
        ? id
        : null,
      outcome,
    })),
    read: vi.fn(async () => ({ id, status: "queued" })),
    download: vi.fn(async () => ({
      bytes: Buffer.from("synthetic"),
      mime: "image/png",
    })),
    advance: vi.fn(async () => true),
    exactMatch: vi.fn(async () => false),
    complete: vi.fn(async () => true),
    fail: vi.fn(),
    status: vi.fn(async () => ({ enabled: true, remaining: 10 })),
    fileStatus: vi.fn(async () => ({ costId: null, analysisId: null })),
  };
  const analyzer = {
    model: "fixture",
    promptVersion: "0123456789ab",
    extract: vi.fn(async () => ({ result: receiptFixture, usage: {} })),
  };
  registerReceiptRoutes(app, {
    gateway,
    store,
    analyzer,
    capacity: createJobCapacity(1),
    inspect: async () => 1,
  });
  return { app, store, analyzer, gateway };
}
it("denies anonymous and member requests before provider access", async () => {
  const f = fixture("created", false);
  expect(
    (
      await f.app.inject({
        method: "POST",
        url: path,
        payload: { requestId: id },
      })
    ).statusCode,
  ).toBe(401);
  expect(
    (
      await f.app.inject({
        method: "POST",
        url: path,
        headers: { authorization: "Bearer token" },
        payload: { requestId: id },
      })
    ).statusCode,
  ).toBe(403);
  expect(f.store.begin).not.toHaveBeenCalled();
  expect(f.analyzer.extract).not.toHaveBeenCalled();
  await f.app.close();
});
it("runs a scoped job but never writes a cost", async () => {
  const f = fixture();
  const r = await f.app.inject({
    method: "POST",
    url: path,
    headers: { authorization: "Bearer token" },
    payload: { requestId: id },
  });
  expect(r.statusCode).toBe(202);
  await vi.waitFor(() => expect(f.store.complete).toHaveBeenCalled());
  expect(f.store.download).toHaveBeenCalledWith(
    "token",
    org,
    project,
    file,
    expect.any(AbortSignal),
  );
  await f.app.close();
});
it("does not execute reused or existing requests twice", async () => {
  for (const outcome of ["existing", "reused"]) {
    const f = fixture(outcome);
    await f.app.inject({
      method: "POST",
      url: path,
      headers: { authorization: "Bearer token" },
      payload: { requestId: id },
    });
    expect(f.analyzer.extract).not.toHaveBeenCalled();
    await f.app.close();
  }
});
it("refuses disabled and exhausted starts", async () => {
  for (const outcome of ["disabled", "company_daily"]) {
    const f = fixture(outcome);
    const r = await f.app.inject({
      method: "POST",
      url: path,
      headers: { authorization: "Bearer token" },
      payload: { requestId: id },
    });
    expect(r.statusCode).toBe(outcome === "disabled" ? 403 : 429);
    expect(f.store.download).not.toHaveBeenCalled();
    await f.app.close();
  }
});
it("captures provider failure without logging document content", async () => {
  const f = fixture();
  f.analyzer.extract.mockRejectedValue(new Error("secret document contents"));
  await f.app.inject({
    method: "POST",
    url: path,
    headers: { authorization: "Bearer token" },
    payload: { requestId: id },
  });
  await vi.waitFor(() =>
    expect(f.store.fail).toHaveBeenCalledWith(
      "token",
      org,
      id,
      "analysis_failed",
    ),
  );
  await f.app.close();
});

it("offers an existing exact-byte receipt without a paid extraction", async () => {
  const f = fixture();
  vi.mocked(f.store.exactMatch).mockResolvedValue(true);
  await f.app.inject({
    method: "POST",
    url: path,
    headers: { authorization: "Bearer token" },
    payload: { requestId: id },
  });
  await vi.waitFor(() =>
    expect(f.store.fail).toHaveBeenCalledWith(
      "token",
      org,
      id,
      "duplicate_receipt",
    ),
  );
  expect(f.analyzer.extract).not.toHaveBeenCalled();
  await f.app.close();
});
