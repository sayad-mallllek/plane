/**
 * Requirements-gathering AI — the "ghost text" of the ticket editor and
 * the ticket analysis at save time.
 *
 * `POST /api/v1/workspaces/:slug/ia/sugestao-de-requisito/`  (while typing)
 * `POST /api/v1/workspaces/:slug/ia/analise-de-chamado/`     (on save)
 * `GET|PATCH /api/v1/workspaces/:slug/ia/configuracao/`      (what each workspace decides)
 *
 * The first two receive what is being written, build the ticket context
 * (title, description, recent comments, type, project, entity and the
 * text extracted from attachments), query the configured AI provider and return
 * the result.
 *
 * Four things the routes guarantee, in this order of importance:
 *
 *  1. **The AI credential never goes to the browser.** It is read from the
 *     process configuration (`config.ts`) and only appears in the header of the
 *     outbound call. The frontend talks only to Plane.
 *  2. **The AI never stops anyone from working.** Service off, invalid format,
 *     down, errored or too slow → 200 with an empty response. No 500
 *     reaches whoever is writing. This holds even for `exigir` mode: the screen
 *     blocks, based on the score that ARRIVED — with no score, it does not block.
 *  3. **LGPD trail.** The ticket text is customer content and is leaving
 *     for a service outside the application: it is recorded that it left, where to and
 *     how much — without repeating the content in the log.
 *  4. **The provider is swappable.** The factory in `provedores/` chooses the
 *     implementation, by the name coming from the configuration. The routes know
 *     no AI protocol.
 */

import prisma from "@db";
import {authPlugin} from "@middleware/auth";
import {configIaRequisitos, type ConfigIaRequisitos} from "@modules/ia-requisitos/config";
import {CHAVE_CONFIG_IA, mesclarConfigIa} from "@modules/ia-requisitos/configuracao";
import {configDoEspaco} from "@modules/ia-requisitos/configuracao-do-espaco";
import {montarContexto, projetoDoChamado, type ContextoInformado} from "@modules/ia-requisitos/contexto";
import {criarProvedor} from "@modules/ia-requisitos/provedores";
import {
  ANALISE_VAZIA,
  normalizarCampo,
  normalizarCampoDeAnalise,
  RESPOSTA_VAZIA,
  type CampoAnalise,
  type CampoIa,
  type ContextoIa,
  type ProvedorDeIa,
  type RespostaAnalise,
  type RespostaIa,
} from "@modules/ia-requisitos/tipos";
import {AUDIT_ACTIONS, AUDIT_ENTITIES, recordAudit} from "@utils/audit";
import {EProjectAction, requireProjectAnyAction, requireWorkspaceAction} from "@utils/permission-checks";
import {getWorkspaceOrFail, requireWorkspaceMember} from "@utils/workspace";
import Elysia from "elysia";

/** Who can open a ticket in the project — nothing beyond that is required. */
const PODE_ABRIR_CHAMADO = [EProjectAction.ISSUE_CREATE, EProjectAction.INTAKE_CREATE];

/**
 * Ceilings on the text leaving the application. Generous — the analysis needs the whole
 * ticket — but they exist: the body comes from the browser and nobody guarantees the size.
 */
const LIMITE = {titulo: 500, descricao: 20000, comentario: 10000} as const;

/**
 * The shape the frontend consumes. The canonical names are those of the contract
 * (`sugestao`/`faltando`/`confianca`); `suggestion`/`missing` come along as
 * aliases because the task request names the first two in English.
 * When one of the names falls out of use, just delete the two lines.
 */
function corpoDaResposta(resposta: RespostaIa) {
  return {...resposta, suggestion: resposta.sugestao, missing: resposta.faltando};
}

/**
 * `analisado` says explicitly what `aceitacao: null` already says: there was no score.
 * The screen uses this to decide whether to block — with no score, it never blocks.
 */
function corpoDaAnalise(analise: RespostaAnalise) {
  return {...analise, analisado: analise.aceitacao !== null};
}

type CorpoDoPedido = {
  campo?: unknown;
  texto_atual?: unknown;
  cursor?: unknown;
  project_id?: unknown;
  issue_id?: unknown;
  tipo?: unknown;
  entity_id?: unknown;
  /** What the screen already has at hand; serves as a fallback for what the database does not know. */
  contexto?: unknown;
};

type CorpoDaAnalise = CorpoDoPedido & {
  titulo?: unknown;
  descricao?: unknown;
  comentario?: unknown;
};

