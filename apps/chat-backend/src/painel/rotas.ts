/**
 * Internal route of the support TV panel.
 *
 * The caller is api-ts, AFTER checking the panel key (or the session of
 * whoever is logged in). That is why authentication here is SERVICE-level
 * (`X-Service-Token` = `CHAT_SERVICE_TOKEN`), the same secret the chat bot
 * already uses to talk to api-ts, and not a second copy of the key
 * rule: the key rule lives in a single place.
 *
 * Without the secret configured the route is OFF (503): an empty token is never valid
 * as a token.
 */

import { Elysia } from "elysia";
import { readPainelDeAtendimento } from "@/painel/painel.service";
import { refuseServicoSemCredencial } from "@/servico-interno";

type Set = { status?: number | string };

export const painelModule = new Elysia().get(
  "/internal/painel/:slug/atendimento/",
  async ({
    params,
    headers,
    set,
  }: {
    params: Record<string, string>;
    headers: Record<string, string | undefined>;
    set: Set;
  }) => refuseServicoSemCredencial(headers, set) ?? readPainelDeAtendimento(params.slug!)
);
