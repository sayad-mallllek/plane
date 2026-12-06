/**
 * What every provider shares: the network call that does not throw, the instruction with
 * the methodology and the reading of the response.
 *
 * Only the native provider (`aviao`) gets the methodology built into the model. The
 * other formats are generic LLMs: for them the Lesson 18-3 yardstick travels in the
 * prompt, and the JSON response is extracted here.
 */

import {
  ANALISE_VAZIA,
  MELHORIA_VAZIA,
  RESPOSTA_VAZIA,
  semAvisos,
  type AceitacaoDaMelhoria,
  type AvisosDaMelhoria,
  type BlocoDaAnalise,
  type ItemFaltando,
  type PedidoAnalise,
  type PedidoIa,
  type PedidoMelhoria,
  type RespostaAnalise,
  type RespostaIa,
  type RespostaMelhoria,
} from "@modules/ia-requisitos/tipos";

/**
 * `fetch` that returns the JSON or `null`. Never throws — including the timeout
 * (`AbortSignal.timeout` → `TimeoutError`), which is the most likely case.
 */
export async function postarJson(opcoes: {
  url: string;
  cabecalhos: Record<string, string>;
  corpo: unknown;
  tempoLimiteMs: number;
  destino: string;
}): Promise<any | null> {
  try {
    const res = await fetch(opcoes.url, {
      method: "POST",
      headers: {"Content-Type": "application/json", ...opcoes.cabecalhos},
      body: JSON.stringify(opcoes.corpo),
      signal: AbortSignal.timeout(opcoes.tempoLimiteMs),
    });
    if (!res.ok) {
      console.warn(`[ia-requisitos] ${opcoes.destino} responded ${res.status}; continuing without a suggestion.`);
      return null;
    }
    return await res.json();
  } catch (e: any) {
    console.warn(`[ia-requisitos] failed to query ${opcoes.destino}:`, e?.message ?? e);
    return null;
  }
}

/**
 * The lesson's checklist is a paper list; here part of it became a field.
 *
 * Entity, priority, due date and type are selectors in the open-ticket modal.
 * Demanding from the text what is already filled in the adjacent field means asking to type
 * twice — and lowers the score of a ticket that is correct.
 */
const CAMPOS_ESTRUTURADOS = [
  "Type, entity, priority and due date are ticket FIELDS, filled in through modal selectors, and they arrive in the context above.",
  "When they arrive filled in, the corresponding checklist item is satisfied: do not demand them from the text nor list them as missing.",
].join("\n");

/**
 * The yardstick is Lesson 18-3 of the leveling course: the model does not invent a methodology,
 * it applies that one. It is condensed because the latency ceiling is 2 s and a long
 * prompt costs generation time.
 */
const METODOLOGIA = [
  "You are a requirements-gathering specialist and you help write a support ticket, in English.",
  "Apply THIS methodology (Lesson 18-3), without inventing another:",
  "- Problem ≠ requirement ≠ solution. A requirement describes behavior; a solution suggestion comes separate and marked, and the requirement still stands without it.",
  '- Canonical form: "the system must …", active voice, positive, one behavior per requirement.',
  "- Every requirement must be necessary, unique, unambiguous, complete, consistent, verifiable, feasible and traceable (source of the rule).",
  "- Always a numeric example showing the calculation, with rounding, zero and empty defined.",
  "- Acceptance criteria in GIVEN / WHEN / THEN: the GIVEN has input, the WHEN has a single action, the THEN has a verifiable value, and there is at least one exception scenario.",
  "- Acceptance checklist in 8 blocks: Identification, Context, Reproduction, Requirement, Numbers, Acceptance criteria, Scope, Priority.",
  "",
  CAMPOS_ESTRUTURADOS,
  "",
  "Suggestion rules:",
  "- NEVER rewrite what has already been typed: the suggestion CONTINUES the text from the cursor.",
  "- If there is nothing useful to say, return an empty suggestion. Staying silent is better than getting in the way of whoever is typing.",
  "- In `faltando`, list checklist items the ticket does not yet meet, each with the block it belongs to.",
  "",
  'Respond ONLY with JSON, in this form: {"sugestao": "text", "faltando": [{"bloco": "Numbers", "item": "Missing a numeric example with the calculation."}]}',
].join("\n");

