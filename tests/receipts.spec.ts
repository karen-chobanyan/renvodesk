import { expect, type Page, test } from "@playwright/test";
import { base, fixture, org, project } from "./fixtures/project-details";

const fileId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  analysisId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
async function receiptFixture(page: Page, visibility = "owners") {
  await fixture(page);
  const file = {
    id: fileId,
    organization_id: org,
    project_id: project,
    original_name: "Synthetic receipt.png",
    mime_type: "image/png",
    size_bytes: 100,
    state: "ready",
    visibility,
    object_key: "fixture/receipt.png",
    created_at: "2026-10-19T00:00:00Z",
  };
  const costs: Record<string, unknown>[] = [];
  let linked = false,
    failSave = false;
  const requests: string[] = [];
  await page.route("**/rest/v1/receipt_analyses**", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/v1/**/ai-status", (route) =>
    route.fulfill({ json: { enabled: false, remaining: 0 } }),
  );
  await page.route("**/rest/v1/project_files**", (route) =>
    route.fulfill({ json: [file] }),
  );
  await page.route("**/rest/v1/project_cost_receipts**", (route) =>
    route.fulfill({
      json: linked
        ? [
            {
              organization_id: org,
              project_id: project,
              file_id: fileId,
              cost_id: costs[0].id,
              project_costs: { voided: costs[0].voided },
            },
          ]
        : [],
    }),
  );
  await page.route("**/rest/v1/project_costs**", (route) =>
    route.fulfill({ json: costs }),
  );
  await page.route("**/rest/v1/rpc/restrict_receipt", (route) => {
    file.visibility = "owners";
    return route.fulfill({ json: file });
  });
  await page.route("**/rest/v1/rpc/receipt_duplicate_costs", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/rest/v1/rpc/create_cost_from_receipt", (route) => {
    const body = route.request().postDataJSON();
    requests.push(body.p_request);
    if (!linked) {
      costs.push({
        ...body.p_input,
        id: body.p_cost,
        organization_id: org,
        project_id: project,
        voided: false,
        revision: 1,
      });
      linked = true;
    }
    if (failSave) {
      failSave = false;
      return route.abort();
    }
    return route.fulfill({ json: costs[0] });
  });
  await page.route("**/api/v1/**/receipt-ai-status", (route) =>
    route.fulfill({ json: { configured: true, enabled: true, remaining: 10 } }),
  );
  await page.route("**/api/v1/**/receipt-status", (route) =>
    route.fulfill({
      json: { costId: linked ? costs[0].id : null, analysisId: null },
    }),
  );
  await page.route("**/api/v1/**/receipt-analysis", (route) =>
    route.fulfill({ status: 202, json: { analysisId } }),
  );
  await page.route("**/api/v1/**/receipt-analyses/**", (route) =>
    route.fulfill({
      json: {
        id: analysisId,
        status: "ready",
        result: {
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
          evidence: [],
          warnings: [],
        },
      },
    }),
  );
  await page.route("**/storage/v1/object/sign/**", (route) =>
    route.fulfill({
      json: {
        signedURL: "/object/sign/project-files/fixture.png?token=fixture",
      },
    }),
  );
  await page.route(
    "**/storage/v1/object/sign/project-files/fixture.png?*",
    (route) =>
      route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
          "base64",
        ),
      }),
  );
  await page.route("**/rest/v1/rpc/attach_receipt_to_cost", (route) => {
    linked = true;
    return route.fulfill({
      json: costs.find((c) => c.id === route.request().postDataJSON().p_cost),
    });
  });
  return {
    file,
    costs,
    requests,
    loseSave: () => {
      failSave = true;
    },
  };
}
async function review(page: Page) {
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Analyze receipt", exact: true }).click();
  await expect(d.getByLabel("Cost description", { exact: true })).toHaveValue(
    "Paint",
  );
  await d.getByLabel("I checked the amount", { exact: false }).check();
  await d.getByRole("button", { name: "Check for existing costs" }).click();
  await d
    .getByLabel("I checked the possible duplicates", { exact: false })
    .check();
  return d;
}
test("Budget receipt review accepts an unchanged proposal and recovers a lost save response", async ({
  page,
}, testInfo) => {
  const f = await receiptFixture(page);
  await page.goto(`${base}?tab=budget`);
  await page.getByRole("button", { name: "From receipt", exact: true }).click();
  await page.getByRole("button", { name: "Choose project document" }).click();
  await page
    .getByRole("button", { name: "Synthetic receipt.png", exact: true })
    .click();
  const d = await review(page);
  await page.screenshot({
    path: `/private/tmp/receipt-review-en-${testInfo.project.name}.png`,
    animations: "disabled",
  });
  f.loseSave();
  await d.getByRole("button", { name: "Save cost", exact: true }).click();
  await expect(d.getByRole("alert")).toBeVisible();
  await d.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(d).toContainText("Cost recorded.");
  expect(f.costs).toHaveLength(1);
  expect(f.requests).toHaveLength(2);
  expect(f.requests[0]).toBe(f.requests[1]);
  await d.getByRole("button", { name: "View cost", exact: true }).click();
  await expect(page.locator(".cost-row")).toContainText("Paint");
});
test("Documents restricts a shared receipt before analysis", async ({
  page,
}) => {
  const f = await receiptFixture(page, "project");
  await page.goto(`${base}?tab=documents`);

  await page.locator(".file-more-actions summary").first().click();
  await page.getByRole("button", { name: "Read receipt", exact: true }).click();
  const d = page.getByRole("dialog");
  await expect(d).toContainText("Previous downloads cannot be recalled");
  await d
    .getByRole("button", { name: "Restrict to owners and continue" })
    .click();
  await review(page);
  await d.getByRole("button", { name: "Save cost", exact: true }).click();
  await expect(d).toContainText("Cost recorded.");
  expect(f.costs).toHaveLength(1);
});

