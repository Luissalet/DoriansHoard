import { expect, test } from "@playwright/test";

const owner = { "X-Hoard-Request": "1", "X-Hoard-Space": "personal" };

test("turns a selection in the original source into a literal claim", async ({ page }) => {
  await page.request.get("/api/session");
  const quote = "A painted lighthouse.";
  const source = await (await page.request.post("/api/sources", { headers: owner, data: {
    title: "Synthetic sketchbook", text: quote + "\nA different invented sketch.",
  } })).json();
  await page.goto("/#/source/" + source.id);
  const useSelection = page.getByRole("button", { name: "Usar selección como cita" });
  await expect(useSelection).toBeDisabled();
  await page.locator(".source-original").evaluate((original, length) => {
    const range = document.createRange();
    range.setStart(original.firstChild!, 0);
    range.setEnd(original.firstChild!, length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  }, quote.length);
  await useSelection.click();
  const input = page.getByRole("textbox", { name: "Cita literal de esta fuente" });
  await expect(input).toHaveValue(quote);
  await expect(input).toBeFocused();
  await page.getByRole("button", { name: "Enviar a revisión" }).click();
  await expect(page.getByText("Propuesta guardada.", { exact: false })).toBeVisible();
  const removed = await page.request.delete("/api/sources/" + source.id, { headers: owner });
  expect(removed.ok()).toBe(true);
});

test("turns a source quote into a reflection card without creating a claim", async ({ page }) => {
  await page.request.get("/api/session");
  const quote = "An invented memory of a sundial.";
  const source = await (await page.request.post("/api/sources", { headers: owner, data: {
    title: "Synthetic journal for direct card", text: quote + "\nAnother imaginary observation.",
    kind: "attributed", author: "Fictional diarist",
  } })).json();
  await page.goto("/#/source/" + source.id);
  const create = page.getByRole("button", { name: "Crear ficha en el reflejo" });
  await expect(create).toBeDisabled();
  await page.getByRole("textbox", { name: "Cita literal de esta fuente" }).fill(quote);
  await create.click();
  const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: source.title }) });
  await expect(card).toBeFocused();
  await expect(card.getByText("Por revisar", { exact: true })).toBeVisible();
  const state = await (await page.request.get("/api/reflection", { headers: owner })).json();
  expect(state.cards.find((entry: { source_id: string }) => entry.source_id === source.id)).toMatchObject({
    attribution: "attributed", author: source.author, text: quote, supporting_claims: [], state: "proposed",
  });
  await card.getByRole("link", { name: "Ver fuente original" }).click();
  await expect(page.locator("#source-title")).toHaveText(source.title);
  await expect(page.getByText("Afirmaciones de esta fuente (0)")).toBeVisible();
  expect((await page.request.delete("/api/sources/" + source.id, { headers: owner })).ok()).toBe(true);
});

test("shares related family items and saved links between a reflection card and its source", async ({ page }) => {
  await page.request.get("/api/session");
  const excerpt = "An invented memory of an observatory.";
  const source = await (await page.request.post("/api/sources", { headers: owner, data: {
    title: "Synthetic journal for related links", text: excerpt + "\n\nhoard://links/link/synthetic-journal",
    kind: "attributed",
  } })).json();
  const card = await (await page.request.post("/api/reflection/cards", { headers: owner, data: {
    title: "Synthetic reflection with family links", text: excerpt, source_id: source.id, attribution: "attributed",
  } })).json();
  await page.route("**/api/family/related?*", (route) => {
    expect(new URL(route.request().url()).searchParams.get("uri")).toBe("hoard://dorian/source/" + source.id);
    return route.fulfill({ json: { items: [{
      uri: "hoard://links/link/synthetic-appendix", app: "links", title: "Synthetic related appendix",
    }] } });
  });
  await page.goto("/#/card/" + card.id);
  const memory = page.locator("#reflection-card-" + card.id);
  await memory.getByText("Relacionado en la familia", { exact: true }).click();
  await expect(memory.getByRole("heading", { name: "Synthetic related appendix" })).toBeVisible();
  await memory.getByRole("textbox", { name: "Dirección del vínculo" }).fill("hoard://people/person/synthetic-contact");
  await memory.getByRole("textbox", { name: "Nombre del vínculo (opcional)" }).fill("Synthetic contact");
  await memory.getByRole("button", { name: "Añadir vínculo" }).click();
  await expect(memory.getByRole("button", { name: "Synthetic contact" })).toBeVisible();
  await memory.getByRole("link", { name: "Ver fuente original" }).click();
  const detail = page.locator("#source-detail");
  await detail.getByText("Relacionado en la familia", { exact: true }).click();
  await expect(detail.getByRole("button", { name: "Synthetic contact" })).toBeVisible();
  await detail.getByRole("button", { name: "Quitar vínculo" }).click();
  await expect(detail.getByRole("button", { name: "Synthetic contact" })).toHaveCount(0);
  expect((await page.request.delete("/api/sources/" + source.id, { headers: owner })).ok()).toBe(true);
});

