/**
 * Captures ALL the system screens for the manual.
 *
 * Three surfaces in one script, because to the user they are one product:
 *   1. the app (tickets, visits, support, analytics);
 *   2. the workspace settings;
 *   3. god-mode (/god-mode), the instance panel.
 *
 * It also sweeps the visible text looking for English (a leftover from when the
 * UI was Portuguese; now it flags almost everything) and records JS errors,
 * 5xx responses and routes that fall to the 404: a capture run is the cheapest
 * way to find a broken screen.
 */
import { chromium } from "playwright";
import { writeFileSync } from "fs";

const BASE = process.env.BASE ?? "http://10.1.2.12";
const OUT = process.env.OUT ?? "/home/mateusseiboth/dev/plane/docs/manual/img";
const WS = process.env.WS ?? "quality";
const EMAIL = process.env.EMAIL ?? "mateus@qualitysistemas.com.br";
const SENHA = process.env.SENHA ?? "teste";

const problemas = [];
const capturas = [];
const ingles = new Map();

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1680, height: 1050 }, locale: "en-US" });
const page = await ctx.newPage();
page.on("pageerror", (e) => problemas.push({ tipo: "js", url: page.url(), msg: String(e).slice(0, 150) }));
page.on("response", (r) => {
  if (r.status() >= 500) problemas.push({ tipo: "http", url: r.url().replace(BASE, ""), msg: `HTTP ${r.status()}` });
});

/**
 * Sweeps all visible text looking for English.
 *
 * The criterion is linguistic (an English function word in a phrase without
 * accents) and not a fixed list of terms, which is what let "All work items"
 * slip through right in the listing header.
 */
const varrerIngles = async (tela) => {
  const achados = await page
    .evaluate(() => {
      const FUNCIONAIS =
        /\b(the|and|of|for|with|your|you|are|is|was|were|will|would|should|could|from|this|that|these|those|there|here|when|where|what|which|who|how|any|all|some|none|more|less|new|add|create|edit|delete|remove|update|save|cancel|close|open|search|filter|sort|group|view|show|hide|select|choose|click|press|enter|back|next|previous|done|loading|error|success|failed|warning|settings|profile|account|sign|log|out|up|down|please|try|again|not|yes|its|has|have|had|does|did|can|may|must|about|into|over|under|before|after|between|during|without|within|only|just|also|than|then|too|very|much|many|few|other|another|same|different|first|last|now|today|yesterday|tomorrow|week|month|year|day|time|date|name|title|description|type|status|state|priority|label|member|team|project|issue|item|work|task|board|list|table|card|page|file|link|image|comment|message|notification|invite|email|password|user|admin|owner|guest|role|permission|backlog|unstarted|started|completed|cancelled|canceled|triage|assignee|due|draft)\b/i;
      const RUIDO = /^(ok|status|link|site|e-?mail|kanban|log|logs|token|web|app|chat|sla|id|url|api|pdf|csv|zip|png|jpg|smtp|oauth)$/i;

      const vistos = new Set();
      const suspeitos = [];
      const andador = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let no = andador.nextNode(); no; no = andador.nextNode()) {
        const pai = no.parentElement;
        if (!pai || pai.closest("script,style,noscript")) continue;
        if (!pai.offsetParent && pai.tagName !== "BODY") continue;
        const texto = (no.textContent || "").trim().replace(/\s+/g, " ");
        if (texto.length < 3 || texto.length > 120) continue;
        if (RUIDO.test(texto)) continue;
        if (!/[a-z]/i.test(texto)) continue;
        if (/[áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇ]/.test(texto)) continue;
        if (!FUNCIONAIS.test(texto)) continue;
        if (vistos.has(texto)) continue;
        vistos.add(texto);
        suspeitos.push(texto);
      }
      return suspeitos;
    })
    .catch(() => []);
  for (const frase of achados) {
    if (!ingles.has(frase)) ingles.set(frase, []);
    if (!ingles.get(frase).includes(tela)) ingles.get(frase).push(tela);
  }
};

const shot = async (nome, descricao, espera = 3500) => {
  await page.waitForTimeout(espera);
  await page.screenshot({ path: `${OUT}/${nome}.png` });
  capturas.push({ arquivo: `${nome}.png`, descricao, url: page.url().replace(BASE, "") });
  await varrerIngles(nome);
  console.log(`  📸 ${nome.padEnd(34)} ${page.url().replace(BASE, "")}`);
};

