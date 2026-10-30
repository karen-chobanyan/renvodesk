import { expect, type Page, test } from "@playwright/test";

/** Declines optional telemetry so the consent panel never covers controls. */
async function open(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole("button", { name: "Tout refuser", exact: true }).click();
}

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

const screens = [
  ["/projects/maison-ixelles", "Maison des Tilleuls"],
  ["/projects/maison-ixelles?tab=tasks", "Tâches du projet"],
  ["/projects/maison-ixelles?tab=budget", "Répartition des coûts"],
  ["/projects/maison-ixelles?tab=estimates", "Devis du projet"],
  ["/projects/maison-ixelles?tab=documents", "Fichiers du projet"],
  ["/projects/maison-ixelles?tab=activity", "Journal du projet"],
  ["/estimates", "Devis"],
  ["/estimates/ixelles-cuisine", "Cuisine — option îlot central"],
  ["/schedule", "Planning"],
  ["/clients", "Clients et biens"],
  ["/team", "Équipe"],
  ["/settings", "Paramètres"],
  ["/account", "Paramètres du compte"],
] as const;

for (const [path, heading] of screens) {
  test(`demo screen ${path} renders fictional data`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: heading, exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.locator(".demo-chip, .demo-label").first(),
    ).toBeAttached();
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
}

test("demo sidebar reaches every workspace screen", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Desktop sidebar");
  await open(page, "/projects");
  const nav = page.getByRole("navigation", { name: "ESPACE DE TRAVAIL" });
  for (const [name, url] of [
    ["Clients", /\/clients$/],
    ["Planning", /\/schedule$/],
    ["Devis", /\/estimates$/],
    ["Équipe", /\/team$/],
    ["Paramètres", /\/settings$/],
  ] as const) {
    await nav.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(url);
  }
  await page.getByRole("link", { name: /Alex Morgan/ }).click();
  await expect(page).toHaveURL(/\/account$/);
});

test("a demo task created on a project appears in the schedule", async ({
  page,
}) => {
  await open(page, "/projects/loft-gent?tab=tasks");
  await page.getByRole("button", { name: "Nouvelle tâche" }).click();
  await page
    .getByRole("textbox", { name: "Nom de la tâche" })
    .fill("Vérifier la charpente");
  await page.getByRole("button", { name: "Enregistrer la tâche" }).click();
  await expect(page.getByText("Vérifier la charpente")).toBeVisible();
  await page.getByRole("link", { name: "Ouvrir le planning" }).click();
  await page.getByRole("button", { name: "Sans date", exact: true }).click();
  await expect(page.getByText("Vérifier la charpente")).toBeVisible();
  await page.getByRole("link", { name: "Loft aan de Leie" }).first().click();
  await page.getByRole("link", { name: "Journal", exact: true }).click();
  await expect(page.getByText("Tâche créée").first()).toBeVisible();
});