test("finds comparisons across cards and returns to the filtered result on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const left = { id: "synthetic-pending-card", title: "Lámpara de prueba", kind: "memory", state: "confirmed",
    attribution: "attributed", text: "Una lámpara ficticia." };
  const right = { ...left, id: "synthetic-completed-card", title: "Faro de prueba" };
  const completedId = right.id + ".finished";
  const completed = { status: "done", request_id: "finished-evaluation",
    result: { uri: "hoard://galton/run/fictional", revision: "synthetic-r1" } };
  await page.route("**/api/reflection", (route) => route.fulfill({ json: {
    revision: "synthetic", profile: { name: "Synthetic profile", consent: true }, cards: [left, right], conversations: [],
  } }));
  await page.route("**/api/reflection/comparisons", (route) => route.fulfill({ json: { deliveries: [
    { id: "pending-style", card_id: left.id, card_title: left.title, operation: "compare_style_pair",
      receipt: { status: "pending" } },
    { id: completedId, card_id: right.id, card_title: right.title, operation: "evaluate_procedure_pair",
      receipt: completed, case_counts: { cases: 2, issues: 1 }, case_keys: ["caso mástil", "caso puente"],
      archived_contrasts: [{ previous_request_id: "fictional-earlier", archive_uri: "hoard://kafka/document/fictional",
        ref: { uri: "hoard://dorian/comparison/" + completedId, locator: "against:fictional-earlier" } }] },
  ] } }));
  await page.route("**/comparison-material", (route) => route.fulfill({ json: {
    card: { uri: "hoard://dorian/card/" + right.id }, replies: [],
    examples: [{ source: { uri: "hoard://dorian/source/example", revision: "synthetic-r1" }, excerpt: right.text }],
    deliveries: [{ id: completedId, operation: "evaluate_procedure_pair", receipt: completed,
      evaluation: { cases: [{ key: "caso mástil", left_pass: true, right_pass: false }], left_passes: 1, right_passes: 0, unreported: 0 } }],
  } }));
  await page.goto("/");
  await page.getByRole("navigation", { name: "Secciones del reflejo" })
    .getByRole("button", { name: "Comparaciones", exact: true }).click();
  const overview = page.getByRole("region", { name: "Comparaciones guardadas" });
  await expect(overview.getByRole("heading")).toHaveText([left.title, right.title]);
  const query = overview.getByRole("searchbox", { name: "Buscar por nombre, ficha, tipo o caso" });
  await query.fill("lampara");
  await expect(overview.getByRole("heading")).toHaveText([left.title]);
  const status = overview.getByRole("combobox", { name: "Estado" });
  await status.selectOption("done");
  await expect(overview.getByRole("status")).toHaveText("No hay comparaciones con estos filtros.");
  await query.fill("faro");
  const issues = overview.getByRole("button", { name: "Con incidencias" });
  await issues.click();
  await expect(overview.getByRole("heading")).toHaveText([right.title]);
  await expect(overview.getByText("Casos con incidencias 1 de 2", { exact: true })).toBeVisible();
  await overview.getByRole("link", { name: "Abrir recibo" }).click();
  const receipt = page.locator('[data-request-id="finished-evaluation"]');
  await expect(receipt).toBeFocused();
  await receipt.getByRole("button", { name: "Volver a Comparaciones" }).click();
  await expect(query).toHaveValue("faro");
  await expect(status).toHaveValue("done");
  await expect(issues).toHaveAttribute("aria-pressed", "true");
  await expect(overview.getByRole("listitem")).toBeFocused();
  await query.fill("mastil");
  await expect(overview.getByRole("heading")).toHaveText([right.title]);
  await overview.getByRole("link", { name: "Abrir caso · caso mástil" }).click();
  await expect(receipt.getByRole("listitem").filter({ hasText: "caso mástil" })).toBeFocused();
  await receipt.getByRole("button", { name: "Volver a Comparaciones" }).click();
  await expect(query).toHaveValue("mastil");
  await expect(overview.getByRole("listitem")).toBeFocused();
  await query.fill("");
  await status.selectOption("");
  await issues.click();
  await expect(overview.getByRole("heading")).toHaveText([left.title, right.title]);
  const archived = overview.getByRole("button", { name: "Con contrastes archivados" });
  await archived.click();
  await expect(overview.getByRole("heading")).toHaveText([right.title]);
  await query.fill("mastil");
  await overview.getByRole("link", { name: "Abrir caso · caso mástil" }).click();
  await receipt.getByRole("button", { name: "Volver a Comparaciones" }).click();
  await expect(query).toHaveValue("mastil");
  await expect(archived).toHaveAttribute("aria-pressed", "true");
  await expect(overview.getByRole("listitem")).toBeFocused();
  await overview.getByRole("link", { name: "Abrir ficha" }).click();
  await expect(page.locator("#reflection-card-" + right.id)).toBeFocused();
});

