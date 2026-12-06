/**
 * Customer portal: public routes (`/portal`) and account management.
 *
 * Two kinds of routes in the same module, told apart by the credential:
 *
 *  - `/portal` and `/portal/api/*` talk to the CUSTOMER, authenticated by the
 *    portal token (`modules/portal/token`). None of them uses Plane's `authPlugin`:
 *    a portal account is not a product user and must not be able to become one.
 *  - `/workspaces/:slug/portal-accounts/*` is the administration of those accounts, and
 *    there the Plane credential applies, restricted to the workspace administrator.
 */

import { Elysia } from "elysia";
import prisma from "@db";
import { authPlugin } from "@middleware/auth";
import { respostaDaMarca } from "@utils/marca";
import { AUDIT_ACTIONS, AUDIT_ENTITIES, recordAudit } from "@utils/audit";
import { EProjectAction, requireProjectAction, requireWorkspaceAction } from "@utils/permission-checks";
import { publishRealtime } from "@utils/realtime";
import { checkRateLimit } from "@utils/rate-limiter";
import { getWorkspaceOrFail } from "@utils/workspace";
import {
  conferirArquivo,
  contarAnexos,
  guardarAnexo,
  LIMITES_DE_ANEXO,
  primeirosBytes,
  servirAnexoDoCliente,
  TETO_DO_CORPO,
} from "@modules/portal/anexos";
import {
  authenticate,
  contaAtiva,
  espacoPeloSlug,
  isUuid,
  normalizeEmail,
  sistemaLiberado,
  sistemasDaConta,
  type ContaDoPortal,
} from "@modules/portal/conta";
import { serializeAvaliacaoParaEquipe } from "@modules/portal/avaliacao";
import {
  createConta,
  deleteConta,
  listContas,
  resetSenhaDaConta,
  updateConta,
} from "@modules/portal/contas-admin.service";
import { isInteracaoDoChamado } from "@modules/portal/conversa";
import { closeSolicitacao, createInteracao, reopenSolicitacao, saveAvaliacao } from "@modules/portal/interacoes";
import { findVisitasDaConta, readVisitaDaConta } from "@modules/portal/visitas-do-cliente";
import { paginaDoPortal } from "@modules/portal/pagina";
import {
  dispensarResposta,
  estaConcluido,
  jaResolvido,
  pedidoAResponder,
  readRespostaEscrita,
  registrarResposta,
  respostasPendentes,
} from "@modules/portal/resposta";
import {
  abrirSolicitacao,
  chamadoDaConta,
  solicitacaoDaConta,
  solicitacoesDaConta,
} from "@modules/portal/solicitacoes";
import { applyPortalReset, requestPortalReset } from "@modules/portal/senha";
import { signTokenDoPortal, readTokenDoPortal } from "@modules/portal/token";
import { isEmailEnabled } from "@utils/email";

/** Same sentence for an unknown email and a wrong password: the screen does not reveal who exists. */
const CREDENCIAL_INVALIDA = "Invalid email or password.";
/** Login attempts per IP every 5 minutes. */
const TENTATIVAS = { max: 10, janelaMs: 5 * 60_000 };

function ipDaRequisicao(headers: Record<string, string | undefined>): string {
  return (headers["x-forwarded-for"] ?? "").split(",")[0]?.trim() || headers["x-real-ip"] || "desconhecido";
}

function contaDto(conta: ContaDoPortal) {
  return { id: conta.id, nome: conta.name, email: conta.email };
}

/** The portal credential already resolved into an active account; `null` makes the page ask for login again. */
async function contaDoPedido(headers: Record<string, string | undefined>): Promise<ContaDoPortal | null> {
  const bruto = headers["authorization"]?.startsWith("Bearer ") ? headers["authorization"].slice(7) : null;
  const cracha = await readTokenDoPortal(bruto);
  if (!cracha) return null;
  return contaAtiva(cracha.contaId, cracha.workspaceId, cracha.versao);
}

const naoAutenticado = (set: any) => {
  set.status = 401;
  return { detail: "Sign in again to continue." };
};

