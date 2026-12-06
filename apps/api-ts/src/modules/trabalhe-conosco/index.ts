/**
 * Public résumé submission: `/trabalhe-conosco?workspace=<slug>`.
 *
 * PUBLIC route, outside `/api/v1` (the `authPlugin` there is global): whoever arrives
 * here has no account and must not be able to become a user. The workspace decides whether it receives
 * (`curriculo_config.site_enabled`, turned on in the Résumés screen by whoever has
 * `curriculo.read`).
 *
 * Against bots: per-IP limit and honeypot field. The response is the same for bots and
 * for people, and never reveals whether the e-mail already sent a résumé before.
 */
import { Elysia } from "elysia";
import { curriculoService } from "@modules/curriculo";
import { isRoboNaIsca } from "@modules/curriculo/curriculo.rules";
import { espacoPeloSlug } from "@modules/portal/conta";
import { paginaTrabalheConosco } from "@modules/trabalhe-conosco/pagina";
import { respostaDaMarca } from "@utils/marca";
import { checkRateLimit } from "@utils/rate-limiter";

/** Submissions per IP per hour. A résumé is one per person; 5 is already generous. */
const ENVIOS = { max: 5, janelaMs: 60 * 60_000 };
/** Body ceiling: the PDF goes up to 10 MB, the rest is multipart slack. */
const TETO_DO_CORPO = 12 * 1024 * 1024;

const RECEBIDO = { detail: "Résumé received. Thank you for your interest." };
const FECHADO = "Applications are closed at the moment.";

type Headers = Record<string, string | undefined>;

const ipDaRequisicao = (headers: Headers): string =>
  (headers["x-forwarded-for"] ?? "").split(",")[0]?.trim() || headers["x-real-ip"] || "desconhecido";

const slugDaQuery = (query: unknown) => String((query as Record<string, unknown>)?.workspace ?? "").trim();

/** Workspace of the request with the configuration already resolved. `null` = nonexistent workspace. */
async function espacoDaInscricao(slug: string) {
  const espaco = await espacoPeloSlug(slug);
  if (!espaco) return null;
  const config = await curriculoService.readConfig(espaco.id);
  return { ...espaco, ...config };
}

export const trabalheConoscoModule = new Elysia({ prefix: "/trabalhe-conosco" })
  /**
   * Cuts off the giant upload BEFORE the API reads the body: on a public address,
   * sending 500 MB is the cheapest attack there is.
   */
  .onRequest(({ request, set }) => {
    const tamanho = Number(request.headers.get("content-length") ?? 0);
    if (!Number.isFinite(tamanho) || tamanho <= TETO_DO_CORPO) return;
    set.status = 413;
    return { detail: "The file exceeds the accepted limit. Send a PDF of up to 10 MB." };
  })

  // ── The page ───────────────────────────────────────────────────────────────
  .get("/", async ({ query, set }) => {
    const slug = slugDaQuery(query);
    const espaco = await espacoDaInscricao(slug);
    set.headers["content-type"] = "text/html; charset=utf-8";
    return paginaTrabalheConosco({
      nome: espaco?.name ?? "Work with us",
      workspace: slug,
      isAberto: espaco?.site_enabled === true,
      retencaoDias: espaco?.retention_days ?? 365,
    });
  })

  // ── The brand, served from here because the page is HTML from the API itself ───────────
  .get("/marca.png", () => respostaDaMarca())

  // ── Status, for anyone who wants to build the link elsewhere ────────────────
  .get("/api/config", async ({ query }) => {
    const espaco = await espacoDaInscricao(slugDaQuery(query));
    return { nome: espaco?.name ?? "Work with us", aberto: espaco?.site_enabled === true };
  })

  // ── The submission ────────────────────────────────────────────────────────────────
  .post("/api/inscricao", async ({ query, headers, body, set }) => {
    const espaco = await espacoDaInscricao(slugDaQuery(query));
    if (!espaco?.site_enabled) {
      set.status = 403;
      return { detail: FECHADO };
    }
    if (!checkRateLimit(`curriculo-site:${ipDaRequisicao(headers as Headers)}`, ENVIOS.max, ENVIOS.janelaMs)) {
      set.status = 429;
      return { detail: "Too many submissions from this computer. Try again later." };
    }
    const campos = (body ?? {}) as Record<string, unknown>;
    set.status = 201;
    // Bot gets the same response as someone who filled in correctly: saying "refused"
    // teaches the bot to try again without the honeypot.
    if (isRoboNaIsca(campos)) return RECEBIDO;

    const arquivo = campos.file;
    const pdf = arquivo instanceof Blob ? arquivo : null;
    const nome = arquivo instanceof File ? arquivo.name : "curriculo.pdf";
    await curriculoService.createDoSite(espaco.id, campos, pdf, nome);
    return RECEBIDO;
  });