const ir = async (caminho, nome, descricao, espera) => {
  try {
    await page.goto(`${BASE}${caminho}`, { waitUntil: "domcontentloaded", timeout: 45000 });
    await shot(nome, descricao, espera);
    const corpo = await page.evaluate(() => document.body.innerText.slice(0, 400));
    if (/ERROR\s*404|404|page not found|could not be found/i.test(corpo)) problemas.push({ tipo: "rota404", url: caminho, msg: nome });
  } catch (e) {
    problemas.push({ tipo: "nav", url: caminho, msg: String(e).slice(0, 120) });
    console.log(`  ⚠️  ${caminho}`);
  }
};

/** Filters are saved per user: without clearing them, the capture comes out filtered. */
async function limparFiltros(p) {
  for (const nome of [/^clear all filters$/i, /^clear all$/i]) {
    const botao = p.getByRole("button", { name: nome }).first();
    if (await botao.count()) {
      await botao.click().catch(() => {});
      await p.waitForTimeout(3000);
    }
  }
  for (const rot of [/^my work items$/i, /^opened by me$/i]) {
    const b = p.getByRole("button", { name: rot }).first();
    if ((await b.count()) && (await b.getAttribute("aria-pressed")) === "true") {
      await b.click();
      await p.waitForTimeout(2500);
    }
  }
}

/** The layout is also saved: without pinning it, it inherits the one from the previous run. */
async function usarLayout(p, chave) {
  const botao = p.locator(`button[data-layout="${chave}"]`).first();
  if (await botao.count()) {
    await botao.click();
    await p.waitForTimeout(5000);
  }
}

// ── 1. Sign-in ──────────────────────────────────────────────────────────────
console.log("\n── sign-in ──");
await page.goto(`${BASE}/`, { waitUntil: "networkidle", timeout: 60000 });
await shot("01-login", "Sign-in screen: enter the corporate e-mail");
await page.fill('input[type="email"]', EMAIL);
await page.keyboard.press("Enter");
await shot("02-login-senha", "Second step: the account password", 2500);
await page.fill('input[type="password"]', SENHA);
await page.keyboard.press("Enter");
await shot("03-inicio", "Home page: today's indicators and your queue", 10000);

// ── 2. Workspace navigation ──────────────────────────────────────
console.log("\n── workspace ──");
await ir(`/${WS}/projects/`, "04-projetos", "List of systems (each system is a project)");
await ir(`/${WS}/workspace-views/all-issues/`, "05-visoes-globais", "Global view: tickets from all systems", 7000);
await ir(`/${WS}/global-intake/`, "06-solicitacoes", "Requests awaiting triage");
await ir(`/${WS}/visits/`, "07-visitas", "Technical visits");
await ir(`/${WS}/analytics/overview/`, "08-analytics", "Analytics: workspace overview", 8000);
await ir(`/${WS}/analytics/work-items/`, "08b-analytics-chamados", "Analytics: tickets tab", 8000);
await ir(`/${WS}/notifications/`, "09-notificacoes", "Notification center");
await ir(`/${WS}/drafts/`, "10-rascunhos", "Drafts");
await ir(`/${WS}/stickies/`, "11-notas", "Stickies");
await ir(`/${WS}/reports/`, "13-relatorios", "Management reports");
await ir(`/${WS}/plugins/`, "14-plugins", "Plugin store");
await ir(`/${WS}/developers/widgets`, "15-widgets-dev", "Widgets: documentation for developers");
await ir(`/${WS}/projects/archives`, "16-projetos-arquivados", "Archived systems");