test("checks and retries comparison deliveries from the overview and opens their result", async ({ page }) => {
  const pending = { id: "synthetic-pending-card.style", card_id: "synthetic-pending-card", card_title: "Ficha pendiente",
    operation: "compare_style_pair", receipt: { status: "pending", request_id: "style-pending" } };
  const retryable = { id: "synthetic-other-card.failed", card_id: "synthetic-other-card", card_title: "Ficha para reintentar",
    operation: "evaluate_procedure_pair", receipt: { status: "failed", request_id: "evaluation-failed", retryable: true } };
  const result = { uri: "hoard://atlas/file/fictional-judgment", revision: "synthetic-r1", locator: "section:judgment" };
  await page.route("**/api/reflection", (route) => route.fulfill({ json: {
    revision: "synthetic", profile: { name: "Synthetic profile", consent: true }, cards: [], conversations: [],
  } }));
  await page.route("**/api/reflection/comparisons", (route) => route.fulfill({ json: {
    deliveries: [pending, retryable],
  } }));
  await page.route("**/comparisons/style-pending/resume", (route) => route.fulfill({ json: {
    status: "done", request_id: "style-pending", result,
  } }));
  let evaluationChecks = 0;
  await page.route("**/comparisons/evaluation-failed/resume", (route) => route.fulfill({ json: ++evaluationChecks === 1 ? {
    status: "pending", request_id: "evaluation-failed",
  } : {
    status: "done", request_id: "evaluation-failed", result, case_counts: { cases: 3, issues: 2 },
  } }));
  const opened: unknown[] = [];
  await page.route("**/api/family/open", (route) => {
    opened.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, opened: true } });
  });
  await page.goto("/");
  await page.getByRole("navigation", { name: "Secciones del reflejo" })
    .getByRole("button", { name: "Comparaciones", exact: true }).click();
  const overview = page.getByRole("region", { name: "Comparaciones guardadas" });
  const first = overview.getByRole("listitem").filter({ hasText: pending.card_title });
  const second = overview.getByRole("listitem").filter({ hasText: retryable.card_title });
  await first.getByRole("button", { name: "Consultar resultado" }).click();
  await expect(first).toContainText("Completada");
  await expect(second).toContainText("Ha fallado");
  await first.getByRole("button", { name: "Abrir juicio de estilo" }).click();
  await expect.poll(() => opened).toEqual([{ uri: result.uri, locator: result.locator, start: true }]);
  await second.getByRole("button", { name: "Reintentar envío" }).click();
  await expect(second.getByRole("button", { name: "Consultar resultado" })).toBeVisible();
  await second.getByRole("button", { name: "Consultar resultado" }).click();
  await expect(second).toContainText("Casos con incidencias 2 de 3");
  await expect(first).toContainText("Completada");
  await overview.getByRole("button", { name: "Con incidencias" }).click();
  await expect(first).toHaveCount(0);
});

