import type { Page } from "@playwright/test";

/** Goes to a section by its name. On a phone the list of sections opens first. */
export async function openSection(page: Page, name: string) {
  const menu = page.getByRole("button", { name: /^(Abrir secciones|Open sections)$/ });
  if (await page.evaluate(() => innerWidth <= 760)) {
    const back = page.getByRole("button", { name: /^(Volver|Back)$/ });
    if (await back.isVisible()) await back.click();
    await menu.click();
  }
  await page.getByRole("complementary", { name: /^(Secciones|Sections)$/ })
    .getByRole("button", { name: new RegExp("^" + name + "( \\d+)?$") }).click();
}