// ── 3. Support (chat) ───────────────────────────────────────────────────
console.log("\n── support ──");
await ir(`/${WS}/chat/`, "12-atendimento", "Support: conversation queues", 9000);
// Opens the first conversation to show the message panel. The list item is
// neither a button nor a link: it is a clickable div identified by the protocol (#...).
try {
  const conversa = page.locator("div").filter({ hasText: /^#\d{8}-\d{4}$/ }).first();
  const alvo = (await conversa.count()) ? conversa : page.getByText(/#20\d{6}-\d{4}/).first();
  if (await alvo.count()) {
    await alvo.click();
    await shot("12b-atendimento-conversa", "Support: open conversation, with history and reply box", 6000);
  } else {
    problemas.push({ tipo: "ui", url: "chat", msg: "no conversation to open" });
  }
} catch (e) {
  problemas.push({ tipo: "ui", url: "chat", msg: `open conversation: ${String(e).slice(0, 100)}` });
}

// ── 4. Inside a system ─────────────────────────────────────────────────
console.log("\n── system ──");
const proj = await page.evaluate(async () => {
  const r = await fetch("/api/workspaces/quality/projects/", { credentials: "include" });
  const j = await r.json();
  const p = (Array.isArray(j) ? j : []).find((x) => x.name?.includes("Contabil")) ?? j[0];
  return p ? { id: p.id, name: p.name } : null;
});
console.log("  project:", proj?.name);

if (proj) {
  const raiz = `/${WS}/projects/${proj.id}`;
  await page.goto(`${BASE}${raiz}/issues`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(7000);
  await limparFiltros(page);
  await usarLayout(page, "list");
  await ir(`${raiz}/issues`, "20-chamados-lista", `Tickets of the ${proj.name} system, as a list`, 6000);

  // Filter bar and templates by department.
  try {
    const funil = page.locator('button:has(svg.lucide-list-filter), button[aria-label*="filter" i]').first();
    if (await funil.count()) {
      await funil.click();
      await shot("21-filtros", "Filter bar: choose the field, the operator and the value", 1800);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(800);
    }
    const modelos = page.getByRole("button", { name: /templates/i }).first();
    if (await modelos.count()) {
      await modelos.click();
      await shot("22-filtros-modelos", "Ready-made filter templates by department", 1500);
      const opcao = page.getByText(/^Triage$/).first();
      if (await opcao.count()) {
        await opcao.click();
        await shot("23-filtro-aplicado", "Template applied: only tickets in Triage", 4000);
      }
    }
    await limparFiltros(page);
  } catch (e) {
    problemas.push({ tipo: "ui", url: "filtros", msg: String(e).slice(0, 120) });
  }

  // Person shortcuts.
  const meus = page.getByRole("button", { name: /^my work items$/i }).first();
  if (await meus.count()) {
    await meus.click();
    await page.mouse.move(800, 600);
    await shot("21b-meus-chamados", 'Interruptor "Meus chamados" ligado', 5000);
    await meus.click();
    await page.waitForTimeout(2500);
  }
  const abertos = page.getByRole("button", { name: /^opened by me$/i }).first();
  if (await abertos.count()) {
    await abertos.click();
    await page.mouse.move(800, 600);
    await shot("21c-abertos-por-mim", 'Interruptor "Abertos por mim" ligado', 5000);
    await abertos.click();
    await page.waitForTimeout(2500);
  }

  await ir(`${raiz}/cycles`, "25-ciclos", "System cycles");
  await ir(`${raiz}/modules`, "26-modulos", "System modules");
  await ir(`${raiz}/intake`, "27-triagem-projeto", "System requests");
  await ir(`${raiz}/pages`, "30-paginas", "System pages");
  await ir(`${raiz}/views`, "30b-visualizacoes", "Saved views of the system");
  await ir(`${raiz}/archives/issues`, "30c-arquivados", "Archived tickets");

  // Detail of an open ticket (it has an assignee, a description and a conversation).
  const issue = await page.evaluate(async (pid) => {
    const r = await fetch(`/api/workspaces/quality/projects/${pid}/issues/?cursor=20:0:0`, { credentials: "include" });
    const j = await r.json();
    return (j.results ?? []).find((i) => i.description_html && i.description_html !== "<p></p>")?.id ?? j.results?.[0]?.id;
  }, proj.id);
  if (issue) {
    await ir(`${raiz}/issues/${issue}`, "34-chamado-detalhe", "Ticket detail: properties, description and conversation", 7000);
  }

  // System settings.
  console.log("\n── system settings ──");
  for (const [rota, nome, desc] of [
    ["", "31-config-projeto", "General system settings"],
    ["/members", "33-config-membros-projeto", "System members and their roles"],
    ["/states", "32-config-etapas", "Workflow states"],
    ["/labels", "32b-config-etiquetas", "System labels"],
    ["/estimates", "32c-config-estimativas", "Estimates"],
    ["/automations", "32d-config-automacoes", "Automations"],
    ["/features/cycles", "32e-config-funcionalidades", "Features enabled in the system"],
  ])
    await ir(`/${WS}/settings/projects/${proj.id}${rota}`, nome, desc);
}

// ── 5. Workspace settings ──────────────────────────────────
console.log("\n── workspace settings ──");
for (const [rota, nome, desc] of [
  ["settings/", "40-config-geral", "General workspace settings"],
  ["settings/members/", "41-config-membros", "Members and roles"],
  ["settings/roles/", "42-config-funcoes", "Roles: permissions by subject and state transitions"],
  ["settings/entities/", "43-config-entidades", "Entities (served clients)"],
  ["settings/auditoria/", "44-config-auditoria", "Audit trail (LGPD)"],
  ["settings/print/", "45-config-impressao", "Printing: logo, header and footer"],
  ["settings/chat/", "46-config-chat", "Support: WhatsApp connection and queues"],
  ["settings/sla/", "47-config-sla", "SLA: due date per label and adjustment by priority"],
  ["settings/storage/", "48-config-armazenamento", "Attachment storage"],
  ["settings/exports/", "49-config-exportacoes", "Exports"],
  ["settings/webhooks/", "50-config-webhooks", "Webhooks"],
  ["settings/ai/", "50b-config-ia", "AI providers"],
  ["settings/integrations-custom/", "50c-config-integracoes", "Custom integrations"],
  ["settings/projects/", "50d-config-sistemas", "Workspace systems"],
])
  await ir(`/${WS}/${rota}`, nome, desc);

// ── 5b. Support dashboard and configuration ────────────────────────────────
// The tabs (Messages, Menu, Queues, Flows, Hours, WhatsApp) are NOT in
// /settings/chat: that screen only switches the plugin on and stores the URLs. The
// real panel opens from the "More actions" menu inside the Support screen itself.
console.log("\n── support configuration ──");
await page.goto(`${BASE}/${WS}/chat/`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(9000);

const painel = page.getByText("Service dashboard", { exact: true }).first();
if (await painel.count()) {
  await painel.click();
  await shot("12c-atendimento-painel", "Support: dashboard with today's numbers", 6000);
  const voltar = page.getByRole("button", { name: /^back$/i }).first();
  if (await voltar.count()) await voltar.click();
  await page.waitForTimeout(2500);
}

const engrenagem = page.getByText("Chat settings", { exact: true }).first();
if (await engrenagem.count()) {
  await engrenagem.click();
  await page.waitForTimeout(3500);
  for (const [rotulo, nome, desc] of [
    ["Messages", "46a-chat-mensagens", "Support: automatic bot texts"],
    ["Menu", "46b-chat-menu", "Support: menu options and the queue of each one"],
    ["Queues", "46c-chat-filas", "Support: queues and their agents"],
    ["Flows", "46d-chat-fluxos", "Support: conversation flows"],
    ["Hours", "46e-chat-horarios", "Support: business hours"],
    ["WhatsApp (Z-API)", "46f-chat-whatsapp", "Support: WhatsApp connection"],
  ]) {
    const aba = page.getByRole("button", { name: rotulo, exact: true }).first();
    if (await aba.count()) {
      await aba.click();
      await shot(nome, desc, 2500);
    } else {
      problemas.push({ tipo: "ui", url: "chat/config", msg: `tab ${rotulo} not found` });
    }
  }
} else {
  problemas.push({ tipo: "ui", url: "chat", msg: "settings menu item not found" });
}

// ── 5c. Modals and text editor ────────────────────────────────────────────
console.log("\n── modals and editor ──");
if (proj) {
  await page.goto(`${BASE}/${WS}/projects/${proj.id}/issues`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(6000);

  const novoChamado = page.getByRole("button", { name: /add work item/i }).first();
  if (await novoChamado.count()) {
    await novoChamado.click();
    await shot("70-modal-novo-chamado", "New ticket modal", 3500);

    // The description editor concentrates the formatting and attachment features.
    const editor = page.locator("[contenteditable='true']").first();
    if (await editor.count()) {
      await editor.click();
      await editor.type("Steps to reproduce:");
      await page.keyboard.press("Enter");
      await shot("71-editor-texto", "Description editor: formatting toolbar", 2000);
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1200);
    // The system asks whether to save as a draft when closing with content.
    const descartar = page.getByRole("button", { name: /discard/i }).first();
    if (await descartar.count()) await descartar.click();
    await page.waitForTimeout(1500);
  }

  await page.goto(`${BASE}/${WS}/projects/${proj.id}/intake`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(6000);
  const novaSolicitacao = page.getByRole("button", { name: /add work item|new request/i }).first();
  if (await novaSolicitacao.count()) {
    await novaSolicitacao.click();
    await shot("72-modal-nova-solicitacao", "New request modal", 3500);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1000);
    const descartar2 = page.getByRole("button", { name: /discard/i }).first();
    if (await descartar2.count()) await descartar2.click();
  }
}

// ── 5d. Technical visit ──────────────────────────────────────────────────────
console.log("\n── visits ──");
await page.goto(`${BASE}/${WS}/visits/`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(6000);
const visita = await page.evaluate(async () => {
  const r = await fetch("/api/workspaces/quality/technical-visits/?cursor=1:0:0", { credentials: "include" });
  const j = await r.json().catch(() => null);
  const lista = Array.isArray(j) ? j : (j?.results ?? []);
  return lista[0]?.id ?? null;
});
if (visita) await ir(`/${WS}/visits/${visita}`, "07b-visita-detalhe", "Technical visit detail", 6000);
const novaVisita = page.getByRole("button", { name: /new visit|add visit/i }).first();
if (await novaVisita.count()) {
  await page.goto(`${BASE}/${WS}/visits/`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(5000);
  await page.getByRole("button", { name: /new visit|add visit/i }).first().click();
  await shot("07c-visita-nova", "New technical visit form", 3500);
  await page.keyboard.press("Escape");
}

// ── 6. Profile ───────────────────────────────────────────────────────────────
console.log("\n── profile ──");
for (const [rota, nome, desc] of [
  ["general", "51-perfil", "Profile: name, avatar and time zone"],
  ["security", "51b-perfil-seguranca", "Profile: password and security"],
  ["notifications", "51c-perfil-notificacoes", "Profile: notification preferences"],
  ["preferences", "51d-perfil-preferencias", "Profile: theme and language"],
  ["api-tokens", "51e-perfil-tokens", "Profile: API tokens"],
])
  await ir(`/settings/profile/${rota}/`, nome, desc);

// ── 7. God-mode ─────────────────────────────────────────────────────────────
// The instance panel has its OWN login (the app cookie is not valid there) and is
// served at /god-mode/. If it opens blank, the admin build was made without
// VITE_ADMIN_BASE_PATH and the assets are being requested from the root.
console.log("\n── god-mode ──");
await ir("/god-mode/", "59-god-login", "God-mode: instance panel sign-in", 5000);
// The form only appears when there is no active administrator session; with the
// app session already open the panel loads directly.
const campoEmail = page.locator('input[name="email"], input[type="email"]').first();
if (await campoEmail.count()) {
  await campoEmail.fill(EMAIL);
  await page.locator('input[name="password"], input[type="password"]').first().fill(SENHA);
  await page.locator('button[type="submit"], form button').first().click();
  await page.waitForTimeout(7000);
}
for (const [rota, nome, desc] of [
  ["general", "60-god-geral", "God-mode: instance identification and telemetry"],
  ["workspace", "61-god-workspaces", "God-mode: instance workspaces"],
  ["email", "62-god-email", "God-mode: e-mail server (SMTP)"],
  ["authentication", "63-god-autenticacao", "God-mode: ways to sign in to the system"],
  ["ai", "64-god-ia", "God-mode: AI key"],
  ["image", "65-god-imagens", "God-mode: cover image library"],
])
  await ir(`/god-mode/${rota}/`, nome, desc, 5000);

// ── Result ───────────────────────────────────────────────────────────────
const problemasIngles = [...ingles.entries()].map(([frase, telas]) => ({ frase, telas }));
writeFileSync(`${OUT}/../capturas.json`, JSON.stringify({ capturas, problemas, ingles: problemasIngles }, null, 2));
console.log(`\n${capturas.length} captures, ${problemas.length} events, ${problemasIngles.length} suspicious phrases`);
const vistos = new Set();
problemas.forEach((p) => {
  const k = p.tipo + p.msg.slice(0, 50);
  if (!vistos.has(k)) {
    vistos.add(k);
    console.log(`  ⚠️  [${p.tipo}] ${p.url} :: ${p.msg.slice(0, 120)}`);
  }
});
await browser.close();