export function instrucaoDoSistema(): string {
  return METODOLOGIA;
}

/**
 * The ticket as running text — the part the two requests share.
 *
 * Type, entity, priority and due date are structured modal fields. They come
 * as their own line precisely so the model does NOT demand them from the text: in the
 * native format the service knows this, here the prompt has to say it.
 */
function linhasDoContexto(c: PedidoIa["contexto"]): string[] {
  const linhas = [
    `Ticket type: ${c.tipo ?? "not classified"}`,
    `Project: ${c.projeto ?? "not provided"}`,
    `Entity: ${c.entidade ?? "not provided"}`,
    `Priority: ${c.prioridade ?? "not provided"}`,
    `Due date: ${c.prazo ?? "not provided"}`,
  ];
  if (c.titulo) linhas.push(`Ticket title: ${c.titulo}`);
  if (c.descricao) linhas.push(`Ticket description: ${c.descricao}`);
  if (c.comentarios.length) linhas.push(`Recent comments:\n- ${c.comentarios.join("\n- ")}`);
  if (c.anexos.length) {
    const anexos = c.anexos.map((a) => `${a.nome}${a.texto_extraido ? `: ${a.texto_extraido}` : ""}`);
    linhas.push(`Attachments (extracted text):\n- ${anexos.join("\n- ")}`);
  }
  return linhas;
}

/** The ticket and the point where the person stopped typing, as running text. */
export function instrucaoDoUsuario(pedido: PedidoIa): string {
  const linhas = [`Field being edited: ${pedido.campo}`, ...linhasDoContexto(pedido.contexto)];

  const antes = pedido.texto_atual.slice(0, pedido.cursor);
  const depois = pedido.texto_atual.slice(pedido.cursor);
  linhas.push("", `Text already typed up to the cursor:\n${antes || "(empty)"}`);
  if (depois) linhas.push(`Text that comes after the cursor:\n${depois}`);
  linhas.push("", "Continue the text from the cursor.");

  return linhas.join("\n");
}

/**
 * Cuts out the first JSON object from the text. Generic models tend to wrap
 * the response in a code fence or in prose, even when told to be quiet.
 */
function recortarJson(texto: string): string | null {
  const inicio = texto.indexOf("{");
  const fim = texto.lastIndexOf("}");
  if (inicio === -1 || fim <= inicio) return null;
  return texto.slice(inicio, fim + 1);
}

function listaDeFaltando(bruto: unknown): ItemFaltando[] {
  if (!Array.isArray(bruto)) return [];
  return bruto
    .filter((i): i is Record<string, unknown> => Boolean(i) && typeof i === "object")
    .map((i) => ({bloco: String(i.bloco ?? ""), item: String(i.item ?? "")}))
    .filter((i) => i.bloco || i.item);
}

/**
 * Normalizes the NATIVE response (`aviao` format). Nothing coming from outside is
 * trustworthy: whatever lacks the expected shape is silently discarded, because
 * returning junk to the editor is worse than suggesting nothing.
 */
export function sanitizarRespostaNativa(bruto: unknown): RespostaIa {
  if (!bruto || typeof bruto !== "object") return RESPOSTA_VAZIA;
  const r = bruto as Record<string, unknown>;
  const confianca = Number(r.confianca);
  return {
    sugestao: typeof r.sugestao === "string" ? r.sugestao : "",
    faltando: listaDeFaltando(r.faltando),
    confianca: Number.isFinite(confianca) ? confianca : 0,
  };
}

