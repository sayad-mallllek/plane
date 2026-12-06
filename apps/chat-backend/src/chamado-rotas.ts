/**
 * Internal route that api-ts calls when a ticket is completed or cancelled:
 * the conversation that originated the ticket is closed with it (see `src/chamado.ts`).
 */

import { Elysia } from "elysia";
import { closeConversasDoChamado } from "@/chamado";
import { refuseServicoSemCredencial } from "@/servico-interno";

type Corpo = { grupo?: unknown; closed_by?: unknown };

const readTexto = (valor: unknown): string | null => (typeof valor === "string" && valor.trim() ? valor.trim() : null);

export const chamadoInternoModule = new Elysia().post(
  "/internal/chamados/:issueId/fechado/",
  async ({ params, headers, body, set }) => {
    const recusa = refuseServicoSemCredencial(headers, set);
    if (recusa) return recusa;
    const corpo = (body ?? {}) as Corpo;
    const encerradas = await closeConversasDoChamado({
      issueId: params.issueId,
      grupo: readTexto(corpo.grupo) ?? "",
      closedById: readTexto(corpo.closed_by),
    });
    return { encerradas };
  }
);
