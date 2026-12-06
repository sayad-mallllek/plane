/**
 * "Improve with AI" — who improves the text, and how.
 *
 * The button exists in the comment box and in the ticket description. It had a
 * single path: the provider registered by the workspace (`AiProvider`). Whoever
 * never registered one saw the message "No AI provider configured" and the
 * button was useless — even though Avião already talked to an AI that understands
 * requirements gathering.
 *
 * Now there are two paths, chosen **in this order**:
 *
 *  1. **The workspace `AiProvider`** — whoever registered a large model keeps
 *     it, with the same prompt as always. Nothing changes for existing users.
 *  2. **Requirements AI** (`@modules/ia-requisitos`) — the swappable provider of the
 *     contract. Here the Class 18-3 methodology does not go in the prompt: the service
 *     itself knows how to improve text as a requirement, so only the
 *     text and the ticket context leave from here.
 *  3. Neither: the route goes back to saying that no provider is configured.
 *
 * Each path is a strategy in the `ESTRATEGIAS` list; the first one that accepts the
 * request wins. Adding a third source is one function and one line in the list
 * — the route knows none of them.
 */

import prisma from "@db";
import {chatComplete, hostDoProvedor, type ChatMsg} from "@modules/ai/cliente-de-chat";
import {configIaRequisitos} from "@modules/ia-requisitos/config";
import {configDoEspaco} from "@modules/ia-requisitos/configuracao-do-espaco";
import {montarContexto, type ContextoInformado} from "@modules/ia-requisitos/contexto";
import {criarProvedor} from "@modules/ia-requisitos/provedores";
import {
  semAvisos,
  type AceitacaoDaMelhoria,
  type AvisosDaMelhoria,
  type CampoMelhoria,
  type ContextoIa,
} from "@modules/ia-requisitos/tipos";

/** What the screen sends in `context` — everything optional, nothing guaranteed. */
export type ContextoDaTela = {
  issue_title?: unknown;
  project_name?: unknown;
  status?: unknown;
  /** Database key (`urgent`) or the already translated label (`Urgent`). */
  priority?: unknown;
  /** The ticket due date, when the screen knows it. */
  target_date?: unknown;
  assignees?: unknown;
  previous_comments?: unknown;
};

export type PedidoDeMelhoria = {
  workspaceId: string;
  campo: CampoMelhoria;
  /** The HTML that came from the editor, as it came. */
  html: string;
  daTela: ContextoDaTela;
  /** Only when the screen knows — today the button sends only the text. */
  projectId: string | null;
  issueId: string | null;
};

/**
 * The AI proposal, ready for the diff screen.
 *
 * `html` is `""` when the service delivered nothing useful. Nothing here judges the
 * proposal: `mudou`, `avisos` and `aceitacao` are what the service said, and the
 * decision to apply it or not belongs to whoever wrote the text.
 */
export type PropostaDeMelhoria = {
  html: string;
  mudou: boolean;
  avisos: AvisosDaMelhoria;
  aceitacao: AceitacaoDaMelhoria | null;
  /** Why there was no proposal, when the service can say. Empty when there was one. */
  detail: string;
};

/**
 * Who will improve the text, already chosen.
 *
 * A network exception keeps bubbling up: whoever clicked is waiting and deserves to know
 * the AI failed, instead of seeing the text untouched and a success notice.
 */
export type Melhorador = {
  /** What goes to the LGPD trail: where it came from, where it went and how much. */
  trilha: Record<string, unknown>;
  melhorar: () => Promise<PropostaDeMelhoria>;
};

type EstrategiaDeMelhoria = (pedido: PedidoDeMelhoria) => Promise<Melhorador | null>;

// ── The text that goes out and the text that comes back ──────────────────────

