/**
 * Conversation manager: filters and pagination of the management query over the
 * ENTIRE history of the space (the agent list stays limited to the day).
 * Legado: `sac_chatGer_lista.php` e `popImprimeChatLista.php`.
 *
 * The `where` is built in pieces composed into an `AND`: each filter knows how to read
 * its parameter and returns its piece, or nothing when it came empty/invalid.
 * New filter = one line in `PEDACOS`. Pure.
 */

import { parseChannelFilter } from "@/canais";
import { readInicioDoDia } from "@/atendente/fuso";
import { isUuid, readText } from "@/ligacoes/payload";

export type ConsultaDoGerenciador = Record<string, string | undefined>;

const POR_PAGINA_PADRAO = 50;
const POR_PAGINA_MAXIMO = 500;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const STATUS_CONHECIDOS = new Set(["bot", "queued", "active", "paused", "closed"]);

const readInteiro = (valor: unknown, padrao: number): number => {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero > 0 ? numero : padrao;
};

export function readPaginacao(query: ConsultaDoGerenciador) {
  const page = readInteiro(query.page, 1);
  const perPage = Math.min(POR_PAGINA_MAXIMO, readInteiro(query.per_page, POR_PAGINA_PADRAO));
  return { page, perPage, skip: (page - 1) * perPage };
}

const readData = (valor: unknown): string | null => (typeof valor === "string" && DATA.test(valor) ? valor : null);

const somarUmDia = (data: string): string =>
  new Date(Date.parse(`${data}T12:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** `from`/`to` in YYYY-MM-DD, in the company time zone; the final day is included whole. */
function porPeriodo(query: ConsultaDoGerenciador, fuso: string) {
  const de = readData(query.from);
  const ate = readData(query.to);
  if (!de && !ate) return null;
  return {
    createdAt: {
      ...(de ? { gte: readInicioDoDia(de, fuso) } : {}),
      ...(ate ? { lt: readInicioDoDia(somarUmDia(ate), fuso) } : {}),
    },
  };
}

function porStatus(query: ConsultaDoGerenciador) {
  const status = String(query.status ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => STATUS_CONHECIDOS.has(s));
  return status.length ? { status: { in: status } } : null;
}

/** Phone number, protocol (including that of a previous conversation) or customer name. */
function porBusca(query: ConsultaDoGerenciador) {
  const termo = readText(query.q, 100);
  if (!termo) return null;
  return {
    OR: [
      { protocol: { contains: termo, mode: "insensitive" as const } },
      { clientName: { contains: termo, mode: "insensitive" as const } },
      { clientPhone: { contains: termo } },
    ],
  };
}

type Pedaco = (query: ConsultaDoGerenciador, fuso: string) => Record<string, unknown> | null;

const PEDACOS: Pedaco[] = [
  (q) => {
    const id = readText(q.attendant_id, 64);
    return id ? { assignedAttendantId: id } : null;
  },
  (q) => (isUuid(q.entity_id) ? { entityId: q.entity_id } : null),
  (q) => (isUuid(q.project_id) ? { projectId: q.project_id } : null),
  (q) => {
    const canal = parseChannelFilter(q.channel);
    return canal.channel ? canal : null;
  },
  porStatus,
  porPeriodo,
  porBusca,
];

export function buildFiltroDoGerenciador(slug: string, query: ConsultaDoGerenciador, fuso: string) {
  const pedacos = PEDACOS.map((pedaco) => pedaco(query, fuso)).filter((p): p is Record<string, unknown> => p !== null);
  return { AND: [{ workspaceId: slug }, ...pedacos] };
}
