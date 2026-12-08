import assert from "node:assert/strict";
import test from "node:test";

test("fumaça: abrir, criar roteiro, palco e exportar backup", async () => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    await page.goto("http://127.0.0.1:8080/", { waitUntil: "domcontentloaded" });
    // O app exige sessão: entra como visitante quando a tela de entrada aparece.
    const guest = page.getByRole("button", { name: "Entrar como visitante" });
    await guest.or(page.getByRole("button", { name: "Novo roteiro" }).first()).first().waitFor({ timeout: 15000 });
    if (await guest.count()) await guest.click();
    await page.getByRole("button", { name: "Novo roteiro" }).first().waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Novo roteiro" }).first().click();
    await page.getByRole("button", { name: "Palco" }).first().click();
    await page.getByRole("button", { name: "Sair" }).waitFor();
    await page.getByRole("button", { name: "Sair" }).click();
    await page.getByRole("button", { name: "Ajustes e backup" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar backup" }).click();
    const download = await downloadPromise;
    assert.match(download.suggestedFilename(), /linterna-backup-/);
  } finally {
    await browser.close();
  }
});
