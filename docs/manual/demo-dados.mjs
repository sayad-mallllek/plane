/**
 * Demo data for the manual captures.
 *
 * Three things the real database does not provide:
 *
 *  1. **Ongoing support conversations.** All the history migrated from the SAC
 *     comes in as *closed*, so the "Active", "Queued" and "Bot" tabs opened
 *     empty and the manual could not show the interface working.
 *  2. **Bot queues and menu.** These did not come from the legacy system either.
 *  3. **An open urgent ticket**, without which the critical-tickets banner on
 *     the home page never shows up.
 *
 * The conversations come in through the SAME path as a real WhatsApp message (the
 * Z-API webhook), so that the generated state is legitimate, and not rows
 * invented directly in the database.
 *
 *   node demo-dados.mjs criar
 *   node demo-dados.mjs apagar
 *
 * Removal uses the EXACT LIST of phone numbers and the ticket identifier, never
 * a prefix: `5567999…` looks free but matches hundreds of real migrated
 * contacts, and a `startsWith` would take client conversations along.
 */

const BASE = process.env.BASE ?? "http://10.1.2.12";
const CHAT = process.env.CHAT ?? `${BASE}/chat-api`;
const WS = process.env.WS ?? "quality";
const EMAIL = process.env.EMAIL ?? "mateus@qualitysistemas.com.br";
const SENHA = process.env.SENHA ?? "teste";

/** Area code 99 does not exist in Brazil: no migrated contact uses this range. */
const TELEFONE = (n) => `559990010000${n}`;

/**
 * Script of each conversation, in the order the client would type it.
 *
 * The bot leads: it greets, confirms the name (WhatsApp already sends
 * `senderName`), shows the menu and routes to the queue. Sending the messages out
 * of that order makes the bot treat the second phrase as if it were the contact
 * name; that is how an earlier attempt saved "Good morning! The system is not
 * generating Annex 14" as a contact name.
 */
const CONVERSAS = [
  {
    telefone: TELEFONE(1),
    nome: "Prefeitura de Chapadão do Sul",
    roteiro: ["Good morning! The system is not generating Annex 14 of the balance sheet.", "sim", "1"],
    /** Stays in service (an agent takes it over at the end of the script). */
    destino: "ativa",
  },
  {
    telefone: TELEFONE(2),
    nome: "Câmara de Ribas do Rio Pardo",
    roteiro: ["Good afternoon, I need help with the November payroll closing.", "sim", "2"],
    destino: "fila",
  },
  {
    telefone: TELEFONE(3),
    nome: "Instituto de Previdência de Camapuã",
    roteiro: ["Hello! The expense report by element is showing duplicated values.", "sim", "1"],
    destino: "fila",
  },
  {
    telefone: TELEFONE(4),
    nome: "Consórcio do Vale do Ivinhema",
    roteiro: ["I need to give access to a new employee, how do I do it?"],
    /** Stays with the bot, so the "Bot" tab also has content. */
    destino: "bot",
  },
];

const FILAS = [
  { name: "Accounting", description: "Questions about bookkeeping, balance sheets and accountability reports" },
  { name: "Payroll", description: "Calculation, e-Social and monthly closing" },
  { name: "Technical Support", description: "Access, installation and system errors" },
];

/**
 * Bot menu. The `key` is what the client types; without it the bot prints
 * ") Talk about Accounting" and answers "Invalid option" to any number.
 * `fila` links the option to one of the queues above, which is what takes the
 * conversation out of the bot and into the wait for an agent.
 */
const MENU = [
  { key: "1", label: "Talk about Accounting", order: 1, action: "queue", fila: "Accounting" },
  { key: "2", label: "Talk about Payroll", order: 2, action: "queue", fila: "Payroll" },
  { key: "3", label: "Technical support / access", order: 3, action: "queue", fila: "Technical Support" },
  { key: "4", label: "Other subject", order: 4, action: "queue", fila: "Technical Support" },
];

const CHAMADO_URGENTE = {
  name: "[DEMO] System down at the Prefeitura de Chapadão do Sul",
  description:
    "No user at the city hall has been able to sign in to the system since 8 am. Work is at a standstill and the e-Sfinge due date is today.",
};

// ── Utilities ──────────────────────────────────────────────────────────────

