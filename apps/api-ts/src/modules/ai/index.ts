import prisma from "@db";
import {authPlugin} from "@middleware/auth";
import {chatComplete} from "@modules/ai/cliente-de-chat";
import {escolherMelhorador, type PropostaDeMelhoria} from "@modules/ai/melhoria-de-texto";
import {projetoDoChamado} from "@modules/ia-requisitos/contexto";
import {normalizarCampoDeMelhoria} from "@modules/ia-requisitos/tipos";
import {AUDIT_ACTIONS, AUDIT_ENTITIES, recordAudit} from "@utils/audit";
import {paginate} from "@utils/pagination";
import {EProjectAction, requireProjectAnyAction, requireWorkspaceAction} from "@utils/permission-checks";
import {getWorkspaceOrFail, requireWorkspaceMember} from "@utils/workspace";
import Elysia from "elysia";

/** Who can open a ticket in the project — the same bar as the sibling AI routes. */
const PODE_ABRIR_CHAMADO = [EProjectAction.ISSUE_CREATE, EProjectAction.INTAKE_CREATE];

function comoId(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

/** What the route says when the service answered, but with no proposal at all. */
const SEM_PROPOSTA = "The AI did not propose any change for this text.";

/**
 * The "Improve with AI" response, in the shape the diff screen consumes.
 *
 * `response` and `original` remain where they always were — the AI text and the
 * author's, side by side. What is added is what allows CHOOSING between the two:
 *
 *  - `mudou` — there was a proposal. `false` is the honest case of the service not having
 *    produced anything, and comes with `detail` saying so in plain words, because
 *    returning the text untouched under a success notice is lying to whoever clicked.
 *  - `avisos` — the guard's suspicions (`perdidos`, `inventados`). They inform the
 *    decision; they do **not** veto the proposal, and so change nothing here.
 *  - `aceitacao` — the score before → after, or `null` when there was no score. It is
 *    a reference beside the diff, never a verdict: the route does not compare the score to
 *    any minimum, does not decide "it is already good" and does not discard a proposal.
 *
 * No judgment lives on the server: it delivers the proposal and the data, and whoever
 * wrote the text decides.
 */
function corpoDaMelhoria(proposta: PropostaDeMelhoria, original: string) {
  return {
    response: proposta.html,
    original,
    mudou: proposta.mudou,
    avisos: proposta.avisos,
    aceitacao: proposta.aceitacao,
    // When the service explains why it did not propose — "the document does not fit
    // entirely in the model" —, its explanation is worth more than the fallback sentence:
    // it says what to do, and the generic one only says it did not work.
    ...(proposta.mudou ? {} : {detail: proposta.detail || SEM_PROPOSTA}),
  };
}

/**
 * Where to hang the LGPD trail: the ticket when it exists, the project when only
 * it is known, and the workspace when the screen sent only the text —
 * which is the button's case today.
 */
function alvoDaTrilha(workspaceId: string, projectId: string | null, issueId: string | null) {
  if (issueId) return {entity: AUDIT_ENTITIES.ISSUE, entityId: issueId};
  if (projectId) return {entity: AUDIT_ENTITIES.PROJECT, entityId: projectId};
  return {entity: AUDIT_ENTITIES.WORKSPACE, entityId: workspaceId};
}

// Serialize a provider to the snake_case shape the frontend (and our POST/PATCH
// bodies) use. The api key is NEVER returned — only a boolean flag — so the edit
// form starts with an empty key field and an unchanged key is preserved.
function serializeProvider(p: any) {
  return {
    id: p.id,
    name: p.name,
    provider_type: p.providerType,
    base_url: p.baseUrl ?? null,
    default_model: p.defaultModel ?? null,
    timeout_secs: p.timeoutSecs ?? 30,
    is_active: p.isActive,
    is_default: p.isDefault,
    has_api_key: !!p.apiKey,
    // For "custom" providers: how to parse the response (openai | ollama | anthropic | text).
    response_format: (p.metadata as any)?.response_format ?? "openai",
    created_at: p.createdAt ?? null,
  };
}

export const aiModule = new Elysia({prefix: "/workspaces/:slug"})
  .use(authPlugin)

  // ── AI Provider Management ─────────────────────────────────────────────────

  .get("/ai-providers/", async ({params: {slug}, user, query}) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceAction(ws.id, user.id, EProjectAction.AI_CONFIG);
    const where = {workspaceId: ws.id, deletedAt: null};
    return paginate({
      query: async (skip, take) =>
        (
          await prisma.aiProvider.findMany({
            where,
            skip,
            take,
            select: {
              id: true,
              name: true,
              providerType: true,
              baseUrl: true,
              defaultModel: true,
              timeoutSecs: true,
              isActive: true,
              isDefault: true,
              apiKey: true,
              metadata: true,
              createdAt: true,
            },
            orderBy: {name: "asc"},
          })
        ).map(serializeProvider),
      count: () => prisma.aiProvider.count({where}),
      cursor: query.cursor as string | undefined,
    });
  })

  .post("/ai-providers/", async ({params: {slug}, body, user, set}) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceAction(ws.id, user.id, EProjectAction.AI_CONFIG);
    const b = body as any;
    if (!b.name || !b.provider_type) {
      set.status = 400;
      return {detail: "name and provider_type are required."};
    }

    // If setting as default, unset others
    if (b.is_default) {
      await prisma.aiProvider.updateMany({where: {workspaceId: ws.id, deletedAt: null}, data: {isDefault: false}});
    }

    try {
      const provider = await prisma.aiProvider.create({
        data: {
          workspaceId: ws.id,
          name: b.name,
          providerType: b.provider_type,
          baseUrl: b.base_url ?? null,
          apiKey: b.api_key ?? null,
          defaultModel: b.default_model ?? null,
          timeoutSecs: b.timeout_secs ?? 30,
          isActive: b.is_active ?? true,
          isDefault: b.is_default ?? false,
          metadata: {...(b.metadata ?? {}), ...(b.response_format ? {response_format: b.response_format} : {})},
          createdById: user.id,
        },
      });
      set.status = 201;
      return serializeProvider(provider);
    } catch (e: any) {
      if (e?.code === "P2002") {
        set.status = 409;
        return {detail: "An AI provider with this name already exists."};
      }
      throw e;
    }
  })

  .get("/ai-providers/:provider_id/", async ({params: {slug, provider_id}, user}) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceAction(ws.id, user.id, EProjectAction.AI_CONFIG);
    const p = await prisma.aiProvider.findFirstOrThrow({where: {id: provider_id, workspaceId: ws.id, deletedAt: null}});
    return serializeProvider(p);
  })

  .patch("/ai-providers/:provider_id/", async ({params: {slug, provider_id}, body, user}) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceAction(ws.id, user.id, EProjectAction.AI_CONFIG);
    const b = body as any;
    if (b.is_default) {
      await prisma.aiProvider.updateMany({where: {workspaceId: ws.id, deletedAt: null}, data: {isDefault: false}});
    }
    const data: any = {};
    if (b.name !== undefined) data.name = b.name;
    if (b.base_url !== undefined) data.baseUrl = b.base_url;
    // Only overwrite the key when a non-empty value is sent (the edit form leaves
    // it blank to keep the existing key — never send "" or it would be wiped).
    if (typeof b.api_key === "string" && b.api_key.trim() !== "") data.apiKey = b.api_key;
    if (b.default_model !== undefined) data.defaultModel = b.default_model;
    if (b.timeout_secs !== undefined) data.timeoutSecs = b.timeout_secs;
    if (b.is_active !== undefined) data.isActive = b.is_active;
    if (b.is_default !== undefined) data.isDefault = b.is_default;
    if (b.response_format !== undefined) {
      const current = await prisma.aiProvider.findUnique({where: {id: provider_id}, select: {metadata: true}});
      data.metadata = {...((current?.metadata as any) ?? {}), response_format: b.response_format};
    }
    const p = await prisma.aiProvider.update({where: {id: provider_id}, data});
    return serializeProvider(p);
  })

  .delete("/ai-providers/:provider_id/", async ({params: {slug, provider_id}, user, set}) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceAction(ws.id, user.id, EProjectAction.AI_CONFIG);
    await prisma.aiProvider.update({where: {id: provider_id}, data: {deletedAt: new Date()}});
    set.status = 204;
    return null;
  })

  // ── AI Features (issue assistant) ─────────────────────────────────────────

  .post("/ai-assistant/", async ({params: {slug}, body, user, set}) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);

    const provider = await prisma.aiProvider.findFirst({
      where: {workspaceId: ws.id, isDefault: true, isActive: true, deletedAt: null},
    });
    if (!provider) {
      set.status = 400;
      return {detail: "No active AI provider configured."};
    }

    const b = body as any;
    const task = b.task ?? "summarize"; // summarize | suggest_description | suggest_label | suggest_assignee
    const content = b.content ?? b.issue_description ?? "";

    try {
      const response = await callAiProvider(provider, task, content);
      return {response, task, model: provider.defaultModel};
    } catch (e: any) {
      set.status = 502;
      return {detail: `AI provider error: ${e.message}`};
    }
  })

  // ── Improve with AI ────────────────────────────────────────────────────────
  // The route only orchestrates: who improves the text — the provider registered by the
  // workspace or the requirements AI — is chosen in `melhoria-de-texto.ts`.
  //
  // It also does not JUDGE the proposal (Part 3 of the contract): it delivers the AI
  // text, the author's, the guard warnings and the score before → after, and whoever decides
  // whether to apply it is whoever wrote it.

  .post("/ai-assistant/improve-text/", async ({params: {slug}, body, user, headers, set}) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);

    const b = (body ?? {}) as any;
    const inputHtml: string = typeof b.content === "string" ? b.content : "";
    if (!inputHtml || inputHtml === "<p></p>") {
      set.status = 400;
      return {detail: "No text to improve."};
    }

    // The screen still sends only the text; when it sends the ticket, the context comes from
    // the database — and then the project permission starts to apply, as in the sibling routes.
    const issueId = comoId(b.issue_id);
    const projectId = comoId(b.project_id) ?? (issueId ? await projetoDoChamado(ws.id, issueId) : null);
    if (projectId) await requireProjectAnyAction(ws.id, projectId, user.id, PODE_ABRIR_CHAMADO);

    const melhorador = await escolherMelhorador({
      workspaceId: ws.id,
      campo: normalizarCampoDeMelhoria(b.campo),
      html: inputHtml,
      daTela: b.context ?? {},
      projectId,
      issueId,
    });
    if (!melhorador) {
      set.status = 400;
      return {detail: "No AI provider configured. Go to Settings → AI Providers."};
    }

    // LGPD: the ticket text is leaving the application. It is recorded that
    // it left, where to and how much — never what left.
    const alvo = alvoDaTrilha(ws.id, projectId, issueId);
    recordAudit({
      workspaceId: ws.id,
      ...alvo,
      action: AUDIT_ACTIONS.EXPORT,
      actor: user,
      headers,
      metadata: melhorador.trilha,
    });

    try {
      const proposta = await melhorador.melhorar();
      // Nothing arrived: the service failed or answered empty. Whoever clicked is
      // waiting, so the failure shows — it does not become a silent "improved".
      if (!proposta.html) {
        // An explained refusal is not a failure: the service read the text and said why
        // it does not propose. This arrives as a note ("No proposal"), not as an error —
        // 502 would make the screen say "AI error" for a correct answer.
        if (proposta.detail) return corpoDaMelhoria(proposta, inputHtml);
        set.status = 502;
        return {detail: "The AI did not return an improved text. Please try again shortly."};
      }
      return corpoDaMelhoria(proposta, inputHtml);
    } catch (e: any) {
      set.status = 502;
      return {detail: `AI provider error: ${e.message}`};
    }
  })

  .post("/projects/:project_id/ai-assistant/", async ({params: {slug, project_id}, body, user, set}) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);

    const provider = await prisma.aiProvider.findFirst({
      where: {workspaceId: ws.id, isDefault: true, isActive: true, deletedAt: null},
    });
    if (!provider || !provider.apiKey) {
      set.status = 400;
      return {detail: "No active AI provider configured."};
    }

    const b = body as any;
    const task = b.task ?? "summarize";
    const content = b.content ?? "";

    try {
      const response = await callAiProvider(provider, task, content);
      return {response, task, model: provider.defaultModel};
    } catch (e: any) {
      set.status = 502;
      return {detail: `AI provider error: ${e.message}`};
    }
  });

// Single-prompt helper used by the simpler assistant endpoints.
async function callAiProvider(provider: any, task: string, content: string): Promise<string> {
  const prompts: Record<string, string> = {
    summarize: `Summarize this issue/task in 2-3 sentences:\n\n${content}`,
    suggest_description: `Write a clear, detailed description for this task:\n\n${content}`,
    generate_documentation: `Generate technical documentation for this:\n\n${content}`,
    suggest_response: `Suggest a helpful response to this support ticket:\n\n${content}`,
    improve_text: `You are a professional writing assistant. Improve the text below: fix spelling and grammar errors, improve clarity and professionalism, keeping the same meaning and language. Return ONLY the improved text, with no additional explanations.\n\n${content}`,
    // For improve_text_with_context the caller builds the full prompt and passes it as content
    improve_text_with_context: content,
  };
  const prompt = prompts[task] ?? `${task}:\n\n${content}`;
  return chatComplete(provider, [{role: "user", content: prompt}]);
}