/**
 * Reads the response of a GENERIC provider, which returns free text and not a ready
 * `faltando`. If the model does not cooperate with the requested JSON, the suggestion
 * comes out blank: a blank suggestion is worth more than a wrong one.
 */
export function interpretarTextoDoModelo(texto: unknown): RespostaIa {
  if (typeof texto !== "string" || !texto.trim()) return RESPOSTA_VAZIA;
  const json = recortarJson(texto);
  if (!json) return RESPOSTA_VAZIA;
  try {
    return sanitizarRespostaNativa(JSON.parse(json));
  } catch {
    console.warn("[ia-requisitos] the model did not return valid JSON; suggestion discarded.");
    return RESPOSTA_VAZIA;
  }
}

// ── Analysis on save ────────────────────────────────────────────────────────

/** The 8 blocks of the acceptance checklist, in the order of Part 9 of the lesson. */
export const BLOCOS_DO_CHECKLIST = [
  "Identification",
  "Context",
  "Reproduction",
  "Requirement",
  "Numbers",
  "Acceptance criteria",
  "Scope",
  "Priority",
] as const;

/**
 * The analysis yardstick. Longer than the suggestion's because here there is no typing
 * ceiling to respect: the analysis runs once, on save, and whoever is waiting is already
 * watching the button load.
 */
const METODOLOGIA_DE_ANALISE = [
  "You are a requirements-gathering specialist and you review a support ticket, in English.",
  "Apply THIS methodology (Lesson 18-3), without inventing another.",
  "",
  "Acceptance checklist, in order — any item not met is missing requirements gathering:",
  "1. Identification: title with module, what happens and in what situation; classified as fix or improvement; the classification holds up; a single problem; not a duplicate.",
  "2. Context: environment, entity, version, module and screen path, user profile.",
  "3. Reproduction (fixes): problem reproduced and not just reported; numbered step by step, one action per line, with the data used; whether it always or sometimes happens; since when; evidence (screenshot, error text, date and time).",
  '4. Requirement: describes the expected behavior, in the form "the system must …"; solution suggestion separate and marked, with the requirement standing without it; three people would understand the same thing; nothing that was only said in a meeting; does not contradict another rule; the source of the rule is stated.',
  "5. Numbers: at least one numeric example; the example shows the calculation, not just the result; rounding defined when there is division; what happens with zero and with empty.",
  "6. Acceptance criteria: written in GIVEN / WHEN / THEN; the GIVEN has the input data; the WHEN has a single action; the THEN has a verifiable value; at least one exception scenario; two people would reach the same conclusion about pass or fail.",
  "7. Scope (improvements): the pain written down, not just the request; how the person solves this today; what is in and what is NOT in scope; impact on existing data; who validates the delivery.",
  "8. Priority: how many customers and users are affected; whether it blocks operations; whether a workaround exists; whether there is a legal or commercial deadline.",
  "",
  CAMPOS_ESTRUTURADOS,
  "Priority filled in the field satisfies block 8; entity filled in satisfies the entity part of block 2.",
  "",
  "Five whys: when the root cause is not clear, chain up to five questions starting from the reported symptom, each one questioning the previous answer, to reach the real behavior. When the cause is already clear, return an empty list.",
  "",
  "Response rules:",
  "- One item in `blocos` for EACH of the 8 blocks, in the order above, always.",
  "- `percentual` is how much of that block the ticket meets, from 0 to 100.",
  "- `faltando` brings short sentences saying what is missing in that block; a satisfied block comes with an empty list.",
  "- `feedback` is short and direct, saying what to improve; no praise and no beating around the bush.",
  "- `sugestoes` are ready-to-paste snippets for the ticket, already written in the form of the methodology.",
  "- Do NOT invent facts that are not in the ticket. If information is missing, it belongs in `faltando`, not `sugestoes`.",
  "",
  "Respond ONLY with JSON, in this form:",
  '{"blocos": [{"bloco": "Identification", "percentual": 100, "faltando": []}, {"bloco": "Numbers", "percentual": 0, "faltando": ["Missing a numeric example showing the calculation."]}],',
  ' "porques": ["Why does the total come out wrong? …"], "feedback": "short text", "sugestoes": ["ready-to-paste snippet"]}',
].join("\n");

