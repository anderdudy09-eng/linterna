/**
 * E2E da autenticação: visitante, criar conta, senha, digital/rosto (autenticador virtual do Chrome),
 * Google (só o redirecionamento) e a trava da IA sem sessão.
 *
 *   npm run dev            # em outro terminal (use http://localhost:8080: passkeys exigem o mesmo host)
 *   npm run test:auth
 *
 * BASE (padrão http://localhost:8080). GOOGLE_BASE: URL de um servidor iniciado com GOOGLE_CLIENT_ID/SECRET.
 */
import { chromium, request } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:8080";
const GOOGLE_BASE = process.env.GOOGLE_BASE;
const results = [];
const ok = (name, cond, detail = "") => results.push({ name, pass: Boolean(cond), detail });
const stamp = Date.now();
const EMAIL = `e2e-${stamp}@exemplo.com`;
const PASSWORD = "senha-forte-123";

const browser = await chromium.launch({ headless: true });

async function newSession({ virtualAuthenticator = false, viewport = { width: 1280, height: 800 } } = {}) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
  if (virtualAuthenticator) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
  }
  return { context, page, errors };
}
const gate = (page) => page.getByRole("heading", { name: "Linterna", level: 1 });
const studio = (page) => page.getByRole("button", { name: "Ajustes e backup" });
const open = async (page, base = BASE) => {
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.getByText("Carregando…").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
};
const openSettings = async (page) => {
  await page.getByRole("button", { name: "Minha conta" }).click();
  await page.getByRole("dialog").waitFor();
};
const closeSettings = (page) => page.getByRole("dialog").getByRole("button", { name: "Fechar", exact: true }).click();

