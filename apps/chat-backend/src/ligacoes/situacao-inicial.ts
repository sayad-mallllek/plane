/**
 * In which state the call enters the inbox, according to what the PBX reported.
 *
 * An unanswered call is born closed: there is no conversation to follow, only the
 * record that someone called (and for whom, when the extension is known).
 * An answered one stays with whoever answered the extension; with no known extension, it waits for someone
 * to take over.
 */

import type { LigacaoStatus } from "@/ligacoes/payload";

export type SituacaoInicial = {
  status: "active" | "queued" | "closed";
  assignedAttendantId: string | null;
  closedAt: Date | null;
};

type SituacaoStrategy = (atendenteId: string | null, fim: Date) => SituacaoInicial;

const SITUACAO_POR_STATUS: Record<LigacaoStatus, SituacaoStrategy> = {
  answered: (atendenteId) => ({
    status: atendenteId ? "active" : "queued",
    assignedAttendantId: atendenteId,
    closedAt: null,
  }),
  missed: (atendenteId, fim) => ({ status: "closed", assignedAttendantId: atendenteId, closedAt: fim }),
};

export const resolveSituacaoInicial = (status: LigacaoStatus, atendenteId: string | null, fim: Date): SituacaoInicial =>
  SITUACAO_POR_STATUS[status](atendenteId, fim);