export function instrucaoDeAnaliseSistema(): string {
  return METODOLOGIA_DE_ANALISE;
}

/** The whole ticket, the way it will be saved. */
export function instrucaoDeAnaliseUsuario(pedido: PedidoAnalise): string {
  const linhas = [
    pedido.campo === "chamado" ? "Analyze the ticket below." : "Analyze the comment below, in the context of the ticket.",
    ...linhasDoContexto(pedido.contexto),
  ];
  if (pedido.titulo) linhas.push("", `Title to save:\n${pedido.titulo}`);
  if (pedido.descricao) linhas.push("", `Description to save:\n${pedido.descricao}`);
  if (pedido.comentario) linhas.push("", `Comment to save:\n${pedido.comentario}`);
  return linhas.join("\n");
}

/**
 * Score from 0 to 100, or `null` when there is no score.
 *
 * The type is checked before the conversion on purpose: `Number(null)` and
 * `Number("")` are 0, and a service that says "I have no score" with `null` would become
 * zero — which on the screen, in `exigir` mode, is the difference between not blocking and
 * blocking.
 */
function inteiroDeZeroACem(valor: unknown): number | null {
  if (typeof valor !== "number" && typeof valor !== "string") return null;
  if (valor === "") return null;
  const n = Number(valor);
  if (!Number.isFinite(n)) return null;
  return Math.min(Math.max(Math.round(n), 0), 100);
}

function listaDeTexto(bruto: unknown, limite: number): string[] {
  if (!Array.isArray(bruto)) return [];
  return bruto
    .filter((i) => typeof i === "string")
    .map((i) => (i as string).trim())
    .filter(Boolean)
    .slice(0, limite);
}

/**
 * Checklist blocks. The model may forget the `percentual`; in that case the block
 * counts by what the model itself said is missing — an empty list is a satisfied block.
 */
function listaDeBlocos(bruto: unknown): BlocoDaAnalise[] {
  if (!Array.isArray(bruto)) return [];
  return bruto
    .filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === "object")
    .map((b) => {
      const faltando = listaDeTexto(b.faltando, 12);
      return {
        bloco: String(b.bloco ?? "").trim(),
        percentual: inteiroDeZeroACem(b.percentual) ?? (faltando.length ? 0 : 100),
        faltando,
      };
    })
    .filter((b) => b.bloco)
    .slice(0, BLOCOS_DO_CHECKLIST.length);
}

/** Simple average of the blocks — the score cannot contradict what is on the screen. */
function aceitacaoDosBlocos(blocos: BlocoDaAnalise[]): number | null {
  if (!blocos.length) return null;
  return Math.round(blocos.reduce((soma, b) => soma + b.percentual, 0) / blocos.length);
}

/**
 * Normalizes the NATIVE analysis (`aviao` format). The score comes from the service's
 * deterministic checklist (`checklist.py`) — a score must be reproducible,
 * so it is respected as it came; only the shape is checked here.
 *
 * A response with nothing usable becomes an empty analysis: showing a zeroed gauge
 * because the model returned junk is worse than showing no gauge at all.
 */
export function sanitizarAnaliseNativa(bruto: unknown): RespostaAnalise {
  if (!bruto || typeof bruto !== "object") return ANALISE_VAZIA;
  const r = bruto as Record<string, unknown>;

  const blocos = listaDeBlocos(r.blocos);
  const aceitacao = inteiroDeZeroACem(r.aceitacao) ?? aceitacaoDosBlocos(blocos);
  const analise: RespostaAnalise = {
    aceitacao,
    blocos,
    porques: listaDeTexto(r.porques, 5),
    feedback: typeof r.feedback === "string" ? r.feedback.trim() : "",
    sugestoes: listaDeTexto(r.sugestoes, 5),
  };

  const nadaAproveitavel =
    analise.aceitacao === null &&
    !analise.blocos.length &&
    !analise.porques.length &&
    !analise.feedback &&
    !analise.sugestoes.length;
  return nadaAproveitavel ? ANALISE_VAZIA : analise;
}

