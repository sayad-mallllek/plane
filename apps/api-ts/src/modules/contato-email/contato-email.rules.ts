/**
 * Pure rules for the contacts email list (legacy
 * `intra_responsavelemails.php`): filters, opt-in, deduplication and the CSV.
 *
 * Opt-in: only those with `receive_messages` on are included. It is the field the
 * Contacts registration already uses for "accepts messages".
 */
import type { Prisma } from "@prisma/client";
import { isEmailValido } from "@utils/email-valido";

export type FiltrosDaLista = {
  entityId: string | null;
  entityType: number | null;
  projectIds: string[];
  isWithMembers: boolean;
};

export type OrigemDoEmail = "responsavel" | "interno";

export type EmailDaLista = { email: string; name: string; entity_name: string | null; origem: OrigemDoEmail };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ROTULO_DA_ORIGEM: Record<OrigemDoEmail, string> = { responsavel: "Contact", interno: "Internal" };

export function readFiltrosDaLista(query: Record<string, unknown>): FiltrosDaLista {
  const entityId = String(query.entity_id ?? "");
  const entityType = Number.parseInt(String(query.entity_type ?? ""), 10);
  return {
    entityId: UUID.test(entityId) ? entityId : null,
    entityType: Number.isInteger(entityType) ? entityType : null,
    projectIds: String(query.project_ids ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => UUID.test(id)),
    isWithMembers: query.include_members === "true" || query.include_members === true,
  };
}

export function buildContatoWhere(workspaceId: string, filtros: FiltrosDaLista): Prisma.EntityContactWhereInput {
  return {
    workspaceId,
    deletedAt: null,
    isActive: true,
    receiveMessages: true,
    email: { not: null },
    ...(filtros.entityId ? { entityId: filtros.entityId } : {}),
    entity: {
      deletedAt: null,
      isActive: true,
      frozenAt: null,
      ...(filtros.entityType === null ? {} : { entityType: filtros.entityType }),
    },
    ...(filtros.projectIds.length ? { projects: { some: { projectId: { in: filtros.projectIds } } } } : {}),
  };
}

/** First occurrence of each email wins; an invalid email does not enter the bulk messaging list. */
export function mergeEmails(itens: EmailDaLista[]): EmailDaLista[] {
  const porEmail = new Map<string, EmailDaLista>();
  for (const item of itens) {
    const email = item.email.trim().toLowerCase();
    if (!isEmailValido(email) || porEmail.has(email)) continue;
    porEmail.set(email, { ...item, email });
  }
  return [...porEmail.values()].toSorted((a, b) => a.email.localeCompare(b.email));
}

const celula = (valor: string | null) => {
  const texto = valor ?? "";
  return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
};

/** Byte order mark: without it Excel opens the UTF-8 as Latin-1 and garbles accents. */
export const BOM = String.fromCharCode(0xfeff);

/** CSV for Excel: `;` as separator and BOM for accents. */
export function buildEmailsCsv(itens: EmailDaLista[]): string {
  const linhas = itens.map((i) => [i.email, i.name, i.entity_name, ROTULO_DA_ORIGEM[i.origem]].map(celula).join(";"));
  return `${BOM}${["email;name;entity;source", ...linhas].join("\r\n")}\r\n`;
}
