import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { swagger } from "@elysiajs/swagger";

import { projectModule } from "@modules/project";
import { chatChamadoModule } from "@modules/chat-chamado";
import { solicitacaoModule } from "@modules/solicitacao";
import { wikiSugestoesModule } from "@modules/wiki-sugestoes";
import { stateModule } from "@modules/state";
import { labelModule, issueLabelModule } from "@modules/label";
import { cycleModule } from "@modules/cycle";
import { archivedIssuesModule, issueModule } from "@modules/issue";
import { memberModule } from "@modules/member";
import { moduleModule } from "@modules/module";
import { pageModule } from "@modules/page";
import { workspaceModule } from "@modules/workspace";
import { userModule } from "@modules/user";
import { authModule, sessionAuthModule } from "@modules/auth";
import { entityModule } from "@modules/entity";
import { entityContactModule } from "@modules/entity-contact";
import { emailConfigModule } from "@modules/email-config";
import { freezeModule } from "@modules/freeze";
import { memberAccountModule } from "@modules/member-account";
// assetModule imported below (combined with v2)
import { inviteModule } from "@modules/invite";
import { analyticsModule } from "@modules/analytics";
import { advanceAnalyticsModule } from "@modules/analytics/advance";
import { homeModule } from "@modules/home";
import { webhookModule } from "@modules/webhook";
import { notificationModule } from "@modules/notification";
import { gitIntegrationModule } from "@modules/integration/git";
import { slackIntegrationModule } from "@modules/integration/slack";
import { aiModule } from "@modules/ai";
import { iaRequisitosModule } from "@modules/ia-requisitos";
import { premiumModule } from "@modules/premium";
import { instanceModule } from "@modules/instance";
import { estimateModule } from "@modules/estimate";
import { workItemModule, workItemPorIdentificadorModule } from "@modules/work-item";
import { assetModule, assetV2Module, userAssetV2Module } from "@modules/asset";
import { intakeWorkItemModule } from "@modules/intake-work-item";
import { technicalVisitModule } from "@modules/technical-visit";
import { reportsModule } from "@modules/reports";
import { reportsDeChamadosModule } from "@modules/reports/rotas-de-chamados";
import { painelDeTvModule } from "@modules/painel-tv/rotas-de-gestao";
import { painelDaTvModule } from "@modules/painel-tv/rotas-da-tv";
import { customWidgetModule } from "@modules/custom-widget";
import { customWebhookModule } from "@modules/custom-webhook";
import { widgetModule } from "@modules/widget";
import { widgetSdkGatewayModule } from "@modules/widget-sdk-gateway";
import { pluginRegistryModule } from "@modules/plugin-registry";
import { pluginGestaoModule } from "@modules/plugin-registry/gestao";
import { pluginSdkGatewayModule } from "@modules/plugin-sdk-gateway";
import { auditModule } from "@modules/audit";
import { portalAdminModule, portalChamadoModule, portalModule, portalRespostaModule } from "@modules/portal";
import { trabalheConoscoModule } from "@modules/trabalhe-conosco";
import { rolesModule } from "@modules/roles";
import { realtimeModule } from "@modules/realtime";
import { buildErrorBody, type HttpError } from "@utils/field-error";
import { muralModule } from "@modules/mural";
import { posAtendimentoModule } from "@modules/pos-atendimento";
import { ouvidoriaModule } from "@modules/ouvidoria";
import { bancoAnexoModule } from "@modules/banco-anexo";
import { denunciaModule } from "@modules/denuncia";
import { curriculoModule, scheduleExpurgoDeCurriculos } from "@modules/curriculo";
import { contatoEmailModule } from "@modules/contato-email";
import { linksUteisModule } from "@modules/links-uteis";
import { internoChatModule } from "@modules/interno-chat";

const PORT = Number(process.env.PORT ?? 8001);

const corsConfig = cors({
  origin: (process.env.CORS_ALLOWED_ORIGINS ?? "http://localhost:3000").split(","),
  credentials: true,
});

function errorHandler({ code, error, set }: any) {
  if (error && typeof error === "object" && "status" in error) {
    set.status = (error as any).status;
    return buildErrorBody(error as HttpError);
  }
  if (code === "NOT_FOUND") {
    set.status = 404;
    return { detail: "Not found." };
  }
  if (code === "VALIDATION") {
    set.status = 400;
    return { detail: "Invalid request data.", errors: (error as any)?.message };
  }
  // Prisma errors that have a direct HTTP equivalent. Without this, looking up a
  // missing record (findFirstOrThrow/update) becomes a 500 instead of a 404.
  const prismaCode = (error as any)?.code;
  if (prismaCode === "P2025") {
    set.status = 404;
    return { detail: "Not found." };
  }
  if (prismaCode === "P2002") {
    set.status = 409;
    return { detail: "Record already exists." };
  }
  if (prismaCode === "P2003") {
    set.status = 400;
    return { detail: "Invalid reference." };
  }
  const msg = error?.message ?? "";
  if (msg.includes("Authentication credentials") || msg.includes("Not authenticated")) {
    set.status = 401;
    return { detail: msg };
  }
  set.status = 500;
  console.error("[error]", error);
  return { detail: "Internal server error." };
}