/**
 * Reads the analysis of a GENERIC provider, which returns free text.
 *
 * Here the score is **not** requested from the model: it comes from the average of the blocks it
 * itself returned, so the number matches what the screen lists. If the model does not
 * cooperate with the requested JSON, the analysis comes out empty — an empty analysis is worth more
 * than an invented one.
 */
export function interpretarAnaliseDoModelo(texto: unknown): RespostaAnalise {
  if (typeof texto !== "string" || !texto.trim()) return ANALISE_VAZIA;
  const json = recortarJson(texto);
  if (!json) return ANALISE_VAZIA;
  try {
    const bruto = JSON.parse(json) as Record<string, unknown>;
    return sanitizarAnaliseNativa({...bruto, aceitacao: undefined});
  } catch {
    console.warn("[ia-requisitos] the model did not return valid JSON; analysis discarded.");
    return ANALISE_VAZIA;
  }
}

// ── Improve the text ─────────────────────────────────────────────────────────

/**
 * The improvement yardstick, for the generic formats.
 *
 * Rewriting is not writing in someone's place: the text comes out clearer and in the
 * form of the methodology, but nothing the ticket does not say gets into it. What is missing
 * stays missing — it is the analysis that points out what is missing, not the improvement.
 */
const METODOLOGIA_DE_MELHORIA = [
  "You rewrite the text of a support ticket, in English, applying the requirements-gathering methodology of Lesson 18-3 — without inventing another.",
  "",
  "What to do:",
  "- Fix spelling, grammar, accents and punctuation.",
  '- Organize the text in the form of the methodology: the problem, the expected behavior ("the system must …", active voice, one behavior per sentence), the numeric example showing the calculation and the acceptance criteria in GIVEN / WHEN / THEN.',
  "- Keep ALL the technical information of the original — screens, paths, versions, error messages, numbers, codes and steps — exactly as they are.",
  "- Separate and mark the solution suggestion, when there is one: the requirement still stands without it.",
  "- Use lists when the text has steps or items.",
  "",
  "What NOT to do:",
  "- Do NOT invent facts that are not in the text or the context: screen name, number, cause, due date, owner. What is missing stays missing.",
  "- Do NOT respond with a preface, greeting, comment or explanation of what you did.",
  "- Do NOT return Markdown.",
  "",
  'Respond ONLY with JSON, in this form: {"texto": "<p>the improved text, as HTML</p>"}',
  "The HTML accepts <p>, <strong>, <em>, <ul>/<ol>/<li> and <br>.",
].join("\n");

export function instrucaoDeMelhoriaSistema(): string {
  return METODOLOGIA_DE_MELHORIA;
}

/** The text to rewrite, with the ticket around it. */
export function instrucaoDeMelhoriaUsuario(pedido: PedidoMelhoria): string {
  const linhas = [
    pedido.campo === "descricao"
      ? "Rewrite the description below."
      : "Rewrite the comment below, in the context of the ticket.",
    ...linhasDoContexto(pedido.contexto),
    "",
    `Text to improve:\n${pedido.texto}`,
  ];
  return linhas.join("\n");
}

/** Model that wraps the response in a code fence, even when told to be quiet. */
function semCercaDeCodigo(texto: string): string {
  return texto
    .trim()
    .replace(/^```[a-z]*\n?/i, "")
    .replace(/```$/, "")
    .trim();
}

/** Short snippets the guard pointed out; the rest of the list is silently discarded. */
const LIMITE_DE_AVISOS = 20;
const LIMITE_DO_TRECHO = 200;

