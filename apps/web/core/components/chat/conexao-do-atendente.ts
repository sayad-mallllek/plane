/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * The agent connection to the chat, in one place.
 *
 * This code lived inside the chat screen. Now the whole system keeps
 * presence open (whoever enters Plane is already online for the queue), and the two
 * ends must speak the SAME protocol: same ticket, same ping reply
 * and the same reconnection. Two copies would diverge at the first fix, and the one that
 * diverged would leave the agent offline without anyone noticing.
 */

import { delayDaReconexao } from "@/components/chat/regras-de-presenca";

export type EstadoDaConexao = "conectando" | "conectado" | "reconectando";

export type OpcoesDaConexao = {
  /** REST base of the chat, where the ticket comes from. */
  apiUrl: string;
  /** WebSocket address of the chat. */
  wsUrl: string;
  workspaceSlug: string;
  /** An event arrived from the server (the ping is answered here and does not arrive). */
  onEvento: (evento: any) => void;
  /** The connection opened or reopened. It is time to re-subscribe what was open. */
  onAbriu?: (enviar: (payload: unknown) => void) => void;
  onEstado?: (estado: EstadoDaConexao) => void;
};

export type ConexaoDoAtendente = {
  enviar: (payload: unknown) => void;
  fechar: () => void;
};

/**
 * Short ticket for the WebSocket.
 *
 * The Plane cookie works on REST, but it cannot be counted on reaching the
 * Bun WebSocket upgrade (proxy in the middle, cookie from another domain). REST
 * swaps the cookie for a ticket and the ticket goes in the URL.
 */
export async function findTicketDoChat(apiUrl: string, workspaceSlug: string): Promise<string | null> {
  try {
    const resposta = await fetch(`${apiUrl}/workspaces/${encodeURIComponent(workspaceSlug)}/ws-ticket/`, {
      credentials: "include",
    });
    if (!resposta.ok) return null;
    const dados = await resposta.json();
    return dados.ticket ?? null;
  } catch {
    return null;
  }
}

/** Normal close: requested by whoever opened it, not a drop. Does not reconnect. */
const FECHAMENTO_NORMAL = 1000;

export function abrirConexaoDoAtendente(opcoes: OpcoesDaConexao): ConexaoDoAtendente {
  let socket: WebSocket | null = null;
  let parado = false;
  let tentativa = 0;
  let agendamento: ReturnType<typeof setTimeout> | null = null;

  const enviar = (payload: unknown) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
  };

  const conectar = async () => {
    if (parado) return;
    opcoes.onEstado?.(tentativa === 0 ? "conectando" : "reconectando");
    const ticket = await findTicketDoChat(opcoes.apiUrl, opcoes.workspaceSlug);
    if (parado) return;

    const endereco =
      `${opcoes.wsUrl}?workspace=${encodeURIComponent(opcoes.workspaceSlug)}` +
      (ticket ? `&ticket=${encodeURIComponent(ticket)}` : "");

    socket = new WebSocket(endereco);

    socket.addEventListener("open", () => {
      tentativa = 0;
      opcoes.onEstado?.("conectado");
      opcoes.onAbriu?.(enviar);
    });

    socket.addEventListener("message", (evento) => {
      const mensagem = JSON.parse(evento.data);
      // The server drops whoever does not answer the ping: without this the presence drops
      // on its own at every heartbeat round.
      if (mensagem.type === "ping") return enviar({ type: "pong" });
      opcoes.onEvento(mensagem);
    });

    socket.addEventListener("close", (evento) => {
      if (parado || evento.code === FECHAMENTO_NORMAL) return;
      tentativa += 1;
      opcoes.onEstado?.("reconectando");
      agendamento = setTimeout(() => void conectar(), delayDaReconexao(tentativa));
    });
  };

  void conectar();

  return {
    enviar,
    fechar: () => {
      parado = true;
      if (agendamento) clearTimeout(agendamento);
      socket?.close(FECHAMENTO_NORMAL, "encerrado");
      socket = null;
    },
  };
}