// ── Auth routes live at /auth/* (no /api/v1 prefix) ──────────────────────────
const authApp = new Elysia().use(corsConfig).onError(errorHandler).use(sessionAuthModule);

// ── All other API routes live at /api/v1/* ────────────────────────────────────
const apiApp = new Elysia({ prefix: "/api/v1" })
  .use(corsConfig)
  .use(
    swagger({
      path: "/schema",
      documentation: {
        info: { title: "Plane API", version: "1.0.0", description: "Plane TypeScript API — full CE + Premium parity" },
        components: { securitySchemes: { ApiKeyAuth: { type: "apiKey", in: "header", name: "X-Api-Key" } } },
        security: [{ ApiKeyAuth: [] }],
      },
    })
  )
  .onError(errorHandler)
  .get("/health/", () => ({ status: "ok", version: "1.0.0" }))

  // ── Timezones ─────────────────────────────────────────────────────────────────
  .get("/timezones/", () => {
    // Returns { timezones: TTimezoneObject[] } as expected by the frontend
    const TZ_DATA: Array<{ value: string; label: string; utc_offset: string; gmt_offset: string }> = [
      { value: "America/Noronha", label: "Noronha", utc_offset: "UTC-02:00", gmt_offset: "GMT-2" },
      { value: "America/Sao_Paulo", label: "São Paulo", utc_offset: "UTC-03:00", gmt_offset: "GMT-3" },
      { value: "America/Bahia", label: "Bahia", utc_offset: "UTC-03:00", gmt_offset: "GMT-3" },
      { value: "America/Fortaleza", label: "Fortaleza", utc_offset: "UTC-03:00", gmt_offset: "GMT-3" },
      { value: "America/Recife", label: "Recife", utc_offset: "UTC-03:00", gmt_offset: "GMT-3" },
      { value: "America/Maceio", label: "Maceió", utc_offset: "UTC-03:00", gmt_offset: "GMT-3" },
      { value: "America/Belem", label: "Belém", utc_offset: "UTC-03:00", gmt_offset: "GMT-3" },
      { value: "America/Cuiaba", label: "Cuiabá", utc_offset: "UTC-04:00", gmt_offset: "GMT-4" },
      { value: "America/Porto_Velho", label: "Porto Velho", utc_offset: "UTC-04:00", gmt_offset: "GMT-4" },
      { value: "America/Manaus", label: "Manaus", utc_offset: "UTC-04:00", gmt_offset: "GMT-4" },
      { value: "America/Boa_Vista", label: "Boa Vista", utc_offset: "UTC-04:00", gmt_offset: "GMT-4" },
      { value: "America/Rio_Branco", label: "Rio Branco", utc_offset: "UTC-05:00", gmt_offset: "GMT-5" },
      { value: "UTC", label: "UTC", utc_offset: "UTC+00:00", gmt_offset: "GMT+0" },
      { value: "America/New_York", label: "New York", utc_offset: "UTC-05:00", gmt_offset: "GMT-5" },
      { value: "America/Chicago", label: "Chicago", utc_offset: "UTC-06:00", gmt_offset: "GMT-6" },
      { value: "America/Denver", label: "Denver", utc_offset: "UTC-07:00", gmt_offset: "GMT-7" },
      { value: "America/Los_Angeles", label: "Los Angeles", utc_offset: "UTC-08:00", gmt_offset: "GMT-8" },
      { value: "America/Toronto", label: "Toronto", utc_offset: "UTC-05:00", gmt_offset: "GMT-5" },
      { value: "America/Mexico_City", label: "Mexico City", utc_offset: "UTC-06:00", gmt_offset: "GMT-6" },
      { value: "America/Buenos_Aires", label: "Buenos Aires", utc_offset: "UTC-03:00", gmt_offset: "GMT-3" },
      { value: "America/Lima", label: "Lima", utc_offset: "UTC-05:00", gmt_offset: "GMT-5" },
      { value: "America/Bogota", label: "Bogotá", utc_offset: "UTC-05:00", gmt_offset: "GMT-5" },
      { value: "America/Santiago", label: "Santiago", utc_offset: "UTC-03:00", gmt_offset: "GMT-3" },
      { value: "Europe/London", label: "London", utc_offset: "UTC+00:00", gmt_offset: "GMT+0" },
      { value: "Europe/Paris", label: "Paris", utc_offset: "UTC+01:00", gmt_offset: "GMT+1" },
      { value: "Europe/Berlin", label: "Berlin", utc_offset: "UTC+01:00", gmt_offset: "GMT+1" },
      { value: "Europe/Madrid", label: "Madrid", utc_offset: "UTC+01:00", gmt_offset: "GMT+1" },
      { value: "Europe/Rome", label: "Rome", utc_offset: "UTC+01:00", gmt_offset: "GMT+1" },
      { value: "Europe/Moscow", label: "Moscow", utc_offset: "UTC+03:00", gmt_offset: "GMT+3" },
      { value: "Europe/Istanbul", label: "Istanbul", utc_offset: "UTC+03:00", gmt_offset: "GMT+3" },
      { value: "Asia/Dubai", label: "Dubai", utc_offset: "UTC+04:00", gmt_offset: "GMT+4" },
      { value: "Asia/Kolkata", label: "Kolkata", utc_offset: "UTC+05:30", gmt_offset: "GMT+5:30" },
      { value: "Asia/Bangkok", label: "Bangkok", utc_offset: "UTC+07:00", gmt_offset: "GMT+7" },
      { value: "Asia/Singapore", label: "Singapore", utc_offset: "UTC+08:00", gmt_offset: "GMT+8" },
      { value: "Asia/Shanghai", label: "Shanghai", utc_offset: "UTC+08:00", gmt_offset: "GMT+8" },
      { value: "Asia/Seoul", label: "Seoul", utc_offset: "UTC+09:00", gmt_offset: "GMT+9" },
      { value: "Asia/Tokyo", label: "Tokyo", utc_offset: "UTC+09:00", gmt_offset: "GMT+9" },
      { value: "Africa/Cairo", label: "Cairo", utc_offset: "UTC+02:00", gmt_offset: "GMT+2" },
      { value: "Africa/Johannesburg", label: "Johannesburg", utc_offset: "UTC+02:00", gmt_offset: "GMT+2" },
      { value: "Australia/Sydney", label: "Sydney", utc_offset: "UTC+10:00", gmt_offset: "GMT+10" },
      { value: "Pacific/Auckland", label: "Auckland", utc_offset: "UTC+12:00", gmt_offset: "GMT+12" },
    ];
    return { timezones: TZ_DATA };
  })

  // ── Unsplash stub (not configured) ────────────────────────────────────────────
  .get("/unsplash/", () => ({ results: [], total: 0, total_pages: 0 }))

  // ── Workspace slug availability (called at /api/workspace-slug-check/) ────────
  .get("/workspace-slug-check/", async ({ query }) => {
    const slug = (query.slug as string | undefined)?.toLowerCase();
    if (!slug) return { status: false };
    const RESTRICTED = ["admin", "api", "auth", "plane", "god-mode", "spaces", "home", "login", "signup", "settings"];
    const taken =
      RESTRICTED.includes(slug) ||
      (await (await import("@db")).default.workspace.findFirst({ where: { slug } })) !== null;
    return { status: !taken };
  })
  .use(instanceModule)
  .use(workspaceModule)
  .use(userModule)
  .use(authModule) // API token management (/users/api-tokens/)
  .use(projectModule)
  // Ticket opened from a chat conversation (transcript + files).
  .use(chatChamadoModule)
  .use(solicitacaoModule)
  // Wiki pages similar to the problem, in the open-request modal.
  .use(wikiSugestoesModule)
  .use(stateModule)
  .use(labelModule)
  .use(issueLabelModule)
  .use(cycleModule)
  .use(moduleModule)
  .use(issueModule)
  .use(archivedIssuesModule)
  .use(pageModule)
  .use(memberModule)
  .use(entityModule)
  .use(entityContactModule)
  .use(assetModule)
  .use(inviteModule)
  .use(analyticsModule)
  .use(advanceAnalyticsModule)
  .use(homeModule)
  .use(webhookModule)
  .use(notificationModule)
  .use(gitIntegrationModule)
  .use(slackIntegrationModule)
  .use(aiModule)
  .use(iaRequisitosModule)
  .use(premiumModule)
  .use(estimateModule)
  .use(workItemModule)
  // Resolves "ESIC-150" → ticket. This is the endpoint of the frontend /browse/ route,
  // used by every notification link.
  .use(workItemPorIdentificadorModule)
  .use(assetV2Module)
  .use(userAssetV2Module)
  .use(intakeWorkItemModule)
  .use(technicalVisitModule)
  .use(reportsModule)
  .use(reportsDeChamadosModule)
  // Management of keys and columns of the TV panels (panel.manage).
  .use(painelDeTvModule)
  // rolesModule MUST be registered before the SDK gateways: those use a
  // `.derive({ as: "global" })` widget-auth hook that leaks to any module mounted
  // after them, which would make /roles/ demand an X-Widget-Id header.
  .use(auditModule)
  .use(emailConfigModule)
  .use(freezeModule)
  .use(memberAccountModule)
  .use(portalAdminModule)
  .use(portalRespostaModule)
  .use(portalChamadoModule)
  .use(rolesModule)
  // Mounted before the SDK gateways so their global widget-auth hook doesn't leak
  // onto the SSE stream (see the rolesModule note above).
  .use(realtimeModule)
  .use(muralModule)
  .use(posAtendimentoModule)
  // Ombudsman, internal anonymous report, résumés and email list (W15).
  .use(ouvidoriaModule)
  .use(bancoAnexoModule)
  .use(denunciaModule)
  .use(curriculoModule)
  .use(contatoEmailModule)
  // Useful links: the workspace's public addresses gathered on one page (W21).
  .use(linksUteisModule)
  .use(customWidgetModule)
  .use(customWebhookModule)
  .use(widgetModule)
  // pluginRegistryModule (serves /plugins/active etc.) MUST be mounted before the
  // SDK gateways — their global widget-auth hook would otherwise leak onto it and
  // make /plugins/active demand an X-Widget-Id header.
  .use(pluginRegistryModule)
  // Workspace settings > Plugins (plugin.manage).
  .use(pluginGestaoModule)
  .use(widgetSdkGatewayModule)
  .use(pluginSdkGatewayModule);

