import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.LINTERNA_URL || "http://127.0.0.1:8080/";
const report = { pages: [], fps: [], pause: null, mirror: null, record: null, recovery: null, limit: null };
const errors = [];

function track(page) {
  page.on("pageerror", (error) => errors.push(String(error)));
}

async function ready(page) {
  await page.goto(base, { waitUntil: "domcontentloaded" });
  // O app exige sessão: entra como visitante quando a tela de entrada aparece.
  const guest = page.getByRole("button", { name: "Entrar como visitante" });
  await guest.or(page.getByRole("button", { name: "Novo roteiro" })).first().waitFor({ timeout: 20000 });
  if (await guest.count()) await guest.click();
  await page.getByRole("button", { name: "Novo roteiro" }).first().waitFor({ timeout: 20000 });
}

async function idbGet(page, key) {
  return page.evaluate(
    (k) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("linterna");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("kv", "readonly");
          const req = tx.objectStore("kv").get(k);
          req.onsuccess = () => {
            const value = req.result;
            if (value instanceof Blob) resolve({ size: value.size, type: value.type });
            else resolve(value ?? null);
          };
          req.onerror = () => reject(req.error);
        };
      }),
    key,
  );
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
const context = await browser.newContext();
await context.grantPermissions(["camera", "microphone"]);
mkdirSync("artifacts", { recursive: true });