test("missing net stays blank and dirty close preserves the review", async ({
  page,
}) => {
  const f = await receiptFixture(page);
  await page.route("**/api/v1/**/receipt-analyses/**", (route) =>
    route.fulfill({
      json: {
        id: analysisId,
        status: "ready",
        result: {
          documentKind: "receipt",
          documentCount: "one",
          currency: "EUR",
          supplier: null,
          reference: null,
          date: "2026-10-19",
          net: null,
          gross: "121.00",
          tax: null,
          description: "Paint",
          category: "materials",
          evidence: [],
          warnings: [],
        },
      },
    }),
  );
  await page.goto(`${base}?tab=budget`);
  await page.getByRole("button", { name: "From receipt", exact: true }).click();
  await page.getByRole("button", { name: "Choose project document" }).click();
  await page
    .getByRole("button", { name: "Synthetic receipt.png", exact: true })
    .click();
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Analyze receipt", exact: true }).click();
  await expect(d.getByLabel("Cost description", { exact: true })).toHaveValue(
    "Paint",
  );
  await expect(
    d.getByLabel("Amount excl. tax (€)", { exact: true }),
  ).toHaveValue("");
  await expect(
    d.getByRole("button", { name: "Save cost", exact: true }),
  ).toBeDisabled();
  page.once("dialog", (prompt) => prompt.dismiss());
  await page.keyboard.press("Escape");
  await expect(d).toBeVisible();
  expect(f.costs).toHaveLength(0);
});
test("a voided linked receipt reopens its cost and cannot be posted again", async ({
  page,
}) => {
  const f = await receiptFixture(page);
  await page.goto(`${base}?tab=budget`);
  await page.getByRole("button", { name: "From receipt", exact: true }).click();
  await page.getByRole("button", { name: "Choose project document" }).click();
  await page
    .getByRole("button", { name: "Synthetic receipt.png", exact: true })
    .click();
  let d = await review(page);
  await d.getByRole("button", { name: "Save cost", exact: true }).click();
  await expect(d).toContainText("Cost recorded.");
  f.costs[0].voided = true;
  await d.getByRole("button", { name: "View cost", exact: true }).click();
  await page.getByRole("button", { name: "From receipt", exact: true }).click();
  await page.getByRole("button", { name: "Choose project document" }).click();
  await page
    .getByRole("button", { name: "Synthetic receipt.png", exact: true })
    .click();
  d = page.getByRole("dialog");
  await expect(d).toContainText("Linked to voided cost");
  await expect(
    d.getByRole("button", { name: "Save cost", exact: true }),
  ).toHaveCount(0);
  expect(f.costs).toHaveLength(1);
});

test("manual receipt cost works with AI disabled", async ({ page }) => {
  const f = await receiptFixture(page);
  let providerStarts = 0;
  await page.route("**/api/v1/**/receipt-ai-status", (route) =>
    route.fulfill({
      json: { configured: false, enabled: false, remaining: 0 },
    }),
  );
  await page.route("**/api/v1/**/receipt-analysis", (route) => {
    providerStarts++;
    return route.abort();
  });
  await page.goto(`${base}?tab=budget`);
  await page.getByRole("button", { name: "From receipt", exact: true }).click();
  await page.getByRole("button", { name: "Choose project document" }).click();
  await page
    .getByRole("button", { name: "Synthetic receipt.png", exact: true })
    .click();
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Enter manually", exact: true }).click();
  await d.getByLabel("Cost description", { exact: true }).fill("Manual paint");
  await d.getByLabel("Amount excl. tax (€)", { exact: true }).fill("12.34");
  await d.getByLabel("Cost date", { exact: true }).fill("2026-10-19");
  await d.getByLabel("I checked the amount", { exact: false }).check();
  await d.getByRole("button", { name: "Check for existing costs" }).click();
  await d
    .getByLabel("I checked the possible duplicates", { exact: false })
    .check();
  await d.getByRole("button", { name: "Save cost", exact: true }).click();
  await expect(d).toContainText("Cost recorded.");
  expect(f.costs[0].amount_cents).toBe(1234);
  expect(providerStarts).toBe(0);
});
test("attaching a duplicate keeps the existing cost values", async ({
  page,
}) => {
  const f = await receiptFixture(page);
  const existing = {
    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    project_id: project,
    organization_id: org,
    description: "Previously recorded paint",
    amount_cents: 10000,
    category: "other",
    incurred_on: "2026-10-18",
    notes: "Original notes",
    voided: false,
    revision: 3,
  };
  f.costs.push(existing);
  await page.route("**/rest/v1/rpc/receipt_duplicate_costs", (route) =>
    route.fulfill({ json: [existing] }),
  );
  await page.goto(`${base}?tab=budget`);
  await page.getByRole("button", { name: "From receipt", exact: true }).click();
  await page.getByRole("button", { name: "Choose project document" }).click();
  await page
    .getByRole("button", { name: "Synthetic receipt.png", exact: true })
    .click();
  const d = await review(page);
  await expect(
    d.getByRole("button", { name: "Save cost", exact: true }),
  ).toBeDisabled();
  page.once("dialog", (prompt) => prompt.accept());
  await d
    .getByRole("button", { name: "Attach to this existing cost", exact: true })
    .click();
  await expect(d).toContainText("Cost recorded.");
  expect(f.costs).toEqual([existing]);
  expect(f.requests).toHaveLength(0);
});