test("opens, copies and reloads the exact family address of a comparison receipt", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = { id: "synthetic-address-card", title: "Ficha para dos recibos", kind: "memory", state: "disputed",
    attribution: "attributed", text: "Un recuerdo ficticio." };
  const first = card.id + ".first";
  const second = card.id + ".second";
  const uri = "hoard://dorian/comparison/" + second;
  const caseKey = "phase a/b #2";
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (text: string) => { document.documentElement.dataset.copiedAddress = text; },
    } });
  });
  await page.route("**/api/reflection", (route) => route.fulfill({ json: {
    revision: "synthetic", profile: { name: "Synthetic profile", consent: true }, cards: [card], conversations: [],
  } }));
  await page.route("**/comparison-material", (route) => route.fulfill({ json: {
    card: { uri: "hoard://dorian/card/" + card.id }, replies: [], examples: [], deliveries: [
      { id: first, operation: "compare_style_pair", receipt: { status: "pending", request_id: "style-first" } },
      { id: second, operation: "evaluate_procedure_pair", receipt: {
        status: "done", request_id: "evaluation-second", result: { uri: "hoard://galton/run/fictional", revision: "synthetic-r1" },
      }, evaluation: {
        cases: [{ key: caseKey, left_pass: false, right_pass: true },
          { key: "caso lámpara", left_pass: true, right_pass: true }],
        left_passes: 1, right_passes: 2, unreported: 0,
      } },
    ],
  } }));
  await page.goto("/#/comparison/" + second);
  const receipt = page.locator('[data-request-id="evaluation-second"]');
  await expect(receipt).toBeFocused();
  await expect(receipt).toHaveAttribute("data-hoard-arrived", "");
  await receipt.getByRole("button", { name: "Copiar dirección", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-copied-address", uri);
  await expect(receipt.getByText("Dirección copiada.", { exact: true })).toBeVisible();
  await page.goto("/#/comparison/" + second + "?case=" + encodeURIComponent(caseKey));
  const addressedCase = receipt.getByRole("listitem").filter({ hasText: caseKey });
  await expect(addressedCase).toBeFocused();
  await addressedCase.getByRole("button", { name: "Copiar dirección del caso", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-copied-address", uri + "#case:phase%20a%2Fb%20%232");
  await page.reload();
  await expect(addressedCase).toBeFocused();
  const search = receipt.getByRole("searchbox", { name: "Buscar casos" });
  await search.fill("lampara");
  const passingCase = receipt.getByRole("listitem").filter({ hasText: "caso lámpara" });
  await expect(passingCase).toBeVisible();
  await expect(addressedCase).toBeVisible();
  await receipt.getByRole("button", { name: "Solo incidencias" }).click();
  await expect(passingCase).toHaveCount(0);
  await expect(receipt.getByText("No hay casos que coincidan con la búsqueda.")).toBeVisible();
  await expect(addressedCase.getByText("Caso abierto por enlace.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  const sections = page.getByRole("navigation", { name: "Secciones del reflejo" });
  await sections.getByRole("button", { name: "Retrato", exact: true }).click();
  await expect(page).toHaveURL((url) => !url.hash);
});

test("puts comparison receipts first and focuses the result after checking it on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = {
    id: "synthetic-comparisons", kind: "memory", title: "Ficha de comparaciones inventadas",
    text: "Una cita inventada.", state: "confirmed", attribution: "attributed",
  };
  const ref = (uri: string) => ({ uri, revision: "synthetic-revision" });
  const style = {
    status: "done", request_id: "style-fixture", result: ref("hoard://atlas/file/style-fixture"),
  };
  let styleReceipt: { status: string; request_id: string; result?: { uri: string; revision: string } } = {
    status: "pending", request_id: style.request_id,
  };
  await page.route("**/api/reflection", (route) => route.fulfill({ json: {
    revision: "synthetic-history", profile: { name: "Synthetic profile", consent: true }, cards: [card], conversations: [],
  } }));
  await page.route("**/comparison-material", (route) => route.fulfill({ json: {
    card: ref("hoard://dorian/card/" + card.id), replies: [],
    examples: [{ source: ref("hoard://dorian/source/synthetic-source"), excerpt: card.text }],
    deliveries: [
      { operation: "compare_style_pair", receipt: styleReceipt },
      { operation: "evaluate_procedure_pair", receipt: {
        status: "done", request_id: "evaluation-fixture", result: ref("hoard://galton/run/fictional-evaluation"),
      } },
    ],
  } }));
  await page.route("**/comparisons/style-fixture/resume", (route) => {
    styleReceipt = style;
    return route.fulfill({ json: style });
  });
  await page.goto("/#/card/" + card.id);
  const panel = page.locator(".card-comparisons");
  await panel.getByText("Comparar respuestas", { exact: true }).click();
  await expect(panel.getByRole("heading").first()).toHaveText("Comparaciones guardadas");
  await expect(panel.getByRole("button", { name: "Abrir evaluación" })).toBeVisible();
  await panel.getByRole("button", { name: "Consultar resultado" }).click();
  const receipt = panel.locator('[data-request-id="style-fixture"]');
  await expect(receipt).toBeFocused();
  await expect(receipt.getByRole("heading", { name: "Comparación de estilo" })).toBeVisible();
  await expect(receipt.getByRole("button", { name: "Abrir juicio de estilo" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("reuses all cases or a filtered selection from a saved evaluation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = {
    id: "synthetic-reusable-card", kind: "memory", title: "Ficha para reutilizar una evaluación",
    text: "Una cita inventada.", state: "confirmed", attribution: "attributed",
  };
  const file = (id: string) => ({ uri: "hoard://atlas/file/" + id, revision: "fictional-r1" });
  const variants = { left: file("procedure-a"), right: file("procedure-b") };
  const configuration = {
    project: { uri: "hoard://atlas/project/example", revision: "example-r1" },
    cases: [
      { key: "small", input: file("input-1"), expected: file("output-1") },
      { key: "large", input: file("input-2"), expected: file("output-2") },
    ],
    success: [
      { key: "ready", field: "/ready", op: "eq", expected: true },
      { key: "label", field: "/label", op: "eq", expected: "true" },
    ],
  };
  await page.route("**/api/reflection", (route) => route.fulfill({ json: {
    revision: "synthetic", profile: { name: "Synthetic profile", consent: true }, cards: [card], conversations: [],
  } }));
  await page.route("**/comparison-material", (route) => route.fulfill({ json: {
    card: { uri: "hoard://dorian/card/" + card.id }, replies: [],
    examples: [{ source: file("sample"), excerpt: card.text }],
    deliveries: [{ operation: "evaluate_procedure_pair", variants, configuration,
      receipt: { status: "done", request_id: "evaluation-fixture", result: { uri: "hoard://galton/run/fictional", revision: "run-r1" } },
      evaluation: {
        cases: configuration.cases.map((item) => ({ ...item, left_pass: true, right_pass: item.key === "large" })),
        left_passes: 2, right_passes: 1, unreported: 0,
      },
    }],
  } }));
  await page.route("**/procedure-progress*", (route) => {
    const matches = ["recent", "older"].map((id) => ({
      id: card.id + "." + id, request_id: id, common_cases: 2,
    }));
    const older = new URL(route.request().url()).searchParams.get("previous_request_id") === "older";
    const baseline = matches[older ? 1 : 0];
    const outcome = { left: true, right: true };
    return route.fulfill({ json: {
      id: card.id + ".current", total_cases: 2, changed_cases: older ? 1 : 0, matches, baseline,
      cases: [{ key: "small", before: older ? { left: false, right: true } : outcome, after: outcome },
        { key: "large", before: outcome, after: outcome }],
    } });
  });
  const submissions: unknown[] = [];
  await page.route("**/procedure-comparison", (route) => {
    submissions.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: "pending", request_id: "evaluation-fixture" } });
  });
  await page.goto("/#/card/" + card.id);
  const panel = page.locator(".card-comparisons");
  await panel.getByText("Comparar respuestas", { exact: true }).click();
  await panel.getByRole("button", { name: "Reutilizar configuración" }).click();
  const form = panel.locator(".comparison-procedure-form");
  const procedureA = form.getByRole("group", { name: "Procedimiento A" }).getByRole("textbox", { name: "Dirección" });
  await expect(procedureA).toBeFocused();
  await expect(procedureA).toHaveValue(variants.left.uri);
  await expect(form.getByRole("group", { name: "Caso 2" }).getByRole("group", { name: "Entrada" })
    .getByRole("textbox", { name: "Dirección" })).toHaveValue(configuration.cases[1].input.uri);
  expect(submissions).toEqual([]);
  await form.getByRole("button", { name: "Enviar evaluación" }).click();
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions).toEqual([{ variants, ...configuration }]);

  const selected = panel.getByRole("checkbox", { name: "Seleccionar caso large" });
  await selected.check();
  await panel.getByRole("searchbox", { name: "Buscar casos" }).fill("small");
  await expect(selected).toHaveCount(0);
  await panel.getByRole("button", { name: "Preparar casos seleccionados" }).click();
  await expect(procedureA).toBeFocused();
  await expect(form.locator(".comparison-case")).toHaveCount(1);
  await expect(form.locator(".comparison-case")).toContainText("large");
  expect(submissions).toHaveLength(1);
  await form.getByRole("button", { name: "Enviar evaluación" }).click();
  await expect.poll(() => submissions.length).toBe(2);
  expect(submissions[1]).toEqual({
    variants, ...configuration, cases: [configuration.cases[1]], draft_id: expect.any(String),
  });

  const contrastHeading = panel.getByText("Comparar con una evaluación anterior", { exact: true });
  const contrast = contrastHeading.locator("..");
  await contrastHeading.click();
  const onlyChanges = contrast.getByRole("button", { name: "Solo cambios" });
  await onlyChanges.click();
  await expect(contrast.getByText("No hay cambios entre las dos evaluaciones en los casos comparados.")).toBeVisible();
  await contrast.getByRole("combobox", { name: "Evaluación anterior" }).selectOption("older");
  await expect(onlyChanges).toHaveAttribute("aria-pressed", "true");
  await expect(contrast.getByRole("listitem")).toHaveCount(1);
  await expect(contrast.getByRole("listitem").first()).toContainText("small");
  await contrast.getByRole("button", { name: "Preparar casos visibles" }).click();
  await expect(procedureA).toBeFocused();
  await expect(form.locator(".comparison-case")).toHaveCount(1);
  await expect(form.locator(".comparison-case")).toContainText("small");
  expect(submissions).toHaveLength(2);
});

test("opens both external variants at their saved locators and shows their revisions on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = {
    id: "synthetic-external-variants", kind: "memory", title: "Comparación de dos procedimientos",
    text: "Ficha de ejemplo.", state: "confirmed", attribution: "attributed",
  };
  const left = { uri: "hoard://atlas/file/fictional-procedure-a", revision: "sha256:" + "a".repeat(64), locator: "section:a" };
  const right = { uri: "hoard://atlas/file/fictional-procedure-b", revision: "fictional-r2", locator: "section:b" };
  await page.route("**/api/reflection", (route) => route.fulfill({ json: {
    revision: "synthetic", profile: { name: "Synthetic profile", consent: true }, cards: [card], conversations: [],
  } }));
  await page.route("**/comparison-material", (route) => route.fulfill({ json: {
    card: { uri: "hoard://dorian/card/" + card.id }, replies: [],
    examples: [{ source: { uri: "hoard://dorian/source/example", revision: "fictional-r1" }, excerpt: card.text }],
    deliveries: [{ operation: "evaluate_procedure_pair", variants: { left, right },
      receipt: { status: "done", request_id: "external-evaluation", result: { uri: "hoard://galton/run/fictional", revision: "run-r1" } },
    }],
  } }));
  let localReads = 0;
  await page.route("**/comparison-input", (route) => {
    localReads += 1;
    return route.fulfill({ status: 404 });
  });
  const opened: unknown[] = [];
  await page.route("**/api/family/open", (route) => {
    opened.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, opened: true } });
  });
  await page.goto("/#/card/" + card.id);
  const panel = page.locator(".card-comparisons");
  await panel.getByText("Comparar respuestas", { exact: true }).click();
  await panel.getByText("Ver variantes enviadas", { exact: true }).click();
  const variants = panel.locator(".comparison-variants");
  await expect(variants.getByRole("heading")).toHaveText(["Variante A", "Variante B"]);
  for (const [index, ref] of [left, right].entries()) {
    const section = variants.locator("section").nth(index);
    await expect(section.getByText(ref.revision, { exact: true })).toBeVisible();
    await expect(section.getByText(ref.locator, { exact: true })).toBeVisible();
    await section.getByRole("button", { name: /Abrir variante/ }).click();
    await expect.poll(() => opened).toHaveLength(index + 1);
  }
  expect(opened).toEqual([left, right].map(({ uri, locator }) => ({ uri, locator, start: true })));
  expect(localReads).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("filters style replies and recovers the exact pair and prompt from an owner judgment", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = { id: "synthetic-style-search", title: "Ficha para buscar respuestas", kind: "memory", state: "confirmed",
    attribution: "attributed", text: "Un recuerdo ficticio." };
  const reply = (id: string, question: string, text: string) => ({
    id, question, text, direct: true, ref: { uri: "hoard://dorian/turn/" + id, revision: "synthetic-r1" },
  });
  await page.route("**/api/reflection", (route) => route.fulfill({ json: {
    revision: "synthetic", profile: { name: "Synthetic profile", consent: true }, cards: [card], conversations: [],
  } }));
  const first = reply("first", "¿Qué ocurrió?", "Una tarde inventada.");
  const second = reply("second", "¿Qué objeto?", "Una lámpara ficticia.");
  const cardRef = { uri: "hoard://dorian/card/" + card.id, revision: "synthetic-r1" };
  const receiptId = "synthetic-owner-receipt";
  await page.route("**/comparison-material", (route) => route.fulfill({ json: {
    card: cardRef,
    deliveries: [{
      id: receiptId, operation: "review_style_pair", variants: { left: second.ref, right: first.ref },
      receipt: { status: "done", request_id: "synthetic-owner-judgment", result: cardRef,
        details: { chosen: "left", reason: "Motivo ficticio.", prompt: "Pregunta guardada." } },
    }],
    examples: [{ source: { uri: "hoard://dorian/source/example", revision: "synthetic-r1" }, excerpt: card.text }],
    replies: [first, second, reply("third", "¿Dónde estaba el puente?", "Otro turno inventado.")],
  } }));
  const project = "hoard://atlas/project/fictional";
  await page.route("**/comparison-projects", (route) => route.fulfill({ json: {
    projects: [{ name: "Proyecto ficticio", ref: { uri: project, revision: "project-r1" } }],
  } }));
  await page.goto("/#/card/" + card.id);
  const memory = page.locator("#reflection-card-" + card.id);
  await memory.getByText("Comparar respuestas", { exact: true }).click();
  const left = memory.getByRole("combobox", { name: /^Respuesta A/ });
  const right = memory.getByRole("combobox", { name: /^Respuesta B/ });
  const search = memory.getByRole("searchbox", { name: "Buscar respuestas" });
  await left.selectOption("first");
  await search.fill("lampara");
  await expect(right.getByRole("option", { name: /puente/ })).toHaveCount(0);
  await right.selectOption("second");
  await search.fill("puente");
  await expect(right.getByRole("option", { name: /puente/ })).toHaveCount(1);
  await search.fill("palabra ausente");
  await expect(memory.getByText("No hay respuestas con esa búsqueda.", { exact: true })).toBeVisible();
  await expect(left).toHaveValue("first");
  await expect(right).toHaveValue("second");

  await memory.getByRole("button", { name: "Buscar proyectos en Atlas" }).click();
  const projectPicker = memory.getByRole("combobox", { name: "Proyecto de Atlas" });
  await projectPicker.selectOption(project);
  const sends: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /\/(style-comparison|style-review)$/.test(request.url())) sends.push(request.url());
  });
  await memory.locator("#comparison-receipt-" + receiptId).getByRole("button", { name: "Recuperar este par" }).click();
  const prompt = memory.getByRole("textbox", { name: "Pregunta de comparación" });
  await expect(prompt).toHaveValue("Pregunta guardada.");
  await expect(prompt).toBeFocused();
  await expect(left).toHaveValue("second");
  await expect(right).toHaveValue("first");
  await expect(projectPicker).toHaveValue(project);
  expect(sends).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("opens cited memories and starts a comparison from the exact turn on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = {
    id: "synthetic-cited-memory", kind: "memory", title: "Visita ficticia al faro",
    text: "Un recuerdo inventado.", state: "confirmed", attribution: "attributed",
  };
  const statement = { id: "synthetic-statement", kind: "statement", title: "Afirmación de prueba", text: "Un hecho de prueba." };
  await page.route("**/api/reflection", (route) => route.fulfill({ json: {
    revision: "synthetic-citation", profile: { name: "Synthetic profile", consent: true }, cards: [card],
    conversations: [{
      id: "synthetic-citing-conversation", title: "Un paseo inventado", turns: [
        { id: "first", question: "Un paseo inventado", answer: { text: "Primera respuesta." }, evidence: [] },
        { id: "second", question: "¿Dónde estaba?", answer: { text: "Una respuesta con recuerdos." }, evidence: [card, statement] },
      ],
    }],
  } }));
  await page.route("**/comparison-material", (route) => route.fulfill({ json: {
    card: { uri: "hoard://dorian/card/" + card.id, revision: "fictional-r1" },
    examples: [{ source: { uri: "hoard://dorian/source/example", revision: "fictional-r1" }, excerpt: card.text }],
    deliveries: [],
    replies: [
      { id: "first", ref: { uri: "hoard://dorian/turn/first", revision: "fictional-r1" }, direct: false,
        question: "Un paseo inventado", text: "Primera respuesta." },
      { id: "second", ref: { uri: "hoard://dorian/turn/second", revision: "fictional-r2" }, direct: true,
        question: "¿Dónde estaba?", text: "Una respuesta con recuerdos." },
    ],
  } }));
  await page.goto("/#/turn/second");
  const turn = page.locator("#reflection-turn-second");
  await expect(turn).toBeFocused();
  await turn.getByText("Ver los recuerdos que la sostienen", { exact: true }).click();
  await expect(turn.getByText(statement.title, { exact: true })).toBeVisible();
  await expect(turn.getByRole("link", { name: statement.title })).toHaveCount(0);
  await turn.getByRole("link", { name: card.title }).click();
  const memory = page.locator("#reflection-card-" + card.id);
  await expect(memory).toBeFocused();
  await memory.getByRole("link", { name: "Volver al turno", exact: true }).click();
  await expect(turn).toBeFocused();
  await turn.getByText("Ver los recuerdos que la sostienen", { exact: true }).click();
  await turn.getByRole("button", { name: "Comparar esta respuesta", exact: true }).click();
  const first = memory.getByRole("combobox", { name: /^Respuesta A/ });
  const second = memory.getByRole("combobox", { name: /^Respuesta B/ });
  await expect(first).toHaveValue("second");
  await expect(second).toBeFocused();
  await second.selectOption("first");
  await memory.getByRole("link", { name: "Volver al turno", exact: true }).click();
  await expect(turn).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("filters reflection cards by content and type and still opens an addressed card", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.request.get("/api/session");
  const entries: { id: string; source_id: string }[] = [];
  for (const data of [
    { title: "Álbum de prueba", kind: "memory", text: "Una brújula inventada.", author: "Cartógrafa ficticia", domain: "Navegación" },
    { title: "Decisión inventada", kind: "criterion", text: "Se usó una brújula de papel." },
  ]) {
    const response = await page.request.post("/api/reflection/cards", { headers: owner, data });
    expect(response.ok()).toBe(true);
    entries.push(await response.json());
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Recuerdos y expresión", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Buscar recuerdos" });
  const memory = page.locator("#reflection-card-" + entries[0].id);
  const criterion = page.locator("#reflection-card-" + entries[1].id);
  for (const term of ["album de prueba", "cartografa ficticia", "navegacion", "brujula"]) {
    await search.fill(term);
    await expect(memory).toBeVisible();
  }
  await page.getByRole("combobox", { name: "Tipo de ficha", exact: true }).selectOption("criterion");
  await expect(memory).toHaveCount(0);
  await expect(criterion).toBeVisible();
  await search.fill("sin coincidencias");
  await expect(page.getByText("No hay fichas que coincidan.")).toBeVisible();
  await page.goto("/#/card/" + entries[0].id);
  await expect(memory).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  for (const entry of entries) {
    expect((await page.request.delete("/api/sources/" + entry.source_id, { headers: owner })).ok()).toBe(true);
  }
});