// ── Compose into root app ────────────────────────────────────────────────────
// The app is mounted without listening on a port. Only the process run as a script opens the
// socket — so tests can import `app` and call `app.handle(request)`
// in the SAME process, which brings `src/modules/*` into the coverage measurement
// (over HTTP against another process, the handlers run but are not measured).
/**
 * Same shielding as the chat: an uncaptured rejection ends the process in Bun
 * and takes the whole API with it. Logs with context and stays up — the cause is
 * fixed where it is, not by taking everyone down.
 */
for (const evento of ["unhandledRejection", "uncaughtException"] as const) {
  process.on(evento, (erro: unknown) => {
    console.error(`[${evento}] the API stayed up despite:`, erro);
  });
}

// ── Customer portal: outside /api/v1 ───────────────────────────────────────
// The address belongs to the client, not the integration: `/portal?workspace=quality` is what
// goes in the official letter and the email footer. It is also not a product route
// — it does not use `authPlugin` and does not know the Plane badge.
const portalApp = new Elysia().use(corsConfig).onError(errorHandler).use(portalModule);

// ── Work with us: public résumé submission, also outside /api/v1 ─
const trabalheConoscoApp = new Elysia().use(corsConfig).onError(errorHandler).use(trabalheConoscoModule);

// ── Chat bot internal routes: service authentication, no user ─────
// Mounted BEFORE apiApp: the `authPlugin` there is global and would start requiring
// a logged-in user on every route registered after it.
const internoApp = new Elysia().onError(errorHandler).use(internoChatModule);