export const portalModule = new Elysia({ prefix: "/portal" })
  /**
   * Cuts off a giant upload BEFORE the API reads the body.
   *
   * Without this the server buffers the whole 500 MB only to find out afterwards
   * that it did not fit, and on a public address that is the cheapest attack
   * there is. The cap here is the largest accepted file plus the multipart slack;
   * the real decision, per file type, is made by `conferirArquivo`.
   */
  .onRequest(({ request, set }) => {
    if (!request.url.includes("/anexos")) return;
    const tamanho = Number(request.headers.get("content-length") ?? 0);
    if (!Number.isFinite(tamanho) || tamanho <= TETO_DO_CORPO) return;
    set.status = 413;
    return { detail: "The file exceeds the limit accepted by the portal." };
  })

  // ── The page ────────────────────────────────────────────────────────────────
  .get("/", ({ set }) => {
    set.headers["content-type"] = "text/html; charset=utf-8";
    return paginaDoPortal();
  })

  // ── Workspace name, for the page header ────────────────────────────────────
  // The brand mark, served from here because the page is HTML from the API itself.
  .get("/marca.png", () => respostaDaMarca())

  .get("/api/espaco", async ({ query }) => {
    const espaco = await espacoPeloSlug(String((query as any).workspace ?? ""));
    return { nome: espaco?.name ?? "Request Center" };
  })

  // ── Sign in ────────────────────────────────────────────────────────────────
  .post("/api/entrar", async ({ body, headers, set }) => {
    const b = (body ?? {}) as any;
    if (!checkRateLimit(`portal-login:${ipDaRequisicao(headers as any)}`, TENTATIVAS.max, TENTATIVAS.janelaMs)) {
      set.status = 429;
      return { detail: "Too many attempts. Wait a few minutes and try again." };
    }
    const espaco = await espacoPeloSlug(String(b.workspace ?? ""));
    if (!espaco) {
      set.status = 403;
      return { detail: CREDENCIAL_INVALIDA };
    }
    const conta = await authenticate(espaco.id, b.email, b.senha);
    if (!conta) {
      recordAudit({
        workspaceId: espaco.id,
        entity: AUDIT_ENTITIES.USER,
        entityId: normalizeEmail(b.email) || "desconhecido",
        action: AUDIT_ACTIONS.LOGIN_FAILED,
        actor: { email: normalizeEmail(b.email) },
        headers: headers as any,
        metadata: { origem: "portal" },
      });
      set.status = 403;
      return { detail: CREDENCIAL_INVALIDA };
    }
    recordAudit({
      workspaceId: espaco.id,
      entity: AUDIT_ENTITIES.USER,
      entityId: conta.id,
      action: AUDIT_ACTIONS.LOGIN,
      actor: { id: conta.id, email: conta.email },
      headers: headers as any,
      metadata: { origem: "portal" },
    });
    return {
      token: await signTokenDoPortal(conta.id, conta.workspaceId, conta.tokenUpdatedAt),
      conta: contaDto(conta),
    };
  })

  // ── Forgot my password ────────────────────────────────────────────────────
  // The response is the same for a registered email or not: saying which one exists
  // would hand the customer list to anyone trying to guess.
  .post("/api/esqueci-senha", async ({ body, headers, set }) => {
    const b = (body ?? {}) as any;
    const ip = ipDaRequisicao(headers as any);
    const email = normalizeEmail(b.email);
    if (!checkRateLimit(`portal-esqueci:${ip}`, 10) || !checkRateLimit(`portal-esqueci:${email}`, 5)) {
      set.status = 429;
      return { detail: "Too many requests in a row. Wait a minute and try again." };
    }
    if (!(await isEmailEnabled())) {
      set.status = 400;
      return { detail: "Password recovery by email is not available. Contact support." };
    }
    try {
      await requestPortalReset(String(b.workspace ?? ""), email, ip);
    } catch (e) {
      // A sending failure does not change the response: it would reveal that the email exists.
      console.error("[portal] failed to send the new password link:", e);
    }
    return { detail: "If the email is registered, you will receive a link to create a new password." };
  })

  .post("/api/redefinir-senha", async ({ body, headers }) => {
    const conta = await applyPortalReset((body ?? {}) as any);
    recordAudit({
      workspaceId: conta.workspaceId,
      entity: AUDIT_ENTITIES.USER,
      entityId: conta.id,
      action: AUDIT_ACTIONS.PASSWORD_CHANGE,
      actor: { id: conta.id, email: conta.email },
      headers: headers as any,
      metadata: { origem: "portal", por_email: true },
    });
    return { detail: "Password changed. Sign in with the new password." };
  })

  // ── Who am I (session resume) ──────────────────────────────────────
  .get("/api/eu", async ({ headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    return { conta: contaDto(conta) };
  })

  // ── Systems released to the account ───────────────────────────────────────
  .get("/api/sistemas", async ({ headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    return { results: await sistemasDaConta(conta) };
  })

  // ── My requests ───────────────────────────────────────────────────
  .get("/api/solicitacoes", async ({ headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    return { results: await solicitacoesDaConta(conta) };
  })

  .get("/api/solicitacoes/:id", async ({ params: { id }, headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    const solicitacao = await solicitacaoDaConta(conta, id);
    if (!solicitacao) {
      set.status = 404;
      return { detail: "Request not found." };
    }
    return solicitacao;
  })

  // ── The customer acts on the request ──────────────────────────────────────
  // Reply, close, reopen and rate. Who can do what is in
  // `modules/portal/regras-do-cliente`; the error goes out through the global handler, with
  // `errors[].path` when it is a field error.
  .post("/api/solicitacoes/:id/interacoes", async ({ params: { id }, body, headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    set.status = 201;
    return createInteracao(conta, id, (body ?? {}) as any, headers as any);
  })

  .post("/api/solicitacoes/:id/encerrar", async ({ params: { id }, body, headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    return closeSolicitacao(conta, id, (body ?? {}) as any, headers as any);
  })

  .post("/api/solicitacoes/:id/reabrir", async ({ params: { id }, body, headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    return reopenSolicitacao(conta, id, (body ?? {}) as any, headers as any);
  })

  .post("/api/solicitacoes/:id/avaliacao", async ({ params: { id }, body, headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    set.status = 201;
    return saveAvaliacao(conta, id, (body ?? {}) as any, headers as any);
  })

  // ── Technical visits of the customer's entity (read only) ──────────────────
  .get("/api/visitas", async ({ query, headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    return { results: await findVisitasDaConta(conta, (query as any).situacao) };
  })

  .get("/api/visitas/:id", async ({ params: { id }, headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    const visita = await readVisitaDaConta(conta, id);
    if (!visita) {
      set.status = 404;
      return { detail: "Visit not found." };
    }
    return visita;
  })

  // ── Open a request ─────────────────────────────────────────────────────
  .post("/api/solicitacoes", async ({ body, headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    const b = (body ?? {}) as any;
    if (!String(b.titulo ?? "").trim()) {
      set.status = 400;
      return { detail: "Write a one-line summary." };
    }
    const sistema = await sistemaLiberado(conta, String(b.sistema_id ?? ""));
    if (!sistema) {
      set.status = 403;
      return { detail: "Choose one of the systems released to you." };
    }
    set.status = 201;
    return abrirSolicitacao(conta, sistema, b, headers as any);
  })

  // ── Attach a file to the request ──────────────────────────────────────────
  // Upload from outsiders: everything that can be refused is refused before the
  // file becomes a record. See `modules/portal/anexos` for the caps and the
  // list of types.
  .post("/api/solicitacoes/:id/anexos", async ({ params: { id }, body, headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);

    if (!checkRateLimit(`portal-anexo:${conta.id}`, LIMITES_DE_ANEXO.envios.max, LIMITES_DE_ANEXO.envios.janelaMs)) {
      set.status = 429;
      return { detail: "Too many uploads in a row. Wait a few minutes and try again." };
    }

    const chamado = await chamadoDaConta(conta, id);
    if (!chamado) {
      set.status = 404;
      return { detail: "Request not found." };
    }

    const arquivo = (body as any)?.arquivo as Blob | undefined;
    if (!arquivo || typeof arquivo.arrayBuffer !== "function") {
      set.status = 400;
      return { detail: "Choose a file to attach." };
    }

    // The attachment may come with a customer reply: then it counts toward the limit
    // of that reply, not that of the opening.
    const interacao = String((body as any)?.interacao ?? "") || null;
    if (interacao && !(isUuid(interacao) && (await isInteracaoDoChamado(chamado.issueId, interacao)))) {
      set.status = 404;
      return { detail: "Reply not found." };
    }

    if ((await contarAnexos(chamado.issueId, interacao)) >= LIMITES_DE_ANEXO.porSolicitacao) {
      set.status = 400;
      return { detail: `Each upload accepts up to ${LIMITES_DE_ANEXO.porSolicitacao} files.` };
    }

    const conferencia = conferirArquivo({
      nome: (arquivo as File).name ?? "arquivo",
      tipoInformado: arquivo.type ?? "",
      tamanho: arquivo.size,
      inicio: await primeirosBytes(arquivo),
    });
    if (!conferencia.aceito) {
      set.status = conferencia.situacao;
      return { detail: conferencia.detalhe };
    }

    // A storage failure is not the fault of the person on the other side: the message says
    // what to do, and the technical reason stays in the server log.
    const anexo = await guardarAnexo({
      ...chamado,
      arquivo,
      nome: conferencia.nome,
      tipo: conferencia.tipo,
      tamanho: arquivo.size,
      interacao,
    }).catch((erro) => {
      console.error("[portal] failed to store attachment:", erro);
      return null;
    });
    if (!anexo) {
      set.status = 502;
      return { detail: "Could not save the file right now. Try again shortly." };
    }

    // The team may have the ticket open: the attachment arrives without a refresh.
    publishRealtime(chamado.workspaceId, {
      entity: "issue",
      action: "update",
      project_id: chamado.projectId,
      id: chamado.issueId,
    });
    recordAudit({
      workspaceId: chamado.workspaceId,
      entity: AUDIT_ENTITIES.ATTACHMENT,
      entityId: anexo.id,
      action: AUDIT_ACTIONS.CREATE,
      actor: { id: conta.id, email: conta.email },
      headers: headers as any,
      metadata: { origem: "portal", issue_id: chamado.issueId, nome: anexo.nome, tipo: anexo.tipo },
    });

    set.status = 201;
    return anexo;
  })

  // ── Download the attachment the customer sent ───────────────────────────
  .get("/api/solicitacoes/:id/anexos/:anexoId", async ({ params: { id, anexoId }, headers, set }) => {
    const conta = await contaDoPedido(headers as any);
    if (!conta) return naoAutenticado(set);
    const chamado = await chamadoDaConta(conta, id);
    if (!chamado) {
      set.status = 404;
      return { detail: "Request not found." };
    }
    const arquivo = await servirAnexoDoCliente(chamado.issueId, anexoId);
    if (!arquivo) {
      set.status = 404;
      return { detail: "Attachment not found." };
    }
    return arquivo;
  });

// ── Account administration (Plane credential, `portal.manage` action) ────────
//
// Thin routes: the rules (fields, references, temporary password) live in
// `modules/portal/contas-admin*`.

/** The workspace already checked against the `portal.manage` action. */
async function readEspacoAdministrado(slug: string, userId: string) {
  const ws = await getWorkspaceOrFail(slug);
  await requireWorkspaceAction(ws.id, userId, EProjectAction.PORTAL_MANAGE);
  return ws;
}

export const portalAdminModule = new Elysia({ prefix: "/workspaces/:slug/portal-accounts" })
  .use(authPlugin)

  .get("/", async ({ params: { slug }, user }: any) => {
    const ws = await readEspacoAdministrado(slug, user.id);
    // `email_enabled` tells the screen whether "reset password" can send a link.
    return { results: await listContas(ws.id), email_enabled: await isEmailEnabled() };
  })

  .post("/", async ({ params: { slug }, body, user, set, headers }: any) => {
    const espaco = await readEspacoAdministrado(slug, user.id);
    set.status = 201;
    return createConta({ espaco, autor: user, headers }, body ?? {});
  })

  .patch("/:id", async ({ params: { slug, id }, body, user, headers }: any) => {
    const espaco = await readEspacoAdministrado(slug, user.id);
    return updateConta({ espaco, autor: user, headers }, id, body ?? {});
  })

  .delete("/:id", async ({ params: { slug, id }, user, set, headers }: any) => {
    const espaco = await readEspacoAdministrado(slug, user.id);
    await deleteConta({ espaco, autor: user, headers }, id);
    set.status = 204;
    return null;
  })

  // Link by email when there is SMTP; temporary password when there is not or when
  // the body asks for `{ modo: "provisoria" }`.
  .post("/:id/reset-password/", async ({ params: { slug, id }, body, user, headers }: any) => {
    const espaco = await readEspacoAdministrado(slug, user.id);
    return resetSenhaDaConta({ espaco, autor: user, headers }, id, body ?? {}, ipDaRequisicao(headers));
  });

// ── What the portal brought into the ticket (Plane credential) ───────────────
//
// The account that opened it and the customer's ratings, read in the ticket detail by
// whoever can see the ticket.

export const portalChamadoModule = new Elysia({ prefix: "/workspaces/:slug/portal-requests" })
  .use(authPlugin)

  .get("/:issue_id/", async ({ params: { slug, issue_id }, user, set }: any) => {
    const ws = await getWorkspaceOrFail(slug);
    const pedido = isUuid(issue_id)
      ? await prisma.portalRequest.findFirst({
          where: { issueId: issue_id, issue: { workspaceId: ws.id, deletedAt: null } },
          include: {
            account: { select: { id: true, name: true, email: true } },
            issue: { select: { projectId: true } },
          },
        })
      : null;
    if (!pedido) {
      set.status = 404;
      return { detail: "This ticket did not come from the customer portal." };
    }
    await requireProjectAction(ws.id, pedido.issue.projectId, user.id, EProjectAction.ISSUE_VIEW);
    const avaliacoes = await prisma.portalEvaluation.findMany({
      where: { issueId: issue_id },
      orderBy: { createdAt: "desc" },
    });
    return { account: pedido.account, evaluations: avaliacoes.map(serializeAvaliacaoParaEquipe) };
  });

// ── Reply to the customer (Plane credential, whoever works on the ticket) ────
//
// The reply is OPTIONAL, on purpose. Refusing a completion without a reply
// would mean the card jumping back to the previous column on the board by itself,
// breaking bulk completion and blocking automation, to punish the team for something
// that already happened. Here the completion always goes through, and the reply request
// follows right behind: whoever is not going to reply has to say so in one click, and the
// "dismissed" is recorded with name and time. As long as nobody does either,
// the ticket stays in the pending queue (see
// `respostasPendentes`): the follow-up replaces the block.

export const portalRespostaModule = new Elysia({ prefix: "/workspaces/:slug/portal-answers" })
  .use(authPlugin)

  // What this user needs to reply to the customer.
  .get("/pending/", async ({ params: { slug }, user }: any) => {
    const ws = await getWorkspaceOrFail(slug);
    return { results: await respostasPendentes(ws.id, user.id) };
  })

  // Reply to (or dismiss the reply of) a ticket born in the portal.
  .post("/:issue_id/", async ({ params: { slug, issue_id }, body, user, set, headers }: any) => {
    const ws = await getWorkspaceOrFail(slug);
    const pedido = await pedidoAResponder(ws.id, issue_id);
    // A ticket that did not come from the portal has no one to reply to.
    if (!pedido) {
      set.status = 404;
      return { detail: "This ticket did not come from the customer portal." };
    }
    await requireProjectAction(ws.id, pedido.issue.projectId, user.id, EProjectAction.COMMENT_CREATE);

    if (!estaConcluido(pedido)) {
      set.status = 400;
      return { detail: "Reply to the customer once the ticket is completed." };
    }
    if (await jaResolvido(issue_id)) {
      set.status = 409;
      return { detail: "This ticket has already been answered." };
    }

    const b = (body ?? {}) as any;
    const ctx = { pedido, autor: user, headers };
    if (b.pular) {
      set.status = 201;
      return dispensarResposta({ ...ctx, motivo: b.motivo });
    }

    const resposta = readRespostaEscrita(b);
    if (!resposta.texto) {
      set.status = 400;
      return { detail: "Write the reply to the customer or mark that you will complete without replying." };
    }
    set.status = 201;
    return { resposta: await registrarResposta({ ...ctx, resposta }) };
  });