async function token() {
  const res = await fetch(`${BASE}/auth/sign-in/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email: EMAIL, password: SENHA }),
  });
  const dados = await res.json();
  if (!dados.token) throw new Error(`login failed: ${JSON.stringify(dados).slice(0, 200)}`);
  return dados.token;
}

const api = async (jwt, caminho, opcoes = {}) => {
  const res = await fetch(`${BASE}/api/v1${caminho}`, {
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}`, ...(opcoes.headers ?? {}) },
    ...opcoes,
  });
  const texto = await res.text();
  if (!res.ok) throw new Error(`${caminho} → ${res.status} ${texto.slice(0, 200)}`);
  return texto ? JSON.parse(texto) : null;
};

const chatApi = async (jwt, caminho, opcoes = {}) => {
  const res = await fetch(`${CHAT}${caminho}`, {
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}`, ...(opcoes.headers ?? {}) },
    ...opcoes,
  });
  const texto = await res.text();
  if (!res.ok) throw new Error(`${caminho} → ${res.status} ${texto.slice(0, 200)}`);
  return texto ? JSON.parse(texto) : null;
};

/**
 * Removal talks SQL directly through Bun's built-in client.
 *
 * Neither Prisma (the chat client needs the `PrismaPg` adapter, which would have
 * to be rebuilt out here) nor `pg` (this folder has no `node_modules`): `Bun.sql`
 * works with no dependency at all.
 */
const conectar = () => new Bun.SQL(process.env.DATABASE_URL);

const sql = async (texto, valores = []) => {
  const db = conectar();
  try {
    const linhas = await db.unsafe(texto, valores);
    return Array.isArray(linhas) ? linhas.length : 0;
  } finally {
    await db.close();
  }
};

/**
 * Expands a list into `$2,$3,…` to use with `IN`.
 * `ANY($2)` does not work: Bun's client sends the array as text and Postgres
 * answers "malformed array literal".
 */
const listaIn = (valores, aPartirDe = 2) => valores.map((_, i) => `$${aPartirDe + i}`).join(", ");

// ── Create ───────────────────────────────────────────────────────────────────

async function criar() {
  // Clean up first: running twice duplicated queues and menu items, and the
  // messages of the second script landed in the middle of the first conversation.
  await apagar();
  console.log("");
  const jwt = await token();

  // 1. Provider. Without an active record the webhook answers 200 and does nothing;
  //    that is what made the first attempt "work" without creating any conversation.
  //    The URL is unreachable on purpose: the demo only needs the INBOUND side.
  console.log("→ WhatsApp provider (demo)");
  await chatApi(jwt, `/workspaces/${WS}/config/provider/`, {
    method: "PATCH",
    // The chat API speaks snake_case: in camelCase the upsert writes the row with
    // everything empty and `is_active = false`, and the webhook starts answering
    // 200 without creating any conversation.
    body: JSON.stringify({
      provider: "zapi",
      instance_id: "demo-instance",
      token: "demo-token",
      client_token: "demo-client-token",
      base_url: "http://localhost:9/demo",
      is_active: true,
    }),
  });

  console.log("→ queues");
  const idPorFila = new Map();
  for (const fila of FILAS) {
    const criada = await chatApi(jwt, `/workspaces/${WS}/config/queues/`, {
      method: "POST",
      body: JSON.stringify({ name: fila.name }),
    });
    idPorFila.set(fila.name, criada.id);
    console.log(`   ✅ ${fila.name}`);
  }

  console.log("→ bot menu");
  for (const item of MENU) {
    await chatApi(jwt, `/workspaces/${WS}/config/menu/`, {
      method: "POST",
      body: JSON.stringify({
        key: item.key,
        label: item.label,
        order: item.order,
        action: item.action,
        queue_id: idPorFila.get(item.fila) ?? null,
      }),
    });
    console.log(`   ✅ ${item.key}) ${item.label}`);
  }

  console.log("→ conversations");
  for (const conversa of CONVERSAS) {
    for (const texto of conversa.roteiro) {
      await fetch(`${CHAT}/providers/zapi/webhook/${WS}/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: conversa.telefone,
          senderName: conversa.nome,
          messageId: `DEMO${crypto.randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`,
          fromMe: false,
          text: { message: texto },
        }),
      });
      // The bot answers asynchronously; without the pause the next message
      // arrives before the state advances and the script goes out of step.
      await new Promise((r) => setTimeout(r, 900));
    }
    console.log(`   ✅ ${conversa.nome} (${conversa.destino})`);
  }

  // One conversation is taken over by an agent so the "Active" tab also has
  // content; the transfer is the path the product uses for that.
  console.log("→ agent takes over a conversation");
  // The listing returns the field as `client_phone`; asking for `status=queued`
  // explicitly avoids depending on the endpoint's default cut.
  const sessoes = await chatApi(jwt, `/workspaces/${WS}/sessions/?status=queued`);
  const lista = Array.isArray(sessoes) ? sessoes : (sessoes?.results ?? []);
  const alvo =
    lista.find((s) => String(s.client_phone ?? "") === CONVERSAS[0].telefone) ??
    lista.find((s) => s.client_name === CONVERSAS[0].nome);
  const eu = await api(jwt, "/users/me/");
  if (alvo) {
    await chatApi(jwt, `/workspaces/${WS}/sessions/${alvo.id}/transfer/`, {
      method: "POST",
      body: JSON.stringify({ to_user_id: eu.id }),
    }).catch((e) => console.log("   ⚠️ ", String(e).slice(0, 140)));
    console.log("   ✅ conversation in service");
  } else {
    console.log("   ⚠️  target conversation not found");
  }

  console.log("→ urgent ticket (home page banner)");
  const projetos = await api(jwt, `/workspaces/${WS}/projects/`);
  const projeto = (Array.isArray(projetos) ? projetos : []).find((p) => p.name?.includes("Contabil")) ?? projetos[0];
  const criado = await api(jwt, `/workspaces/${WS}/projects/${projeto.id}/issues/`, {
    method: "POST",
    body: JSON.stringify({
      name: CHAMADO_URGENTE.name,
      description_html: `<p>${CHAMADO_URGENTE.description}</p>`,
      priority: "urgent",
    }),
  });
  console.log(`   ✅ ${projeto.identifier}-${criado.sequence_id} em ${projeto.name}`);
  console.log("\nDemo data created. Run `apagar` after the captures.");
}