function comoTexto(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

function listaDeTexto(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  return valor.filter((i): i is string => typeof i === "string" && Boolean(i.trim()));
}

function semHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The editor only understands HTML. A model that answered plain text becomes paragraphs —
 * it is the same conversion the route did before there was more than one path.
 */
export function emHtml(texto: string): string {
  const limpo = texto.trim();
  if (limpo.startsWith("<")) return limpo;
  return (
    limpo
      .split(/\n{2,}/)
      .map((p) => `<p>${p.replace(/\n/g, "<br>").trim()}</p>`)
      .filter((p) => p !== "<p></p>")
      .join("") || "<p></p>"
  );
}

/**
 * Was there a proposal? Only whoever speaks the contract answers that on its own; for
 * the others what remains is comparing with what the person wrote — returning the same
 * text is not having improved anything.
 */
function mudouDe(proposta: string, original: string): boolean {
  return Boolean(proposta.trim()) && proposta.trim() !== original.trim();
}

// ── Path 1: the provider registered by the workspace ─────────────────────────

// ~4 chars/token; keep the whole request within ~4k tokens.
const CHARS_PER_TOKEN = 4;
const TOKEN_BUDGET = 3800;

/**
 * The registered provider prompt, word for word as it was in the route.
 * It was written carefully for a generic model and remains valid for
 * it — the requirements AI path uses none of this.
 */
function mensagensDoProvedor(inputHtml: string, ctx: ContextoDaTela) {
  const plainText = semHtml(inputHtml);

  const sysLines: string[] = [
    "You are a text reviewer specialized in technical communication for the company Quality Sistemas.",
    "Your job is to rewrite the user's text so that it is clearer, more professional, well structured and understandable.",
    "MANDATORY RULES:",
    "1. REWRITE the text keeping ALL the original technical information (screen names, paths, versions, errors, steps).",
    "2. NEVER remove technical information from the original text.",
    "3. Fix language errors (spelling, agreement, accents, grammar).",
    "4. Organize the text into clear paragraphs. Use lists when there are steps or items.",
    "5. Use professional but accessible language (do not use needlessly elaborate words).",
    "6. If the original text mentions code, file paths or commands, keep them EXACTLY as they are.",
    "7. When the text uses technical terms (e.g. database, API, server, cache, deploy, backup), add a brief explanation in parentheses for laypeople.",
    "8. You CAN and SHOULD add complementary information and explanations relevant to the context; flag these additions naturally.",
    "9. If the text is vague or incomplete, try to detail it based on the context and history of the ticket.",
    "10. Reply EXCLUSIVELY with the rewritten text. No prefaces, explanations, greetings or comments.",
    "11. Do NOT start with 'Here is', 'Sure', 'Of course' or any introduction; start directly with the improved text.",
    "12. If the text is very short (1-2 sentences), correct it and improve clarity; you may expand with useful explanations if it makes sense.",
    "13. Use HTML for formatting (bold <strong>, lists <ul>/<ol>, paragraphs <p>); do NOT use Markdown.",
    "14. You may add extra context, references to previous comments and relevant complementary information; always clearly flag when you make these additions.",
    "CONTEXT (use only to understand the subject, do NOT include it in the result):",
    "- This text is a message from a ticket (support ticket) of the company.",
  ];
  if (ctx.project_name) sysLines.push(`System/Project: ${ctx.project_name}`);
  if (ctx.issue_title) sysLines.push(`Title: ${ctx.issue_title}`);
  if (ctx.status) sysLines.push(`Status: ${ctx.status}`);
  if (ctx.priority) sysLines.push(`Priority: ${ctx.priority}`);
  if (Array.isArray(ctx.assignees) && ctx.assignees.length) sysLines.push(`Assignees: ${ctx.assignees.join(", ")}`);
  let system = sysLines.join("\n");

  const prevComments = listaDeTexto(ctx.previous_comments);
  const picked: string[] = [];
  if (prevComments.length) {
    const budgetForComments = Math.floor((TOKEN_BUDGET * CHARS_PER_TOKEN - system.length) * 0.35);
    let used = 0;
    for (const c of prevComments) {
      const line = `- ${c}`;
      if (used + line.length > budgetForComments) break;
      picked.push(line);
      used += line.length;
    }
    if (picked.length) system += `\nPrevious comments/interactions (most recent first):\n${picked.join("\n")}`;
  }

  const remaining = TOKEN_BUDGET * CHARS_PER_TOKEN - system.length - 300;
  const truncatedText = plainText.slice(0, Math.max(200, remaining));
  const userMessage =
    `Improve the following text: fix spelling/grammar errors and improve clarity and professionalism, ` +
    `keeping the same meaning and language. Adapt the result as a comment suitable to add to the ticket. ` +
    `Consider that the user's content may include additional context and references to previous comments; use them to adjust tone and details and you MAY add flagged references/context when relevant. ` +
    `Return ONLY the improved text in HTML, with no explanations:\n\n${truncatedText}`;

  const mensagens: ChatMsg[] = [
    {role: "system", content: system},
    {role: "user", content: userMessage},
  ];
  return {mensagens, comentariosEnviados: picked.length, caracteresEnviados: truncatedText.length};
}

const comProvedorCadastrado: EstrategiaDeMelhoria = async (pedido) => {
  const provider = await prisma.aiProvider.findFirst({
    where: {workspaceId: pedido.workspaceId, isDefault: true, isActive: true, deletedAt: null},
  });
  if (!provider) return null;

  const {mensagens, comentariosEnviados, caracteresEnviados} = mensagensDoProvedor(pedido.html, pedido.daTela);
  return {
    trilha: trilhaDaMelhoria({
      pedido,
      servico: "ai-provider",
      formato: provider.providerType,
      destino: hostDoProvedor(provider),
      caracteresEnviados,
      comentariosEnviados,
    }),
    // No safety net on purpose: it is exactly what the route did before,
    // including the "<p></p>" of a model that answered empty.
    //
    // Warnings and the acceptance score do not exist here: a generic provider has no
    // guard or checklist of the requirements service. The screen shows the
    // diff without them — which is more than this path offered before.
    melhorar: async () => {
      const html = emHtml(await chatComplete(provider, mensagens, {temperature: 0.7, maxTokens: 2048}));
      return {html, mudou: mudouDe(html, pedido.html), avisos: semAvisos(), aceitacao: null, detail: ""};
    },
  };
};

// ── Path 2: the requirements gathering AI ────────────────────────────────────

/**
 * What the screen knows, in the vocabulary of the contract context.
 *
 * Comments arrive from newest to oldest (that is how the screen
 * lists them) and the context wants them in chronological order — hence the `reverse`, without
 * which the cut to the "latest" would keep precisely the oldest.
 *
 * Priority and due date are structured fields of the modal, and the three AI routes
 * evaluate the same ticket: what the screen knows about them passes through here, and when
 * the ticket exists in the database the saved record wins.
 */
function comoContextoInformado(daTela: ContextoDaTela): ContextoInformado {
  return {
    titulo: daTela.issue_title,
    projeto: daTela.project_name,
    prioridade: daTela.priority,
    prazo: daTela.target_date,
    comentarios: listaDeTexto(daTela.previous_comments).reverse(),
  };
}

const comIaDeRequisitos: EstrategiaDeMelhoria = async (pedido) => {
  // Feature turned off on the server, or nonexistent provider format.
  const cfg = configIaRequisitos();
  const provedor = cfg.ligada ? criarProvedor(cfg) : null;
  if (!provedor) return null;

  // The workspace may have turned off just this.
  const doEspaco = await configDoEspaco(pedido.workspaceId);
  if (!doEspaco.melhoria_ativa) return null;

  const contexto = await montarContexto({
    workspaceId: pedido.workspaceId,
    projectId: pedido.projectId,
    issueId: pedido.issueId,
    informado: comoContextoInformado(pedido.daTela),
    campo: pedido.campo,
    cfg,
  });

  return {
    trilha: trilhaDaMelhoria({
      pedido,
      servico: "ia-requisitos",
      formato: provedor.formato,
      destino: cfg.destino,
      caracteresEnviados: pedido.html.length,
      contexto,
    }),
    melhorar: async () => {
      // The provider does not throw: service down, timeout or a useless
      // response become empty text, and the caller decides what to say.
      const melhoria = await provedor.melhorar({texto: pedido.html, campo: pedido.campo, contexto});
      // Warnings and score pass through intact: here no suspicion is filtered and no
      // score is compared to a minimum. The author of the text reads and decides.
      return {
        html: melhoria.texto ? emHtml(melhoria.texto) : "",
        mudou: melhoria.mudou,
        avisos: melhoria.avisos,
        aceitacao: melhoria.aceitacao,
        detail: melhoria.detail,
      };
    },
  };
};

// ── The choice ───────────────────────────────────────────────────────────────

const ESTRATEGIAS: EstrategiaDeMelhoria[] = [comProvedorCadastrado, comIaDeRequisitos];

/** The first strategy that accepts the request wins; `null` means "no provider". */
export async function escolherMelhorador(pedido: PedidoDeMelhoria): Promise<Melhorador | null> {
  for (const estrategia of ESTRATEGIAS) {
    const melhorador = await estrategia(pedido);
    if (melhorador) return melhorador;
  }
  return null;
}

// ── LGPD trail ───────────────────────────────────────────────────────────────

/** What left the application, counted — never copied — for the trail. */
function trilhaDaMelhoria(opcoes: {
  pedido: PedidoDeMelhoria;
  servico: string;
  formato: string;
  destino: string;
  caracteresEnviados: number;
  comentariosEnviados?: number;
  contexto?: ContextoIa;
}): Record<string, unknown> {
  const anexos = opcoes.contexto?.anexos ?? [];
  return {
    servico: opcoes.servico,
    operacao: "melhoria",
    formato: opcoes.formato,
    destino: opcoes.destino,
    campo: opcoes.pedido.campo,
    projeto_id: opcoes.pedido.projectId,
    chamado_id: opcoes.pedido.issueId,
    caracteres_enviados: opcoes.caracteresEnviados,
    comentarios_enviados: opcoes.comentariosEnviados ?? opcoes.contexto?.comentarios.length ?? 0,
    anexos_enviados: anexos.length,
    anexos_com_texto: anexos.filter((a) => a.texto_extraido).length,
  };
}
