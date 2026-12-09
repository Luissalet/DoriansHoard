import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

test("files an MCP report as a source and opens it directly", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Conexiones IA", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bandeja de novedades" })).toBeVisible();
  const headers = { "X-Hoard-Request": "1", "X-Hoard-Space": "personal" };
  await page.request.post("/api/agents/switch", { headers, data: { enabled: true } });
  const grant = await page.request.post("/api/agents/grants", {
    headers,
    data: { name: "Synthetic filing agent", scopes: ["updates.write", "evidence.read"], days: 1 },
  });
  expect(grant.ok()).toBe(true);
  const config = (await grant.json()).mcp_config.mcpServers.selfhoard;
  const callMcp = (tool: string, args: object) => {
    const response = JSON.parse(execFileSync(resolve("..", ".venv/Scripts/python.exe"), [
      resolve("..", "scripts/mcp_call.py"),
    ], {
      input: JSON.stringify({ tool, arguments: args }),
      env: { ...process.env, ...config.env, PYTHONIOENCODING: "utf-8", HOARD_SKILLS: "0" },
      encoding: "utf8",
      windowsHide: true,
    }));
    expect(response.isError).toBe(false);
    return response.structuredContent ?? JSON.parse(response.content[0].text);
  };
  const title = "Synthetic field report";
  const text = "A synthetic observation for filing.";
  const address = "hoard://fixture/note/field-report";
  callMcp("submit_update", {
    request_id: "fixture-field-report",
    title,
    text,
    kind: "inference",
    source_reference: address,
  });
  await page.getByRole("button", { name: "Actualizar", exact: true }).click();
  const report = page.getByRole("article").filter({ has: page.getByRole("heading", { name: title }) });
  await report.getByRole("button", { name: "Guardar en el archivo" }).click();
  const saved = report.getByRole("link", { name: "Abrir fuente guardada" });
  await expect(saved).toBeVisible();
  const id = decodeURIComponent((await saved.getAttribute("href"))!.split("/").at(-1)!);
  await saved.click();
  await expect(page.getByRole("heading", { name: title, level: 2 })).toBeVisible();
  const evidence = callMcp("read_evidence", { id });
  expect(evidence.source).toMatchObject({
    title,
    text: text + "\n\n" + address,
    author: "Synthetic filing agent",
    kind: "assistant",
  });
  await page.getByRole("button", { name: "Conexiones IA", exact: true }).click();
  await report.getByRole("button", { name: "Guardar en el archivo" }).click();
  await expect(saved).toHaveAttribute("href", "#/source/" + id);
});

test("finds reports by provenance on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/agents", async (route) => route.fulfill({ json: {
    enabled: false, grants: [], audit: [], updates: [{
      id: "synthetic-report", title: "Synthetic dispatch", text: "A synthetic event.", kind: "update",
      source_reference: "hoard://fixture/note/arrival", agent_name: "Ágata", state: "accepted",
      created_at: "2040-01-03T00:00:00Z",
    }],
  } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Conexiones IA", exact: true }).click();
  await page.getByRole("button", { name: "Todas", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Buscar en la bandeja" });
  await search.fill("agata");
  await expect(page.getByRole("heading", { name: "Synthetic dispatch" })).toBeVisible();
  await search.fill("fixture/note");
  await expect(page.getByRole("heading", { name: "Synthetic dispatch" })).toBeVisible();
  await search.fill("unknown");
  await expect(page.getByRole("heading", { name: "Sin aportaciones que coincidan" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