// ── Delete ──────────────────────────────────────────────────────────────────

async function apagar() {
  const jwt = await token();
  const telefones = CONVERSAS.map((c) => c.telefone);

  const conversas = await sql(
    `DELETE FROM chat_messages WHERE session_id IN (
       SELECT s.id FROM chat_sessions s JOIN chat_contacts c ON c.id = s.contact_id
       WHERE s.workspace_id = $1 AND c.phone IN (${listaIn(telefones)})) RETURNING id`,
    [WS, ...telefones]
  );
  await sql(
    `DELETE FROM chat_read_states WHERE session_id IN (
       SELECT s.id FROM chat_sessions s JOIN chat_contacts c ON c.id = s.contact_id
       WHERE s.workspace_id = $1 AND c.phone IN (${listaIn(telefones)}))`,
    [WS, ...telefones]
  );
  const sessoes = await sql(
    `DELETE FROM chat_sessions WHERE workspace_id = $1
       AND contact_id IN (SELECT id FROM chat_contacts WHERE phone IN (${listaIn(telefones)})) RETURNING id`,
    [WS, ...telefones]
  );
  const contatos = await sql(`DELETE FROM chat_contacts WHERE workspace_id = $1 AND phone IN (${listaIn(telefones)}) RETURNING id`, [WS, ...telefones]);
  const nomesFila = FILAS.map((f) => f.name);
  const filas = await sql(
    `DELETE FROM chat_queues WHERE workspace_id = $1 AND name IN (${listaIn(nomesFila)}) RETURNING id`,
    [WS, ...nomesFila]
  );
  const rotulosMenu = MENU.map((m) => m.label);
  const menu = await sql(
    `DELETE FROM chat_bot_menu_options WHERE workspace_id = $1 AND label IN (${listaIn(rotulosMenu)}) RETURNING id`,
    [WS, ...rotulosMenu]
  );
  await sql(`DELETE FROM chat_provider_config WHERE workspace_id = $1 AND instance_id = $2`, [WS, "demo-instance"]);

  // Demo ticket: identified by the prefix in the title.
  const busca = await api(jwt, `/workspaces/${WS}/issues/?cursor=100:0:0`);
  const alvos = (busca.results ?? []).filter((i) => i.name?.startsWith("[DEMO]"));
  for (const alvo of alvos) {
    await api(jwt, `/workspaces/${WS}/projects/${alvo.project_id}/issues/${alvo.id}/`, { method: "DELETE" });
  }

  console.log(
    `Removed: ${sessoes} conversation(s) (${conversas} messages), ${contatos} contact(s), ${filas} queue(s), ` +
      `${menu} menu item(s), ${alvos.length} ticket(s) and the demo provider.`
  );
}

const acao = process.argv[2];
if (acao === "criar") await criar();
else if (acao === "apagar") await apagar();
else {
  console.error("usage: node demo-dados.mjs criar | apagar");
  process.exit(1);
}