// ── TV panels: panel key OR session, never the global `authPlugin` ────
// Mounted BEFORE `apiApp` for the same reason as the internal routes: the `authPlugin`
// there would require a logged-in user, and the TV has no login.
const painelApp = new Elysia().use(corsConfig).onError(errorHandler).use(painelDaTvModule);

export const app = new Elysia().use(authApp).use(portalApp).use(trabalheConoscoApp).use(internoApp).use(painelApp).use(apiApp);

if (import.meta.main) {
  app.listen(PORT);
  console.log(`🚀 Plane API running on http://localhost:${PORT}/api/v1`);
  console.log(`🔐 Auth endpoints: http://localhost:${PORT}/auth/`);
  console.log(`📖 Swagger: http://localhost:${PORT}/api/v1/schema`);
}

// Daily purge of résumés past their retention period (LGPD).
if (import.meta.main) scheduleExpurgoDeCurriculos();

// System roles written to every workspace, and new catalog actions carried over
// to the existing roles (idempotent; admin edits survive).
if (import.meta.main) {
  import("@utils/seed-funcoes")
    .then(({ seedWorkflowRolesForAllWorkspaces }) => seedWorkflowRolesForAllWorkspaces())
    .then((n) => console.log(`🛡️  Roles synced in ${n} workspace(s)`))
    .catch((e) => console.warn("🛡️  Failed to sync roles:", e?.message ?? e));
}

// Ensure full-text search extensions/indexes exist (idempotent, best-effort).
// Skip the ANALYZE pass on boot to keep startup cheap; the reindex route runs it.
import("@utils/search")
  .then(({ ensureSearchIndexes }) => ensureSearchIndexes(false))
  .then((r) => {
    if (r.ok) console.log("🔎 Search indexes ready");
    else console.warn("🔎 Search index setup had errors:", r.errors);
    return r;
  })
  .catch((e) => console.warn("🔎 Search index setup failed:", e?.message ?? e));

export type App = typeof app;