test("schedule navigation, empty views and task links work in both languages", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-10-18T12:00:00Z"));
  await open(page, "/schedule");
  const schedule = page.locator(".schedule-workspace");
  await expect(
    schedule.getByRole("heading", { name: "Planning", exact: true }),
  ).toBeVisible();
  await expect(
    schedule.getByRole("link", { name: "Retour aux projets" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Cette semaine", exact: true }),
  ).toBeDisabled();
  await expect(page.locator(".week-day")).toHaveCount(7);
  await expect(page.locator("time[aria-current=date]")).toContainText(
    "Aujourd’hui",
  );
  expect(
    await schedule.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  // Native buttons remain keyboard-operable even though the arrows have no visible text.
  const next = page.getByRole("button", {
    name: "Semaine suivante",
    exact: true,
  });
  await next.focus();
  await next.press("Enter");
  await next.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Aucune tâche cette semaine" }),
  ).toBeVisible();
  await expect(page.locator(".week-day")).toHaveCount(7);
  await expect(page.locator(".week-grid .task-row")).toHaveCount(0);
  await expect(page.locator(".calendar-day-empty")).toHaveCount(0);
  await page.getByLabel("Mes tâches uniquement").check();
  await expect(
    page.getByRole("heading", {
      name: "Aucune tâche ne vous est attribuée dans cette vue.",
    }),
  ).toBeVisible();
  await expect(page.locator(".week-day")).toHaveCount(7);
  await page
    .getByRole("button", { name: "Afficher toutes les tâches" })
    .click();
  await expect(page.getByLabel("Mes tâches uniquement")).not.toBeChecked();
  await expect(page.getByLabel("Mes tâches uniquement")).toBeFocused();
  await page
    .getByRole("button", { name: "Cette semaine", exact: true })
    .click();
  await expect(page.locator(".week-day")).toHaveCount(7);
  await page.getByRole("button", { name: "Sans date", exact: true }).click();
  await expect(
    page.locator(".task-row").first().locator(".task-dates"),
  ).toHaveText("Sans date");
  await page
    .getByRole("combobox", { name: "Langue", exact: true })
    .selectOption("en");
  await expect(
    page.locator(".task-row").first().locator(".task-dates"),
  ).toHaveText("No dates");
  const task = page.locator(".task-title-link").first();
  await task.focus();
  await task.press("Enter");
  await expect(page).toHaveURL(/\/projects\/[^?]+\?tab=tasks$/);
  await expect(
    page.getByRole("region", { name: "Project tasks", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }).first(),
  ).toBeVisible();
});

test("demo costs update totals and voided costs are excluded", async ({
  page,
}) => {
  await open(page, "/projects/maison-ixelles?tab=budget");
  await expect(page.getByText("38 200,00 €").first()).toBeVisible();
  await page.getByRole("button", { name: "Ajouter un coût" }).click();
  await page
    .getByRole("textbox", { name: "Description du coût" })
    .fill("Silicone sanitaire");
  await page.getByRole("textbox", { name: "Montant HT (€)" }).fill("100");
  await page.getByRole("button", { name: "Enregistrer le coût" }).click();
  await expect(page.getByText("38 300,00 €").first()).toBeVisible();
  await expect(page.getByText("Coût annulé")).toBeVisible();
});

test("estimate register filters, responsive rows and guarded creation", async ({
  page,
}) => {
  await open(page, "/estimates");
  const register = page.locator(".estimates-register");
  const search = page.getByRole("textbox", {
    name: "Rechercher un devis, projet ou client",
  });
  const initialRows = await register.locator("tbody tr").count();
  await page.getByRole("button", { name: "Acceptés", exact: true }).click();
  await expect(register.locator("tbody tr").first()).toContainText(
    "Acceptation enregistrée",
  );
  await search.fill("introuvable");
  await expect(
    page.getByText(
      "Appuyez sur Entrée ou Rechercher pour appliquer votre recherche.",
    ),
  ).toBeVisible();
  await search.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Aucun devis ne correspond" }),
  ).toBeVisible();
  await page
    .locator(".estimate-register-empty")
    .getByRole("button", { name: "Réinitialiser" })
    .click();
  await expect(search).toBeFocused();
  await expect(register.locator("tbody tr")).toHaveCount(initialRows);
  expect(
    await register
      .locator(".table-scroll")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  const first = register.locator("tbody tr").first();
  await expect(first.locator(".estimate-status")).toBeVisible();
  await expect(first.locator(".estimate-amount")).toBeVisible();
  await page.locator("#estimate-new").click();
  const dialog = page.getByRole("dialog", { name: "Nouveau devis" });
  await expect(
    dialog.getByRole("combobox", { name: "Projet", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#estimate-new")).toBeFocused();
  await page.locator("#estimate-new").press("Enter");
  await dialog
    .getByRole("combobox", { name: "Projet", exact: true })
    .selectOption("maison-ixelles");
  await dialog
    .getByLabel("Titre du devis")
    .fill(
      "Rénovation de la bibliothèque et du bureau avec rangements sur mesure",
    );
  page.once("dialog", (prompt) => void prompt.dismiss());
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Créer le brouillon" }).click();
  await expect(page).toHaveURL(/\/estimates\/[^/]+$/);
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Titre du devis" }),
  ).toHaveValue(
    "Rénovation de la bibliothèque et du bureau avec rangements sur mesure",
  );
  await page.goBack();
  await expect(register.locator("tbody tr")).toHaveCount(initialRows + 1);
  await page.getByRole("combobox", { name: "Langue" }).selectOption("en");
  await expect(
    page.getByRole("button", { name: "New estimate", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Draft", exact: true }).click();
  expect(
    await register
      .locator(".table-scroll")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
});

test("demo estimate workflow records sending and freezes content", async ({
  page,
}) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await open(page, "/estimates/gent-loft");
  await page
    .getByRole("textbox", { name: "Référence de l’échange" })
    .fill("Envoyé par e-mail le jour même");
  await page.getByRole("button", { name: "Marquer comme envoyé" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Statut consigné" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Titre du devis" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Enregistrer l’acceptation" }),
  ).toBeVisible();
});

test("demo voice note review creates a suggested task", async ({ page }) => {
  await open(page, "/projects/maison-ixelles?tab=documents");
  await page.getByRole("button", { name: "Transcrire avec l’IA" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Transcrire avec l’IA" })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Transcription" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Créer la tâche" }).first().click();
  await expect(dialog.getByRole("status")).toHaveText("Tâche créée");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Tâches", exact: true }).click();
  await expect(
    page.getByText("Demander deux échantillons de quartz clair"),
  ).toBeVisible();
});

test("demo estimate PDF preview is generated from fictional data", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Viewer layout is covered by the live PDF tests");
  await open(page, "/projects/maison-ixelles?tab=documents");
  await page
    .getByRole("row", { name: /Devis-demolition-accepte\.pdf/ })
    .getByRole("button", { name: "Aperçu" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Devis-demolition-accepte.pdf" }),
  ).toBeVisible();
  await expect(page.getByText("Page 1 / 1")).toBeVisible({ timeout: 15000 });
});

test("project register filters reset with keyboard and long names fit on phones", async ({
  page,
}) => {
  await open(page, "/projects");
  const register = page.getByRole("region", {
    name: "Projets de l’entreprise",
  });
  const search = register.getByRole("textbox");
  await search.fill("no matching project");
  await expect(
    register.getByRole("heading", { name: "Aucun projet trouvé" }),
  ).toBeVisible();
  await register
    .getByRole("button", { name: "Réinitialiser", exact: true })
    .press("Enter");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await register.getByRole("button", { name: "Terminés", exact: true }).click();
  await expect(
    register.getByRole("button", { name: "Terminés", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await register.getByRole("button", { name: "Nouveau projet" }).click();
  const projectName =
    "Rénovation complète de la maison et de ses dépendances — deuxième phase";
  await page.getByLabel("Nom du projet", { exact: true }).fill(projectName);
  await page
    .getByLabel("Client", { exact: true })
    .fill("Famille Exemple — résidence principale");
  await page
    .getByLabel("Ville", { exact: true })
    .fill("Ottignies-Louvain-la-Neuve");
  await page
    .getByRole("button", { name: "Créer le projet", exact: true })
    .click();
  await expect(
    register.getByRole("link", { name: projectName, exact: true }),
  ).toBeVisible();
  await expect(
    register.getByRole("button", { name: "Tous les projets", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await search.fill("  Ottignies  ");
  await expect(
    register.getByRole("link", { name: projectName, exact: true }),
  ).toBeVisible();
  await register
    .getByRole("button", { name: "Effacer la recherche", exact: true })
    .click();
  await expect(search).toBeFocused();
  expect(
    await register
      .locator(".table-scroll")
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("combobox", { name: "Langue" }).selectOption("en");
  await expect(
    page.getByRole("heading", { name: "Company projects" }),
  ).toBeVisible();
});

test("client directory search, responsive contacts and guarded editing", async ({
  page,
}) => {
  await open(page, "/clients");
  const name = "Sophie & Marc Laurent";
  const search = page.getByRole("textbox", { name: "Rechercher un client" });
  await search.fill("no matching client");
  await expect(
    page.getByRole("status").filter({ hasText: "Validez avec Rechercher" }),
  ).toBeVisible();
  await search.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Aucun client trouvé." }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Réinitialiser", exact: true })
    .press("Enter");
  await expect(search).toBeFocused();
  await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", {
      name: "laurent.famille@example.com",
      exact: true,
    }),
  ).toBeVisible();
  const edit = page.getByRole("button", {
    name: `Modifier — ${name}`,
    exact: true,
  });
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Modifier le client" });
  const input = dialog.getByLabel("Nom du client", { exact: true });
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  await edit.click();
  const longName =
    "Famille Exemple — rénovation de la résidence et des dépendances";
  await input.fill(longName);
  await dialog
    .getByLabel("E-mail du client")
    .fill("contact.residence.et.dependances@example.test");
  page.once("dialog", (confirmation) => void confirmation.dismiss());
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue(longName);
  await dialog.getByRole("button", { name: "Enregistrer le client" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: longName, exact: true }),
  ).toBeVisible();
  expect(
    await page
      .locator(".table-scroll")
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: longName, exact: true }).click();
  const detail = page.getByRole("dialog", { name: longName });
  await expect(
    detail.getByRole("heading", { name: "Adresse de facturation" }),
  ).toBeVisible();
  await expect(
    detail
      .getByRole("region", { name: "Biens du client" })
      .getByText("Adresse de facturation"),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: longName, exact: true }),
  ).toBeFocused();
  await page.getByRole("combobox", { name: "Langue" }).selectOption("en");
  await expect(
    page.getByRole("heading", { name: "Clients and properties" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add client", exact: true }).click();
  await expect(page.getByLabel("Client name", { exact: true })).toBeFocused();
  await page.getByLabel("Client name", { exact: true }).fill("Unsaved client");
  page.once("dialog", (confirmation) => void confirmation.accept());
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Add client", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Unsaved client", exact: true }),
  ).toHaveCount(0);
});

test("team directory keeps invitation dialogs focused and separates history", async ({
  page,
}) => {
  await open(page, "/team");
  await expect(
    page.getByRole("region", { name: "Membres", exact: true }),
  ).toBeVisible();
  const invite = page.getByRole("button", { name: "Inviter un coéquipier" });
  await invite.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("E-mail du coéquipier")).toBeFocused();
  await dialog
    .getByLabel("E-mail du coéquipier")
    .fill("chantier-long-email@example.test");
  page.once("dialog", (d) => d.dismiss());
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Créer une invitation" }).click();
  await expect(dialog.getByLabel("Lien d’invitation")).toHaveValue(
    /\/invite\/demo-/,
  );
  await expect(dialog.getByLabel("Lien d’invitation")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(invite).toBeFocused();
  const row = page
    .locator(".team-row")
    .filter({ hasText: "chantier-long-email@example.test" });
  await row.getByRole("button", { name: "Lien d’invitation" }).click();
  await expect(dialog.getByLabel("Lien d’invitation")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    row.getByRole("button", { name: "Lien d’invitation" }),
  ).toBeFocused();
  await row.getByRole("button", { name: "Révoquer" }).click();
  await page.locator(".team-history summary").click();
  await expect(row.getByText("Révoquée", { exact: true })).toBeVisible();
  await page
    .getByRole("combobox", { name: "Langue", exact: true })
    .selectOption("en");
  await expect(
    page.getByRole("button", { name: "Invite teammate" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("estimate editor protects unsaved edits, keeps actions visible and fits mobile lines", async ({
  page,
}) => {
  await open(page, "/estimates");
  await page
    .getByRole("link", { name: "Rénovation intérieure", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Rénovation intérieure", exact: true }),
  ).toBeVisible();
  const title = page.getByRole("textbox", {
    name: "Titre du devis",
    exact: true,
  });
  const save = page.getByRole("button", {
    name: "Enregistrer le brouillon",
    exact: true,
  });
  await expect(save).toBeDisabled();
  await title.fill("Rénovation avec isolation et menuiseries sur mesure");
  const description = page.getByRole("textbox", {
    name: "Description 1",
    exact: true,
  });
  await description.fill(
    "Préparation complète des murs et plafonds avec reprises des fissures avant application des finitions",
  );
  page.once("dialog", (d) => d.dismiss());
  await page
    .locator(".estimate-breadcrumbs")
    .getByRole("link", { name: "Devis", exact: true })
    .click();
  await expect(title).toHaveValue(
    "Rénovation avec isolation et menuiseries sur mesure",
  );
  const backPrompt = page.waitForEvent("dialog").then((d) => d.dismiss());
  await page.evaluate(() => history.back());
  await backPrompt;
  await expect(title).toHaveValue(
    "Rénovation avec isolation et menuiseries sur mesure",
  );
  await expect(page).toHaveURL(/\/estimates\/ixelles-interieur$/);
  const reloadPrompt = page.waitForEvent("dialog").then((d) => d.dismiss());
  await page.evaluate(() => location.reload());
  await reloadPrompt;
  await expect(title).toHaveValue(
    "Rénovation avec isolation et menuiseries sur mesure",
  );
  expect(
    await page
      .locator(".estimate-lines-scroll")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page
    .getByRole("heading", { name: "Historique des décisions" })
    .scrollIntoViewIfNeeded();
  const box = await page.locator(".estimate-editor-actions").boundingBox();
  expect(box?.y).toBeGreaterThanOrEqual(0);
  expect(box?.y).toBeLessThan(80);
  await save.click();
  await expect(save).toBeDisabled();
  await page
    .getByRole("combobox", { name: "Langue", exact: true })
    .selectOption("en");
  await expect(
    page.getByRole("region", { name: "Estimate actions" }),
  ).toBeVisible();
  await page
    .locator(".estimate-breadcrumbs")
    .getByRole("link", { name: "Estimates", exact: true })
    .click();
  await expect(page).toHaveURL(/\/estimates$/);
  await page.goBack();
  const englishTitle = page.getByRole("textbox", {
    name: "Estimate title",
    exact: true,
  });
  await expect(englishTitle).toBeVisible();
  await englishTitle.fill("Unsaved correction");
  const forwardPrompt = page.waitForEvent("dialog").then((d) => d.dismiss());
  await page.evaluate(() => history.forward());
  await forwardPrompt;
  await expect(englishTitle).toHaveValue("Unsaved correction");
  const leavePrompt = page.waitForEvent("dialog").then((d) => d.accept());
  await page
    .locator(".estimate-breadcrumbs")
    .getByRole("link", { name: "Estimates", exact: true })
    .click();
  await leavePrompt;
  await expect(page).toHaveURL(/\/estimates$/);
});

test("settings keep separate drafts, translate without reset and link to related pages", async ({
  page,
}) => {
  await open(page, "/settings");
  const contacts = page.getByRole("region", {
    name: "Coordonnées pour les documents",
  });
  await expect(
    contacts.getByRole("button", { name: "Enregistrer les coordonnées" }),
  ).toBeDisabled();
  await page
    .getByLabel("Adresse de l’entreprise")
    .fill("18 rue des Ateliers\n1000 Bruxelles");
  await page.getByLabel("Pays de l’entreprise").selectOption("FR");
  await page
    .getByRole("button", { name: "Enregistrer les préférences" })
    .click();
  await expect(page.getByLabel("Adresse de l’entreprise")).toHaveValue(
    "18 rue des Ateliers\n1000 Bruxelles",
  );
  await page
    .getByRole("combobox", { name: "Langue", exact: true })
    .selectOption("en");
  await expect(page.getByLabel("Company address")).toHaveValue(
    "18 rue des Ateliers\n1000 Bruxelles",
  );
  await expect(
    page.getByRole("button", { name: "Save preferences" }),
  ).toBeDisabled();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page
    .getByRole("navigation", { name: "Related settings" })
    .getByRole("link", { name: /^Team/ })
    .click();
  await expect(page).toHaveURL(/\/settings$/);
  await page.getByRole("button", { name: "Save contact details" }).click();
  await expect(
    page.getByRole("button", { name: "Save contact details" }),
  ).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Subscription" })).toHaveCount(
    0,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("navigation", { name: "Related settings" })
    .getByRole("link", { name: /^Team/ })
    .click();
  await expect(page).toHaveURL(/\/team$/);
  await page.goBack();
  await expect(page.getByLabel("Company address")).toHaveValue(
    "18 rue des Ateliers\n1000 Bruxelles",
  );
  await page
    .getByRole("link", { name: "Choose my language in account settings" })
    .click();
  await expect(page).toHaveURL(/\/account$/);
});

test("account demo matches settings, retains profile changes and disables password operations", async ({
  page,
}) => {
  await open(page, "/account");
  await expect(
    page.getByRole("heading", { name: "Paramètres du compte", exact: true }),
  ).toBeVisible();
  const profile = page.getByRole("region", { name: "Profil", exact: true });
  await expect(
    profile.getByRole("button", { name: "Enregistrer le profil" }),
  ).toBeDisabled();
  await page.getByLabel("Nom complet", { exact: true }).fill("Camille Laurent");
  await page.getByLabel("Langue préférée", { exact: true }).selectOption("en");
  await profile.getByRole("button", { name: "Enregistrer le profil" }).click();
  await expect(
    page.getByRole("heading", { name: "Account settings", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Full name", { exact: true })
    .fill("Pending correction");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "My workspace", exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  await page
    .getByRole("region", { name: "Profile", exact: true })
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(page.getByLabel("Full name", { exact: true })).toHaveValue(
    "Camille Laurent",
  );
  await page
    .getByRole("button", { name: "Change password", exact: true })
    .click();
  await expect(
    page.getByLabel("Current password", { exact: true }),
  ).toBeDisabled();
  await expect(
    page
      .getByRole("region", { name: "Password", exact: true })
      .getByRole("button", { name: "Cancel", exact: true }),
  ).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(
    page.getByRole("button", { name: "Show — Current password", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Change password", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("link", { name: "Forgot your password?", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("region", { name: "Password", exact: true })
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await page.getByRole("link", { name: "My workspace", exact: true }).click();
  await page.goBack();
  await expect(page.getByLabel("Full name", { exact: true })).toHaveValue(
    "Camille Laurent",
  );
  await page
    .getByRole("combobox", { name: "Language", exact: true })
    .selectOption("fr");
  await expect(page.getByLabel("Nom complet", { exact: true })).toHaveValue(
    "Camille Laurent",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("project details demo shares editor, focused links, estimate creation and responsive overview", async ({
  page,
}, testInfo) => {
  await open(page, "/projects/maison-ixelles");
  const nav = page.locator(".project-tabs");
  await expect(
    page.locator(".project-overview-grid .project-preview").first(),
  ).toContainText("Prochaines tâches");
  await page.screenshot({
    path: `/private/tmp/project-details-${testInfo.project.name}-fr.png`,
    fullPage: true,
  });
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect
    .poll(
      async () => (await page.locator(".project-navigation").boundingBox())?.y,
    )
    .toBe(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `/private/tmp/project-details-${testInfo.project.name}-viewport.png`,
    fullPage: false,
  });
  const taskLink = page.locator('.project-preview a[href*="task="]').first();
  await taskLink.click();
  await expect(page.locator('.task-row[data-selected="true"]')).toBeFocused();
  await nav.getByRole("link", { name: "Vue d’ensemble", exact: true }).click();
  await page.locator('.project-preview a[href*="file="]').first().click();
  await expect(page.locator('tr[data-selected="true"]')).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Choisir un fichier", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Ajouter un fichier", exact: true }),
  ).toHaveCount(0);
  await page.locator('tr[data-selected="true"] summary').click();
  await expect(
    page
      .locator('tr[data-selected="true"]')
      .getByRole("button", { name: "Télécharger", exact: true }),
  ).toBeVisible();
  await nav.getByRole("link", { name: "Vue d’ensemble", exact: true }).click();
  await page
    .getByRole("button", { name: "Modifier les détails", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("button", { name: "Enregistrer les modifications" }),
  ).toBeDisabled();
  await dialog
    .getByLabel("Nom du projet", { exact: true })
    .fill("Projet modifié");
  page.once("dialog", (d) => d.dismiss());
  await dialog.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(dialog.getByLabel("Nom du projet", { exact: true })).toHaveValue(
    "Projet modifié",
  );
  await dialog
    .getByRole("button", { name: "Enregistrer les modifications" })
    .click();
  await expect(dialog.getByRole("status")).toHaveText(
    "Modifications enregistrées.",
  );
  await dialog.getByRole("button", { name: "Annuler", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Langue", exact: true })
    .selectOption("en");
  await expect(
    page.getByRole("heading", { name: "Projet modifié", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: `/private/tmp/project-details-${testInfo.project.name}-en.png`,
    fullPage: true,
  });
  await nav.getByRole("link", { name: "Estimates", exact: true }).click();
  await expect(page.locator(".estimate-register-table")).toBeVisible();
  await page
    .getByRole("button", { name: "New estimate", exact: true })
    .first()
    .click();
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await dialog
    .getByLabel("Estimate title", { exact: true })
    .fill("Roof repairs");
  await dialog
    .getByRole("button", { name: "Create draft", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Roof repairs", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("task modals protect drafts and restore keyboard focus in both languages", async ({
  page,
}, testInfo) => {
  await open(page, "/projects/maison-ixelles?tab=tasks");
  const edit = page
    .locator(".task-row")
    .first()
    .getByRole("button", { name: "Modifier", exact: true });
  await edit.click();
  const dialog = page.getByRole("dialog", {
    name: "Modifier la tâche",
    exact: true,
  });
  const title = dialog.getByLabel("Nom de la tâche", { exact: true });
  const original = await title.inputValue();
  await expect(title).toBeFocused();
  await expect(
    dialog.getByRole("button", { name: "Enregistrer la tâche" }),
  ).toBeDisabled();
  await page.keyboard.press("Shift+Tab");
  await expect(
    dialog.getByRole("button", { name: "Fermer", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  await edit.click();
  await title.fill("Inspection de la charpente");
  page.once("dialog", (prompt) => prompt.dismiss());
  await dialog.getByRole("button", { name: "Fermer", exact: true }).click();
  await expect(title).toHaveValue("Inspection de la charpente");
  await page.screenshot({
    path: `/private/tmp/task-modal-${testInfo.project.name}-fr.png`,
    animations: "disabled",
  });
  await title.fill(original);
  await expect(
    dialog.getByRole("button", { name: "Enregistrer la tâche" }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Annuler", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Langue", exact: true })
    .selectOption("en");
  await page
    .locator(".task-row")
    .first()
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  const english = page.getByRole("dialog", { name: "Edit task", exact: true });
  await english
    .getByLabel("Notes", { exact: true })
    .fill("Check beam connections.");
  await page.screenshot({
    path: `/private/tmp/task-modal-${testInfo.project.name}-en.png`,
    animations: "disabled",
  });
  expect(
    await english.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await english.getByRole("button", { name: "Save task", exact: true }).click();
  await expect(english).toHaveCount(0);
  await expect(page.locator(".task-row").first()).toContainText(
    "Check beam connections.",
  );
});

test("budget layout and modals share localized responsive presentation", async ({
  page,
}) => {
  await open(page, "/projects/maison-ixelles?tab=budget");
  const panel = page.locator("#project-costs");
  await expect(panel.locator(".cost-row")).toHaveCount(10);
  await expect(
    panel.getByRole("button", { name: "Ajouter un coût" }),
  ).toHaveCount(1);
  await page.screenshot({
    animations: "disabled",
    path: `/private/tmp/renvo-budget-fr-${test.info().project.name}.png`,
    fullPage: true,
  });
  const add = panel.getByRole("button", { name: "Ajouter un coût" });
  await add.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Description du coût")).toBeFocused();
  await dialog
    .getByLabel("Description du coût")
    .fill("Un coût avec une longue description pour vérifier la mise en page");
  await dialog.getByLabel("Montant HT (€)").fill("12345,67");
  page.once("dialog", (d) => d.dismiss());
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await page.screenshot({
    animations: "disabled",
    path: `/private/tmp/renvo-budget-modal-fr-${test.info().project.name}.png`,
  });
  await dialog.getByRole("button", { name: "Enregistrer le coût" }).click();
  await expect(add).toBeFocused();
  await page.locator(".language-picker select").selectOption("en");
  await expect(
    panel.getByRole("heading", { name: "Budget and costs", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    animations: "disabled",
    path: `/private/tmp/renvo-budget-en-${test.info().project.name}.png`,
    fullPage: true,
  });
});

test("activity demo retains filters and opens matching records with shared responsive rows", async ({
  page,
}, testInfo) => {
  await open(page, "/projects/maison-ixelles?tab=activity");
  const journal = page.getByRole("region", {
    name: "Journal du projet",
    exact: true,
  });
  await page.getByLabel("Type d’activité").selectOption("tasks");
  await expect(journal).toContainText("Événements chargés: 3");
  await journal
    .getByRole("link", {
      name: "Ouvrir: Pose des cloisons de l’étage",
      exact: true,
    })
    .click();
  await expect(page.locator('.task-row[data-selected="true"]')).toBeFocused();
  await page
    .locator(".project-tabs")
    .getByRole("link", { name: "Journal", exact: true })
    .click();
  await expect(page.getByLabel("Type d’activité")).toHaveValue("tasks");
  await journal
    .getByRole("button", { name: "Afficher toute l’activité" })
    .click();
  await page.screenshot({
    path: `/private/tmp/activity-demo-fr-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.getByLabel("Type d’activité").selectOption("documents");
  await journal
    .getByRole("button", {
      name: "Ouvrir le croquis: Cuisine — implantation de l’îlot",
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await journal
    .getByRole("link", {
      name: "Ouvrir: Note-vocale-visite-cuisine.m4a",
      exact: true,
    })
    .click();
  await expect(page.locator('tr[data-selected="true"]')).toBeFocused();
  await page
    .locator(".project-tabs")
    .getByRole("link", { name: "Journal", exact: true })
    .click();
  await expect(page.getByLabel("Type d’activité")).toHaveValue("documents");
  await page
    .getByRole("combobox", { name: "Langue", exact: true })
    .selectOption("en");
  await page
    .getByRole("button", { name: "Show all activity", exact: true })
    .click();
  await page.screenshot({
    path: `/private/tmp/activity-demo-en-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await expect(
    page.getByRole("region", { name: "Project journal" }).getByRole("link", {
      name: "Open: Kitchen — island option",
      exact: true,
    }),
  ).toHaveAttribute("href", "/estimates/ixelles-cuisine");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("demo receipt stays linked after editing and voiding, across both entry points", async ({
  page,
}, testInfo) => {
  await open(page, "/projects/maison-ixelles?tab=budget");
  await page
    .getByRole("button", { name: "Depuis un justificatif", exact: true })
    .click();
  let d = page.getByRole("dialog");
  await d
    .getByRole("button", { name: "Analyser le justificatif", exact: true })
    .click();
  await page.screenshot({
    path: `/private/tmp/receipt-demo-fr-${testInfo.project.name}.png`,
    animations: "disabled",
  });
  await d
    .getByLabel("J’ai vérifié le montant hors taxes", { exact: false })
    .check();
  await d
    .getByRole("button", { name: "Enregistrer le coût", exact: true })
    .click();
  await d.getByRole("link", { name: "Voir le coût", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Modifier — Peinture et fournitures",
      exact: true,
    })
    .click();
  d = page.getByRole("dialog");
  await d
    .getByLabel("Description du coût", { exact: true })
    .fill("Peinture vérifiée");
  await d
    .getByRole("button", { name: "Enregistrer le coût", exact: true })
    .click();
  const row = page
    .locator(".cost-row")
    .filter({ hasText: "Peinture vérifiée" });
  await row.locator("summary").click();
  await row
    .getByRole("button", { name: "Annuler le coût", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Annuler le coût", exact: true })
    .click();
  await page
    .locator(".project-tabs")
    .getByRole("link", { name: "Documents", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Importer un justificatif", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("Lié à un coût annulé");
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Analyser le justificatif", exact: true }),
  ).toHaveCount(0);
});