try {
  const page = await context.newPage();
  const other = await context.newPage();
  track(page);
  track(other);
  await ready(page);
  await ready(other);

  const title = `Sincronia ${Date.now()}`;
  const body = "Texto que precisa sobreviver ao recarregamento e ao backup.";
  await page.getByRole("button", { name: "Novo roteiro" }).first().click();
  await page.getByLabel("Título").fill(title);
  await page.getByLabel("Texto do roteiro").fill(body);
  await page.getByRole("main").getByRole("button", { name: "Roteiros" }).click();
  await other.getByRole("button", { name: title }).waitFor({ timeout: 8000 });
  const card = page.locator("li", { hasText: title });
  await card.getByRole("button", { name: "Apagar" }).click();
  await card.getByRole("button", { name: "Confirmar" }).click();
  await other.getByRole("button", { name: title }).waitFor({ state: "detached", timeout: 8000 });
  report.pages.push("duas abas: criar e apagar sincronizou");
  await other.close();

  await page.getByRole("button", { name: "Novo roteiro" }).first().click();
  await page.getByLabel("Título").fill("Backup vivo");
  await page.getByLabel("Texto do roteiro").fill(body);
  await page.waitForTimeout(700);
  await page.reload();
  await page.getByRole("button", { name: "Backup vivo" }).click();
  assert.equal(await page.getByLabel("Texto do roteiro").inputValue(), body);
  await page.getByRole("button", { name: "Ajustes e backup" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar backup" }).click();
  const download = await downloadPromise;
  const saved = await download.path();
  const raw = await (await import("node:fs/promises")).readFile(saved, "utf8");
  assert.match(raw, /Texto que precisa sobreviver/);
  report.pages.push("reload e backup guardaram o roteiro");
  await page.keyboard.press("Escape").catch(() => undefined);
  await page.getByRole("button", { name: "Fechar", exact: true }).click();

  await page.getByLabel("Texto do roteiro").fill("Olá câmera este é o teste.\n[pausa 3s]\nSegue a fala depois da pausa.");
  await page.getByRole("button", { name: "Palco" }).first().click();
  await page.getByRole("button", { name: "Ritmo" }).click();
  await page.locator("header").getByRole("button", { name: "Iniciar" }).click();
  await page.locator("header").getByRole("button", { name: "Pausa" }).waitFor({ timeout: 8000 });
  const samples = [];
  for (let i = 0; i < 24; i++) {
    samples.push(await page.evaluate(() => document.querySelector(".overflow-y-auto")?.scrollTop ?? 0));
    await page.waitForTimeout(250);
  }
  let stalled = 0;
  let run = 0;
  for (let i = 1; i < samples.length; i++) {
    if (Math.abs(samples[i] - samples[i - 1]) < 1) {
      run += 1;
      stalled = Math.max(stalled, run);
    } else run = 0;
  }
  report.pause = { samples, stalled };
  assert.ok(stalled >= 4, `a pausa não segurou a rolagem: ${samples.join(",")}`);
  await page.locator("header").getByRole("button", { name: "Pausa" }).click();
  await page.locator("button[aria-pressed]").nth(0).click();
  await page.locator("button[aria-pressed]").nth(1).click();
  await page.locator("header").getByRole("button", { name: "Iniciar" }).click();
  await page.locator("header").getByRole("button", { name: "Pausa" }).waitFor({ timeout: 8000 });
  let mirror = null;
  for (let i = 0; i < 10; i++) {
    mirror = await page.evaluate(() => {
      const line = document.querySelector("div.h-px.bg-amber");
      const word = document.querySelector("button.prompt-word.bg-amber");
      if (!line || !word) return { ok: false, reason: "sem linha ou palavra" };
      const a = line.getBoundingClientRect();
      const b = word.getBoundingClientRect();
      const distance = a.top < b.top ? b.top - a.top : a.top > b.bottom ? a.top - b.bottom : 0;
      return { ok: distance <= 12, distance, word: word.textContent, lineY: a.top, wordTop: b.top, wordBottom: b.bottom };
    });
    if (mirror.ok) break;
    await page.waitForTimeout(200);
  }
  report.mirror = mirror;
  await page.screenshot({ path: "artifacts/linterna-mirror.png" });
  assert.equal(report.mirror.ok, true, JSON.stringify(report.mirror));
  await page.getByRole("button", { name: "Sair" }).click();

  const many = Array.from({ length: 2000 }, (_, i) => `palavra${i}`).join(" ");
  await page.getByLabel("Texto do roteiro").fill(many);
  await page.getByText("2000 palavras").first().waitFor({ timeout: 8000 });
  await page.getByLabel("Palavras por minuto deste roteiro").fill("180");
  let onDisk = false;
  let diskNote = "";
  for (let i = 0; i < 25 && !onDisk; i++) {
    const probe = await page.evaluate(() => {
      const header = document.body.innerText.slice(0, 180);
      const area = document.querySelector("textarea");
      const text = area instanceof HTMLTextAreaElement ? area.value : "";
      return new Promise((resolve) => {
        const open = indexedDB.open("linterna");
        open.onerror = () => resolve({ ok: false, header, textLength: text.length, error: "open" });
        open.onsuccess = () => {
          const req = open.result.transaction("kv", "readonly").objectStore("kv").get("doc");
          req.onsuccess = () => {
            const doc = req.result;
            const scripts = doc && Array.isArray(doc.scripts) ? doc.scripts.map((script) => `${script.title}:${String(script.text || "").length}`) : [];
            resolve({
              ok: Boolean(doc && JSON.stringify(doc).includes("palavra1999")),
              header,
              textLength: text.length,
              scripts,
            });
          };
          req.onerror = () => resolve({ ok: false, header, textLength: text.length, error: "get" });
        };
      });
    });
    onDisk = Boolean(probe.ok);
    diskNote = JSON.stringify(probe);
    if (!onDisk) await page.waitForTimeout(200);
  }
  assert.ok(onDisk, `o roteiro de 2000 palavras não chegou no IndexedDB ${diskNote}`);
  await page.addInitScript(() => {
    const target = Number(sessionStorage.getItem("linterna-fps") || 0);
    if (!target) return;
    const orig = window.requestAnimationFrame.bind(window);
    let last = 0;
    const gap = 1000 / target;
    window.requestAnimationFrame = (cb) => {
      const step = (time) => {
        if (time - last < gap - 1) {
          orig(step);
          return;
        }
        last = time;
        cb(time);
      };
      return orig(step);
    };
  });
  for (const fps of [30, 60, 120]) {
    await page.evaluate((value) => sessionStorage.setItem("linterna-fps", String(value)), fps);
    await page.reload();
    await page.getByRole("button", { name: "Backup vivo" }).click();
    await page.getByRole("main").getByRole("button", { name: "Palco" }).click();
    await page.getByRole("button", { name: "Ritmo" }).click();
    await page.locator("header").getByRole("button", { name: "Iniciar" }).click();
    await page.locator("header").getByRole("button", { name: "Pausa" }).waitFor({ timeout: 8000 });
    const before = await page.evaluate(() => {
      const scroller = document.querySelector(".overflow-y-auto");
      return {
        top: scroller.scrollTop,
        height: scroller.scrollHeight - scroller.clientHeight,
        words: document.querySelectorAll("[data-i]").length,
        t: performance.now(),
      };
    });
    await page.waitForTimeout(2000);
    const after = await page.evaluate(() => {
      const scroller = document.querySelector(".overflow-y-auto");
      return { top: scroller.scrollTop, t: performance.now() };
    });
    const seconds = (after.t - before.t) / 1000;
    const pxPerSec = (after.top - before.top) / seconds;
    report.fps.push({
      fps,
      words: before.words,
      pxPerSec: Math.round(pxPerSec),
      fullSeconds: pxPerSec > 0 ? Math.round(before.height / pxPerSec) : null,
    });
    await page.getByRole("button", { name: "Sair" }).click();
  }
  const speeds = report.fps.map((item) => item.pxPerSec);
  const max = Math.max(...speeds);
  const min = Math.min(...speeds);
  assert.ok(report.fps.every((item) => item.words === 2000), JSON.stringify(report.fps));
  assert.ok(min > 0, JSON.stringify(report.fps));
  assert.ok(max / min < 1.35, `a velocidade mudou com o fps: ${JSON.stringify(report.fps)}`);
  console.log("FPS", JSON.stringify(report.fps));

  await page.getByRole("navigation").getByRole("button", { name: "Gravar" }).click();
  await page.getByRole("button", { name: "Gravar" }).click();
  await page.getByRole("button", { name: "Parar" }).waitFor({ timeout: 8000 });
  await page.waitForTimeout(3000);
  const clipPromise = page.waitForEvent("download", { timeout: 8000 });
  await page.getByRole("button", { name: "Parar" }).click();
  const clip = await clipPromise;
  const clipPath = await clip.path();
  const clipStat = await (await import("node:fs/promises")).stat(clipPath);
  assert.ok(clipStat.size > 1000, `vídeo baixado pequeno demais (${clipStat.size})`);
  await page.getByRole("button", { name: "Sair" }).click();
  await page.getByRole("navigation").getByRole("button", { name: "Takes" }).click();
  try {
    await page.getByRole("button", { name: "Backup vivo" }).waitFor({ timeout: 8000 });
  } catch {
    const text = await page.locator("body").innerText();
    await page.screenshot({ path: "artifacts/linterna-takes-missing.png" });
    throw new Error(`take não apareceu\n${text.slice(0, 1800)}\n${errors.join("\n")}`);
  }
  const blob = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("linterna");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("kv", "readonly");
          const keysReq = tx.objectStore("kv").getAllKeys();
          keysReq.onsuccess = () => {
            const key = keysReq.result.find((item) => String(item).startsWith("blob:"));
            if (!key) {
              resolve(null);
              return;
            }
            const get = tx.objectStore("kv").get(key);
            get.onsuccess = () => {
              const value = get.result;
              resolve(value instanceof Blob ? { size: value.size, type: value.type } : null);
            };
            get.onerror = () => reject(get.error);
          };
          keysReq.onerror = () => reject(keysReq.error);
        };
      }),
  );
  report.record = blob;
  assert.ok(blob && blob.size > 1000, JSON.stringify(blob));
  await page.screenshot({ path: "artifacts/linterna-takes.png" });

  const recoverPage = await context.newPage();
  track(recoverPage);
  await ready(recoverPage);
  await recoverPage.getByRole("navigation").getByRole("button", { name: "Gravar" }).click();
  await recoverPage.getByRole("button", { name: "Gravar" }).click();
  await recoverPage.getByRole("button", { name: "Parar" }).waitFor({ timeout: 8000 });
  let meta = null;
  for (let i = 0; i < 20 && !meta; i++) {
    await recoverPage.waitForTimeout(300);
    meta = await idbGet(recoverPage, "partial-meta");
  }
  assert.ok(meta, "a gravação não gravou pedaço no IndexedDB");
  await recoverPage.close();
  const back = await context.newPage();
  track(back);
  await ready(back);
  await back.getByRole("navigation").getByRole("button", { name: "Takes" }).click();
  await back.getByRole("button", { name: "Recuperar gravação interrompida" }).waitFor({ timeout: 8000 });
  report.recovery = "botão de recuperação visível";
  await back.screenshot({ path: "artifacts/linterna-recovery.png" });

  await back.evaluate(async () => {
    const open = indexedDB.open("linterna");
    const doc = await new Promise((resolve, reject) => {
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("kv", "readonly");
        const req = tx.objectStore("kv").get("doc");
        req.onsuccess = () => resolve(req.result);
      };
    });
    doc.takes = Array.from({ length: 40 }, (_, i) => ({
      id: `limite-${i}`,
      scriptId: null,
      name: `Limite ${i}`,
      createdAt: Date.now(),
      durationMs: 1000,
      mime: "video/webm",
      aspect: "9:16",
      captions: [],
    }));
    await new Promise((resolve, reject) => {
      const tx = open.result.transaction("kv", "readwrite");
      tx.objectStore("kv").put(doc, "doc");
      tx.oncomplete = () => resolve(null);
      tx.onerror = () => reject(tx.error);
    });
  });
  await back.reload();
  await back.getByRole("button", { name: "Novo roteiro" }).first().waitFor();
  await back.getByRole("navigation").getByRole("button", { name: "Gravar" }).click();
  await back.getByRole("button", { name: "Gravar" }).click();
  await back.getByText("Há 40 gravações").waitFor({ timeout: 10000 });
  report.limit = "aviso de 40 takes";
  await back.screenshot({ path: "artifacts/linterna-limit.png" });

  assert.deepEqual(errors, []);
  writeFileSync("artifacts/linterna-browser-report.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
