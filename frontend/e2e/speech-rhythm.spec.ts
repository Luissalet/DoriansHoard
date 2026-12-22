import { expect, test } from "@playwright/test";
import { openSection } from "./sections";
import { readFile } from "node:fs/promises";

test("review selected speech samples without importing other speakers", async ({ page }, info) => {
  const speaker = "Synthetic-" + Date.now();
  await page.goto("/");
  await openSection(page, "Recuerdos y expresión");
  await page.getByText("Analizar el ritmo de una transcripción").click();
  const input = page.getByLabel("Transcripción JSON");
  const upload = (data: unknown) => input.setInputFiles({
    name: "synthetic.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
  });
  await upload({ words: [{ word: "Hoy", start: 0, end: 0.4, probability: 0.9 },
    { word: "llueve.", start: 0.5, end: 1 }] });
  await expect(page.getByText(/Probabilidad mínima 90%/)).toBeVisible();
  await upload({ segments: [
    { speaker: "B", start: 0, end: 1, text: "Voz ajena." },
    { speaker, start: 2, end: 3, text: "Una pausa." },
    { speaker, start: 3.7, end: 4.7, text: "Y seguimos." },
  ], language: "es" });
  await page.getByLabel(/Voz ajena/).check();
  await page.getByLabel("Hablante").selectOption("1");
  const save = page.getByRole("button", { name: /Guardar ritmo/ });
  await expect(save).toBeDisabled();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar cadencia (JSON)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("cadence.json");
  expect(JSON.parse(await readFile(await file.path(), "utf8"))).toEqual({
    version: "hoard.cadence/v1", words_per_minute: 120, median_pause_seconds: 0.7,
    pause_count: 1, words: 4,
  });
  await page.getByLabel(/Una pausa/).check();
  await expect(page.getByText(/120 palabras\/min/).first()).toBeVisible();
  await page.screenshot({ path: info.outputPath("speech-es.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Language / Idioma").selectOption("en");
  await expect(page.getByRole("button", { name: "Download cadence (JSON)" })).toBeVisible();
  await expect(page.getByText(/120 words\/min/).first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("speech-en.png"), fullPage: true });
  await page.getByRole("button", { name: /Save rhythm/ }).click();
  const card = page.locator(".reflection-memory").filter({ hasText: speaker });
  await expect(card).toContainText("To review");
  await expect(card).toContainText("Attributed text");
  await expect(card).toContainText("[2–3 s] Una pausa.");
  await expect(card).not.toContainText("Voz ajena");
  await expect(card).not.toContainText("Y seguimos");
  await page.getByLabel("Language / Idioma").selectOption("es");
  await card.getByRole("button", { name: "Confirmar para el reflejo" }).click();
  await expect(card).toContainText("Confirmada");
});
