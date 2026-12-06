/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Screen rules for the agent tools (no React, testable): readable time,
 * canned phrase in the draft and its groups, customer technical data,
 * field error coming from the chat-backend, the paused-alert notice, the conversation's
 * system in the selector and the list after a transfer.
 */

import type { ErroDoChat, FrasePronta } from "@/services/atendente.service";

export function formatSegundos(segundos: number | null | undefined): string {
  if (segundos === null || segundos === undefined) return "-";
  if (segundos < 60) return `${segundos} s`;
  const minutos = Math.round(segundos / 60);
  if (minutos < 60) return `${minutos} min`;
  return `${Math.floor(minutos / 60)} h ${String(minutos % 60).padStart(2, "0")} min`;
}

/** The phrase goes at the end of what the agent has already typed. */
export const insertFrase = (rascunho: string, frase: string): string =>
  rascunho.trim() ? `${rascunho.trimEnd()} ${frase}` : frase;

/** Labels of the technical data, in the order they appear in the panel. */
const ROTULOS_DO_CLIENTE: [campo: string, rotulo: string][] = [
  ["versao", "System version"],
  ["computador", "Computer"],
  ["navegador", "Browser"],
  ["so", "Operating system"],
  ["resolucao", "Resolution"],
  ["motivo", "Reason"],
];

export const listClientInfo = (info: Record<string, string> | null | undefined) =>
  ROTULOS_DO_CLIENTE.filter(([campo]) => info?.[campo]).map(([campo, rotulo]) => ({ rotulo, valor: info![campo]! }));

export const readErroDoCampo = (erro: ErroDoChat | null | undefined, path: string): string | undefined =>
  erro?.errors?.find((e) => e.path === path)?.message;

export function rotuloDoAlertaPausado(ate: string | null | undefined, agora: Date = new Date()): string | null {
  if (!ate || new Date(ate).getTime() <= agora.getTime()) return null;
  const hora = new Date(ate).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
  return `Alert paused until ${hora}`;
}

/** Composer selector: "My phrases" and "Workspace", each group in server order. */
export const groupFrases = <F extends Pick<FrasePronta, "escopo">>(frases: F[]) => ({
  minhas: frases.filter((f) => f.escopo === "pessoal"),
  doEspaco: frases.filter((f) => f.escopo === "espaco"),
});

type Opcao = { value: string; label: string };
type SistemaDaConversa = {
  project_id?: string | null;
  project_name?: string | null;
  project_identifier?: string | null;
};

/**
 * The system options come from the projects the person participates in. Whoever receives
 * a transferred conversation may not participate in its system, and the selector
 * would show "Select" with the system recorded. The conversation's system always enters.
 */
export function withSistemaDaConversa(projetos: Opcao[], sessao: SistemaDaConversa | null): Opcao[] {
  const id = sessao?.project_id;
  if (!id || projetos.some((p) => p.value === id)) return projetos;
  return [{ value: id, label: sessao.project_name ?? sessao.project_identifier ?? id }, ...projetos];
}

type AvisoDeTransferencia = { session_id: string; to_user_id: string };
type SessaoComDono = { id: string; assigned_attendant_id?: string | null };

/**
 * `session.transferred_out`: the conversation left whoever was handling it. Whoever has
 * `chat.ver_todas` sees the others', so it stays with the new owner; everyone else
 * stops seeing it right away.
 */
const TRANSFERENCIA_NA_LISTA = {
  todas: <S extends SessaoComDono>(sessoes: S[], aviso: AvisoDeTransferencia) =>
    sessoes.map((s) => (s.id === aviso.session_id ? { ...s, assigned_attendant_id: aviso.to_user_id } : s)),
  minhas: <S extends SessaoComDono>(sessoes: S[], aviso: AvisoDeTransferencia) =>
    sessoes.filter((s) => s.id !== aviso.session_id),
};

export const applyTransferenciaNaLista = <S extends SessaoComDono>(
  sessoes: S[],
  aviso: AvisoDeTransferencia,
  podeVerTodas: boolean
): S[] => TRANSFERENCIA_NA_LISTA[podeVerTodas ? "todas" : "minhas"](sessoes, aviso);

/**
 * Whoever views another agent's conversation can only read: the composer disappears and the server
 * refuses the message (`src/atendente/escrita-regras.ts` of the chat-backend). One that
 * has no owner yet (queue, bot) keeps accepting replies.
 */
export const isConversaDeOutroAtendente = (sessao: SessaoComDono | null, userId: string | undefined): boolean =>
  Boolean(sessao?.assigned_attendant_id) && sessao?.assigned_attendant_id !== userId;

/** `/chat/?sessao=<id>`: the contacts screen opens the conversation it just started. */
export const readSessaoDaUrl = (search: string): string | null => new URLSearchParams(search).get("sessao");