test("opens an exact claim from its source and returns to the original", async ({ page }) => {
  await page.request.get("/api/session");
  const source = await (await page.request.post("/api/sources", { headers: owner, data: {
    title: "Synthetic evidence ledger", text: "An invented observation about a compass.",
  } })).json();
  await page.goto("/#/source/" + source.id);
  const heading = page.getByText(/^Afirmaciones de esta fuente/);
  await heading.click();
  await expect(page.getByText("Todavía no hay afirmaciones.")).toBeVisible();
  await page.getByRole("textbox", { name: "Cita literal de esta fuente" }).fill(source.text);
  await page.getByRole("button", { name: "Enviar a revisión" }).click();
  const claims = page.locator("details").filter({ has: heading });
  await expect(claims.getByText("Por revisar", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Revisar esta afirmación" }).click();
  const panel = page.locator("#evidence-panel");
  await expect(panel).toBeFocused();
  await expect(panel.locator("blockquote")).toHaveText(source.text);
  await panel.getByRole("link", { name: source.title, exact: true }).click();
  await expect(page.locator("#source-detail")).toBeFocused();
  await heading.click();
  await claims.getByRole("link", { name: source.text, exact: true }).click();
  await expect(panel.locator("blockquote")).toHaveText(source.text);
  const removed = await page.request.delete("/api/sources/" + source.id, { headers: owner });
  expect(removed.ok()).toBe(true);
});

test("finds local sources and focuses the selected original on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.request.get("/api/session");
  for (const data of [
    { title: "Álbum de muestra", author: "Cartógrafa ficticia", text: "Contiene un péndulo inventado." },
    { title: "Cuaderno inventado", author: "Otro autor", text: "Contiene una brújula inventada." },
  ]) {
    await page.request.post("/api/sources", { headers: owner, data });
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Fuentes", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Buscar en tus fuentes" });
  const result = page.getByRole("button", { name: /^Álbum de muestra/ });
  await search.fill("sin coincidencias");
  await expect(page.getByText("No hay fuentes que coincidan.")).toBeVisible();
  for (const query of ["album de muestra", "cartografa ficticia", "pendulo"]) {
    await search.fill(query);
    await expect(result).toBeVisible();
    await expect(page.getByRole("button", { name: /^Cuaderno inventado/ })).toHaveCount(0);
  }
  await result.click();
  await expect(page.locator("#source-detail")).toBeFocused();
  await expect(page.locator(".source-original")).toHaveText("Contiene un péndulo inventado.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("opens a new source and returns to the preserved search on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.request.get("/api/session");
  await page.request.post("/api/sources", { headers: owner, data: {
    title: "Synthetic previous note", text: "A fabricated telescope.",
  } });
  await page.goto("/");
  await page.getByRole("button", { name: "Fuentes", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Buscar en tus fuentes" });
  await search.fill("telescope");
  await page.getByRole("button", { name: "Nueva fuente", exact: true }).click();
  await page.getByRole("textbox", { name: "Título", exact: true }).fill("Synthetic new note");
  await page.getByRole("textbox", { name: "Texto original" }).fill("An invented garden archive.");
  await page.getByRole("button", { name: "Guardar fuente", exact: true }).click();
  const detail = page.locator("#source-detail");
  await expect(detail).toBeFocused();
  await expect(detail.getByRole("heading", { name: "Synthetic new note" })).toBeVisible();
  await detail.getByRole("button", { name: "Volver a tus fuentes" }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("telescope");
  await expect(page.getByRole("button", { name: /^Synthetic previous note/ })).toBeVisible();
});

test("turns an attributed claim into a linked reflection card", async ({ page }) => {
  await page.goto("/");
  await page.request.get("/api/session");
  const source = await (await page.request.post("/api/sources", { headers: owner, data: {
    title: "Synthetic journal for reflection", text: "An invented afternoon at the observatory.",
    kind: "attributed", author: "Fictional diarist",
  } })).json();
  const claim = await (await page.request.post("/api/claims", { headers: owner, data: {
    source_id: source.id, quote: source.text, text: source.text, kind: "attributed", subject: "other",
  } })).json();
  await page.request.post("/api/claims/" + claim.id + "/review", { headers: owner, data: { state: "confirmed" } });
  await page.goto("/?fixture=reflection#/claim/" + claim.id);
  const makeCard = page.getByRole("button", { name: "Llevar al reflejo" });
  await makeCard.click();
  const card = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: source.title, exact: true }),
  });
  await expect(card).toBeFocused();
  const [record] = (await (await page.request.get("/api/reflection", { headers: owner })).json()).cards
    .filter((entry: { source_id: string }) => entry.source_id === source.id);
  expect(record).toMatchObject({
    source_id: source.id, supporting_claims: [claim.id], text: source.text, author: source.author,
    attribution: "attributed", state: "proposed",
  });
  await card.getByRole("link", { name: "Ver afirmación de origen" }).click();
  await makeCard.click();
  await expect(page.locator("#reflection-card-" + record.id)).toBeFocused();
});