/**
 * The guard's suspicions, as they came. They never change what is delivered —
 * they travel alongside the proposal so whoever decides can decide with information.
 */
function avisosDe(bruto: unknown): AvisosDaMelhoria {
  if (!bruto || typeof bruto !== "object") return semAvisos();
  const r = bruto as Record<string, unknown>;
  const trechos = (valor: unknown) => listaDeTexto(valor, LIMITE_DE_AVISOS).map((t) => t.slice(0, LIMITE_DO_TRECHO));
  return {perdidos: trechos(r.perdidos), inventados: trechos(r.inventados)};
}

/**
 * The before → after score. Without either number there is no gauge to draw,
 * and `null` says that better than a pair of zeros — zero is a score, absence is not.
 */
function aceitacaoDe(bruto: unknown): AceitacaoDaMelhoria | null {
  if (!bruto || typeof bruto !== "object") return null;
  const r = bruto as Record<string, unknown>;
  const antes = inteiroDeZeroACem(r.antes);
  const depois = inteiroDeZeroACem(r.depois);
  return antes === null && depois === null ? null : {antes, depois};
}

/** Empty text is an improvement that did not happen; the rest is compared with the original. */
function melhoriaDe(texto: string, original: string): RespostaMelhoria {
  const limpo = texto.trim();
  if (!limpo) return MELHORIA_VAZIA;
  return {
    texto: limpo,
    mudou: limpo !== original.trim(),
    avisos: semAvisos(),
    aceitacao: null,
    detail: "",
  };
}

/**
 * Normalizes the NATIVE improvement (`aviao` format). The service says whether it touched the
 * text; when it does not say, the comparison with the original answers for it.
 *
 * Warnings and score come along because only the native service knows how to produce them: the guard
 * and the deterministic checklist live in it. If anything arrives out of shape,
 * what is lost is the warning — never the proposal.
 */
export function sanitizarMelhoriaNativa(bruto: unknown, original: string): RespostaMelhoria {
  if (!bruto || typeof bruto !== "object") return MELHORIA_VAZIA;
  const r = bruto as Record<string, unknown>;
  const melhoria = melhoriaDe(typeof r.texto === "string" ? r.texto : "", original);
  // The service's explanation counts even without text: "did not fit in the context" is
  // what whoever clicked needs to read, and the service is the only one that can say it.
  const detail = typeof r.detail === "string" ? r.detail.trim() : "";
  if (!melhoria.texto) return {...melhoria, detail};
  return {
    ...melhoria,
    mudou: typeof r.mudou === "boolean" ? r.mudou : melhoria.mudou,
    avisos: avisosDe(r.avisos),
    aceitacao: aceitacaoDe(r.aceitacao),
    detail,
  };
}

/**
 * Reads the improvement of a GENERIC provider.
 *
 * Unlike the suggestion and the analysis, here the WHOLE response is the product: a
 * model that ignored the JSON and sent the HTML directly still delivered what was
 * asked, and discarding that would throw away the only thing the user wanted.
 * That is why JSON is the first attempt, not the only one.
 *
 * Warnings and score always leave here empty, even if the model wrote them —
 * for the same reason the generic analysis discards the model's score: guard and
 * checklist are calculations, not opinion, and an invented number next to the text misleads
 * more than it helps. Absent, the screen shows only the diff.
 */
export function interpretarMelhoriaDoModelo(bruto: unknown, original: string): RespostaMelhoria {
  if (typeof bruto !== "string" || !bruto.trim()) return MELHORIA_VAZIA;

  const json = recortarJson(bruto);
  if (json) {
    try {
      const lido = JSON.parse(json) as Record<string, unknown>;
      if (typeof lido.texto === "string") {
        return sanitizarMelhoriaNativa({texto: lido.texto, mudou: lido.mudou}, original);
      }
    } catch {
      // It was not JSON: the raw text may still be the requested HTML.
    }
  }
  return melhoriaDe(semCercaDeCodigo(bruto), original);
}