function comoTexto(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

function comoId(valor: unknown): string | null {
  const texto = comoTexto(valor).trim();
  return texto || null;
}

function recortado(valor: unknown, limite: number): string {
  return comoTexto(valor).trim().slice(0, limite);
}

/**
 * The field being edited, from the point of view of building the context.
 *
 * In the ticket analysis, title and description travel in the request body: sending them
 * again inside the context would only duplicate the text. For a comment it is the opposite —
 * the saved ticket is precisely the missing context.
 */
const CAMPO_DE_CONTEXTO: Record<CampoAnalise, CampoIa> = {chamado: "titulo", comentario: "comentario"};

/** What leaves the application, counted — not copied — for the LGPD trail. */
function trilhaDeSaida(opcoes: {
  provedor: ProvedorDeIa;
  cfg: ConfigIaRequisitos;
  contexto: ContextoIa;
  caracteres: number;
  campo: string;
  projectId: string;
  issueId: string | null;
  operacao: "sugestao" | "analise";
}) {
  return {
    servico: "ia-requisitos",
    operacao: opcoes.operacao,
    formato: opcoes.provedor.formato,
    destino: opcoes.cfg.destino,
    campo: opcoes.campo,
    projeto_id: opcoes.projectId,
    chamado_id: opcoes.issueId,
    caracteres_enviados: opcoes.caracteres,
    comentarios_enviados: opcoes.contexto.comentarios.length,
    anexos_enviados: opcoes.contexto.anexos.length,
    anexos_com_texto: opcoes.contexto.anexos.filter((a) => a.texto_extraido).length,
  };
}

export const iaRequisitosModule = new Elysia({prefix: "/workspaces/:slug"})
  .use(authPlugin)

  // ── Ghost text, while writing ────────────────────────────────────

  .post("/ia/sugestao-de-requisito/", async ({params: {slug}, body, user, headers, set}) => {
    const b = (body ?? {}) as CorpoDoPedido;

    const campo = normalizarCampo(b.campo);
    if (!campo) {
      set.status = 400;
      return {detail: "campo must be titulo, descricao or comentario."};
    }
    const ws = await getWorkspaceOrFail(slug);

    // The comment box knows the ticket; the new-ticket modal knows the
    // project. Either one is enough — without a project there is no permission to check.
    const issueId = comoId(b.issue_id);
    const projectId = comoId(b.project_id) ?? (issueId ? await projetoDoChamado(ws.id, issueId) : null);
    if (!projectId) {
      set.status = 400;
      return {detail: "project_id (or issue_id of an existing ticket) is required."};
    }

    // Permission always applies, with or without AI configured: whoever cannot open
    // a ticket in the project also gets no help writing one.
    await requireProjectAnyAction(ws.id, projectId, user.id, PODE_ABRIR_CHAMADO);

    // Feature off (or nonexistent format): empty response without calling
    // anyone and without a trail — nothing left the application.
    const cfg = configIaRequisitos();
    const provedor = cfg.ligada ? criarProvedor(cfg) : null;
    if (!provedor) return corpoDaResposta(RESPOSTA_VAZIA);

    // The workspace may have turned off just the ghost text.
    const doEspaco = await configDoEspaco(ws.id);
    if (!doEspaco.fantasma_ativo) return corpoDaResposta(RESPOSTA_VAZIA);

    const textoAtual = comoTexto(b.texto_atual);
    const cursorInformado = Number(b.cursor);
    const cursor = Number.isFinite(cursorInformado)
      ? Math.min(Math.max(Math.trunc(cursorInformado), 0), textoAtual.length)
      : textoAtual.length;

    try {
      const contexto = await montarContexto({
        workspaceId: ws.id,
        projectId,
        issueId,
        tipo: comoId(b.tipo),
        entityId: comoId(b.entity_id),
        informado: (b.contexto ?? null) as ContextoInformado | null,
        campo,
        cfg,
      });

      // LGPD: records the content leaving, not the content. `export` is the action of the
      // closed vocabulary that means "data left the application" — the Audit
      // screen already displays and filters it. The ticket may not exist yet; in that
      // case the event hangs off the project, with a null `chamado_id`.
      recordAudit({
        workspaceId: ws.id,
        entity: AUDIT_ENTITIES.ISSUE,
        entityId: issueId ?? projectId,
        action: AUDIT_ACTIONS.EXPORT,
        actor: user,
        headers,
        metadata: trilhaDeSaida({
          provedor,
          cfg,
          contexto,
          caracteres: textoAtual.length,
          campo,
          projectId,
          issueId,
          operacao: "sugestao",
        }),
      });

      return corpoDaResposta(await provedor.sugerir({campo, texto_atual: textoAtual, cursor, contexto}));
    } catch (e: any) {
      // Not even a failure of ours (database, storage) may become a 500 for whoever is typing.
      console.error("[ia-requisitos] suggestion aborted:", e?.message ?? e);
      return corpoDaResposta(RESPOSTA_VAZIA);
    }
  })

  // ── Analysis on save ──────────────────────────────────────────────────────

  .post("/ia/analise-de-chamado/", async ({params: {slug}, body, user, headers, set}) => {
    const b = (body ?? {}) as CorpoDaAnalise;

    const campo = normalizarCampoDeAnalise(b.campo);
    if (!campo) {
      set.status = 400;
      return {detail: "campo must be chamado or comentario."};
    }
    const ws = await getWorkspaceOrFail(slug);

    const issueId = comoId(b.issue_id);
    const projectId = comoId(b.project_id) ?? (issueId ? await projetoDoChamado(ws.id, issueId) : null);
    if (!projectId) {
      set.status = 400;
      return {detail: "project_id (or issue_id of an existing ticket) is required."};
    }

    // The same permission as the sibling route: whoever cannot open a ticket in the project
    // also cannot send the ticket for analysis.
    await requireProjectAnyAction(ws.id, projectId, user.id, PODE_ABRIR_CHAMADO);

    const cfg = configIaRequisitos();
    const provedor = cfg.ligada ? criarProvedor(cfg) : null;
    if (!provedor) return corpoDaAnalise(ANALISE_VAZIA);

    const doEspaco = await configDoEspaco(ws.id);
    const ligadaAqui = doEspaco.analise_ativa && (campo !== "comentario" || doEspaco.analise_em_comentarios);
    if (!ligadaAqui) return corpoDaAnalise(ANALISE_VAZIA);

    const titulo = recortado(b.titulo, LIMITE.titulo);
    const descricao = recortado(b.descricao, LIMITE.descricao);
    const comentario = recortado(b.comentario, LIMITE.comentario);

    // Without text there is nothing to analyze, and sending an empty one to the model would only waste the
    // time of whoever is waiting for the save button to come back.
    const enviado = campo === "comentario" ? comentario : `${titulo}${descricao}`;
    if (!enviado) return corpoDaAnalise(ANALISE_VAZIA);

    try {
      const contexto = await montarContexto({
        workspaceId: ws.id,
        projectId,
        issueId,
        tipo: comoId(b.tipo),
        entityId: comoId(b.entity_id),
        informado: (b.contexto ?? null) as ContextoInformado | null,
        campo: CAMPO_DE_CONTEXTO[campo],
        cfg,
      });

      recordAudit({
        workspaceId: ws.id,
        entity: AUDIT_ENTITIES.ISSUE,
        entityId: issueId ?? projectId,
        action: AUDIT_ACTIONS.EXPORT,
        actor: user,
        headers,
        metadata: trilhaDeSaida({
          provedor,
          cfg,
          contexto,
          caracteres: titulo.length + descricao.length + comentario.length,
          campo,
          projectId,
          issueId,
          operacao: "analise",
        }),
      });

      return corpoDaAnalise(await provedor.analisar({campo, titulo, descricao, comentario, contexto}));
    } catch (e: any) {
      // Saving a ticket cannot fail because the analysis failed.
      console.error("[ia-requisitos] analysis aborted:", e?.message ?? e);
      return corpoDaAnalise(ANALISE_VAZIA);
    }
  })

  // ── Workspace configuration ─────────────────────────────────────
  // Read for any member: the screen needs to know whether to show the ghost
  // text, whether to analyze on save and whether to draw the gauge. Write only for whoever
  // administers the workspace, as in the other settings.

  .get("/ia/configuracao/", async ({params: {slug}, user}) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const doEspaco = await configDoEspaco(ws.id);
    // `ia_disponivel` keeps the screen from promising a feature that will never
    // respond (workspace with everything on and no provider configured on the
    // server). It says only WHETHER there is a provider — never which, where, or with what key.
    return {...doEspaco, ia_disponivel: configIaRequisitos().ligada};
  })

  .patch("/ia/configuracao/", async ({params: {slug}, body, user, set}) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceAction(ws.id, user.id, EProjectAction.WORKSPACE_SETTINGS);

    const gravado = await prisma.workspaceSetting.findFirst({where: {workspaceId: ws.id, key: CHAVE_CONFIG_IA}});
    const proxima = mesclarConfigIa(gravado?.value, body);
    await prisma.workspaceSetting.upsert({
      where: {workspaceId_key: {workspaceId: ws.id, key: CHAVE_CONFIG_IA}},
      create: {workspaceId: ws.id, key: CHAVE_CONFIG_IA, value: proxima},
      update: {value: proxima},
    });
    return {...proxima, ia_disponivel: configIaRequisitos().ligada};
  });