test("reviews the pending queue without returning to the list on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.request.get("/api/session");
  const first = "First invented review item.";
  const second = "Second invented review item.";
  const source = await (await page.request.post("/api/sources", { headers: owner, data: {
    title: "Synthetic review queue", text: first + "\n" + second,
  } })).json();
  for (const quote of [first, second]) {
    await page.request.post("/api/claims", { headers: owner, data: {
      source_id: source.id, quote, text: quote,
    } });
  }
  await page.reload();
  await page.getByRole("button", { name: /^Mi archivo/ }).click();
  await page.getByRole("button", { name: "Revisar pendientes" }).click();
  const detail = page.locator("#evidence-panel");
  await expect(detail).toBeFocused();
  await expect(detail.locator("blockquote")).toHaveText(second);
  await detail.getByRole("button", { name: "Siguiente pendiente" }).click();
  await expect(detail.locator("blockquote")).toHaveText(first);
  await detail.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(detail.locator("blockquote")).toHaveText(second);
  await detail.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No quedan afirmaciones por revisar" })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("finds a saved response and opens its exact turn from the phone history", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/reflection", (route) => route.fulfill({ json: {
    revision: "synthetic-history", profile: { name: "Synthetic profile", consent: true },
    cards: [],
    conversations: [{
      id: "synthetic-conversation", title: "Recordar un paseo", turns: [
        { id: "first", question: "Recordar un paseo", answer: { text: "Una elección inventada." }, evidence: [] },
        { id: "second", question: "¿Dónde estaba?", answer: { text: "En un jardín botánico." }, evidence: [] },
      ],
    }],
  } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Ir al historial" }).click();
  const query = page.getByRole("searchbox", { name: "Buscar en preguntas y respuestas" });
  await expect(query).toBeFocused();
  await query.fill("ausente");
  await expect(page.getByText("No hay conversaciones que coincidan.")).toBeVisible();
  await query.fill("jardin botanico");
  await page.getByRole("button", { name: /^Recordar un paseo/ }).click();
  await expect(page.locator("#reflection-turn-second")).toBeFocused();
});