try {
  // 1) sem sessão: só a tela de entrada
  let s = await newSession();
  await open(s.page);
  await gate(s.page).waitFor();
  ok("sem sessão: aparece a tela de entrada", await gate(s.page).isVisible());
  ok("sem sessão: o estúdio NÃO é renderizado", (await studio(s.page).count()) === 0);
  ok("tem as 4 formas de entrar", (await s.page.getByRole("button", { name: "Entrar", exact: true }).count()) >= 1 && (await s.page.getByRole("button", { name: /digital ou rosto/ }).count()) === 1 && (await s.page.getByRole("button", { name: "Entrar como visitante" }).count()) === 1);
  ok("Google oculto quando não configurado", (await s.page.getByRole("button", { name: /Google/ }).count()) === 0);
  await s.page.screenshot({ path: "/tmp/shots/auth-desktop.png" });

  // 2) validação no cliente
  await s.page.getByRole("button", { name: "Criar conta", exact: true }).first().click();
  await s.page.locator("#auth-nome").fill("Ana");
  await s.page.locator("#auth-email").fill("email-invalido");
  await s.page.locator("#auth-senha").fill("12345678");
  await s.page.locator("form").getByRole("button", { name: "Criar conta" }).click();
  ok("e-mail inválido é barrado antes de ir ao servidor", /e-mail válido/.test(await s.page.getByRole("alert").innerText()));
  await s.page.locator("#auth-email").fill(EMAIL);
  await s.page.locator("#auth-senha").fill("1234567");
  await s.page.locator("form").getByRole("button", { name: "Criar conta" }).click();
  ok("senha curta (7) é barrada", /8 caracteres/.test(await s.page.getByRole("alert").innerText()));
  ok("campo de senha começa oculto", (await s.page.locator("#auth-senha").getAttribute("type")) === "password");
  await s.page.getByRole("button", { name: "Mostrar senha" }).click();
  ok("botão mostra a senha", (await s.page.locator("#auth-senha").getAttribute("type")) === "text");

  // 3) criar conta de verdade
  await s.page.locator("#auth-senha").fill(PASSWORD);
  await s.page.locator("form").getByRole("button", { name: "Criar conta" }).click();
  await studio(s.page).waitFor();
  ok("criar conta entra direto no estúdio", await studio(s.page).isVisible());
  await openSettings(s.page);
  ok("Ajustes mostra o e-mail da conta", (await s.page.getByRole("dialog").innerText()).includes(EMAIL));
  ok("conta tem 'Ativar digital ou rosto'", (await s.page.getByRole("button", { name: "Ativar digital ou rosto" }).count()) === 1);
  await closeSettings(s.page);
  await s.page.reload({ waitUntil: "domcontentloaded" });
  await studio(s.page).waitFor();
  ok("sessão sobrevive ao recarregar a página", await studio(s.page).isVisible());

  // 4) sair e entrar com senha
  await openSettings(s.page);
  await s.page.getByRole("dialog").getByRole("button", { name: "Sair" }).click();
  await gate(s.page).waitFor();
  ok("Sair volta para a tela de entrada", await gate(s.page).isVisible());
  await s.page.locator("#auth-email").fill(EMAIL);
  await s.page.locator("#auth-senha").fill("senha-errada-999");
  await s.page.locator("form").getByRole("button", { name: "Entrar", exact: true }).click();
  await s.page.getByRole("alert").waitFor();
  ok("senha errada: mensagem clara em português", /incorretos/.test(await s.page.getByRole("alert").innerText()));
  await s.page.locator("#auth-senha").fill(PASSWORD);
  await s.page.locator("form").getByRole("button", { name: "Entrar", exact: true }).click();
  await studio(s.page).waitFor();
  ok("senha correta entra", await studio(s.page).isVisible());
  await s.context.close();

  // 5) e-mail repetido
  s = await newSession();
  await open(s.page);
  await s.page.getByRole("button", { name: "Criar conta", exact: true }).first().click();
  await s.page.locator("#auth-nome").fill("Outra Ana");
  await s.page.locator("#auth-email").fill(EMAIL);
  await s.page.locator("#auth-senha").fill(PASSWORD);
  await s.page.locator("form").getByRole("button", { name: "Criar conta" }).click();
  await s.page.getByRole("alert").waitFor();
  ok("e-mail já cadastrado é recusado com mensagem clara", /Já existe uma conta/.test(await s.page.getByRole("alert").innerText()), await s.page.getByRole("alert").innerText());
  await s.context.close();

  // 6) visitante
  s = await newSession({ viewport: { width: 375, height: 812 } });
  await open(s.page);
  await s.page.screenshot({ path: "/tmp/shots/auth-mobile.png" });
  const overflow = await s.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  ok("tela de entrada sem overflow no celular (375px)", !overflow);
  await s.page.getByRole("button", { name: "Entrar como visitante" }).click();
  await studio(s.page).waitFor();
  ok("visitante entra no estúdio", await studio(s.page).isVisible());
  await s.page.reload({ waitUntil: "domcontentloaded" });
  await studio(s.page).waitFor();
  ok("visitante continua entrando depois de recarregar", await studio(s.page).isVisible());
  await openSettings(s.page);
  const dlg = await s.page.getByRole("dialog").innerText();
  ok("visitante vê 'visitante' e não vê 'Ativar digital'", /visitante/i.test(dlg) && !/Ativar digital/.test(dlg));

  // 7) a IA exige sessão: o pedido de um visitante chega à checagem da chave; sem cookie é recusado
  await closeSettings(s.page);
  await s.page.locator("nav").first().getByRole("button", { name: "IA Studio", exact: true }).click();
  const calls = [];
  s.page.on("request", (r) => { if (r.url().includes("/_serverFn/") && r.method() === "POST") calls.push({ url: r.url(), body: r.postData(), headers: r.headers() }); });
  await s.page.getByRole("button", { name: /Fala natural/ }).click();
  await s.page.waitForTimeout(2500);
  const asGuest = await s.page.locator("main").innerText();
  ok("visitante chega até a IA (sem chave: 'não está disponível')", /não está disponível|configurada/.test(asGuest), asGuest.slice(-120).replace(/\s+/g, " "));
  ok("capturou a chamada ao servidor", calls.length >= 1);
  if (calls.length) {
    const anon = await request.newContext();
    const res = await anon.post(calls[0].url, { data: calls[0].body, headers: { "content-type": calls[0].headers["content-type"] ?? "application/json", "x-tsr-serverfn": "true", origin: BASE } });
    const text = await res.text();
    ok("MESMA chamada sem cookie de sessão é recusada", /Entre ou continue como visitante/.test(text), text.slice(0, 140));
    await anon.dispose();
  }
  await s.context.close();

  // 8) digital/rosto (autenticador virtual com verificação de usuário)
  s = await newSession({ virtualAuthenticator: true });
  await open(s.page);
  await s.page.waitForTimeout(600);
  ok("com biometria disponível o botão fica habilitado", await s.page.getByRole("button", { name: /digital ou rosto/ }).isEnabled());
  await s.page.locator("#auth-email").fill(EMAIL);
  await s.page.locator("#auth-senha").fill(PASSWORD);
  await s.page.locator("form").getByRole("button", { name: "Entrar", exact: true }).click();
  await studio(s.page).waitFor();
  await openSettings(s.page);
  await s.page.getByRole("button", { name: "Ativar digital ou rosto" }).click();
  await s.page.getByRole("status").filter({ hasText: "Pronto" }).waitFor();
  ok("ativar digital/rosto registra a passkey", true);
  // A mensagem "Pronto" chega antes de a lista de passkeys voltar do servidor: espera o contador.
  ok("contador mostra 1 aparelho", await s.page.getByText(/ativado em 1 aparelho/).waitFor({ timeout: 8000 }).then(() => true, () => false));
  await s.page.getByRole("dialog").getByRole("button", { name: "Sair" }).click();
  await gate(s.page).waitFor();
  await s.page.getByRole("button", { name: /digital ou rosto/ }).click();
  await studio(s.page).waitFor();
  ok("entrar só com digital/rosto (sem digitar nada) abre o estúdio", await studio(s.page).isVisible());
  await openSettings(s.page);
  ok("…e é a MESMA conta", (await s.page.getByRole("dialog").innerText()).includes(EMAIL));
  await s.context.close();

  // 9) sem autenticador: botão desabilitado com explicação
  s = await newSession();
  await open(s.page);
  await s.page.waitForTimeout(600);
  ok("sem biometria no aparelho o botão fica desabilitado", await s.page.getByRole("button", { name: /digital ou rosto/ }).isDisabled());
  ok("…e explica por quê", /não oferece digital ou rosto/.test(await s.page.locator("main").innerText()));
  await s.context.close();

  // 10) Google (só se houver um servidor configurado)
  if (GOOGLE_BASE) {
    s = await newSession();
    await open(s.page, GOOGLE_BASE);
    const g = s.page.getByRole("button", { name: /Continuar com o Google/ });
    ok("Google aparece quando configurado", (await g.count()) === 1);
    let target = "";
    await s.page.route("https://accounts.google.com/**", (route) => { target = route.request().url(); return route.abort(); });
    await g.click();
    await s.page.waitForTimeout(2500);
    ok("clicar no Google redireciona para accounts.google.com com o client_id", /accounts\.google\.com/.test(target) && /client_id=teste-client-id/.test(target), target.slice(0, 110));
    ok("o redirect_uri aponta para o callback do próprio app", target.includes(encodeURIComponent(`${GOOGLE_BASE}/api/auth/callback/google`)) || target.includes("%2Fapi%2Fauth%2Fcallback%2Fgoogle"));
    await s.context.close();
    s = await newSession();
    await open(s.page, `${GOOGLE_BASE}/?error=account_not_linked`);
    await gate(s.page).waitFor();
    ok("erro do Google na URL vira mensagem e a URL é limpa", /conta com senha/.test(await s.page.getByRole("alert").innerText()) && !s.page.url().includes("error="));
    await s.context.close();
  }
} catch (error) {
  ok("EXECUÇÃO SEM EXCEÇÃO", false, String(error).split("\n")[0]);
}

await browser.close();
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? `  → ${r.detail}` : ""}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} verificações`);
process.exit(failed ? 1 : 0);
