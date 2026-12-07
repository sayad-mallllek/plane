/**
 * Home page dashboard: pure screen rules (task due date groups,
 * relative due date and time in English, text of each activity event and the
 * series point). The numbers on the person's card come ready from the API. Dates are built in local time, so the result
 * does not depend on the machine time zone. Run with `bun test core/components/home`.
 */
import { describe, expect, it } from "bun:test";
import {
  buildResumoDoDia,
  formatDataLonga,
  formatDiaDoEixo,
  formatPrazoRelativo,
  formatTempoRelativo,
  groupTarefasPorPrazo,
  isEventoDoPainel,
  readReferenciaDoChamado,
  readTextoDoEvento,
} from "@/components/home/painel/painel-rules";
import type { TEventoDaHome, TTarefaDaHome } from "@/services/home-painel.service";

/** Wednesday, 09/23/2026, 10am (local time). */
const AGORA = new Date(2026, 8, 23, 10, 0);

const emDias = (dias: number, hora = 12) => new Date(2026, 8, 23 + dias, hora, 0).toISOString();

const tarefa = (id: string, target_date: string | null): TTarefaDaHome => ({
  id,
  name: `Chamado ${id}`,
  numero: `${id}-2026`,
  sequence_id: 1,
  project_id: "p1",
  project_identifier: "TRIB",
  project_name: "Tributos",
  entity_name: null,
  priority: "medium",
  target_date,
  state_name: "A fazer",
  completed_state_id: "s9",
  pode_concluir: true,
});

const chamado = {
  id: "c1",
  name: "Guia do ISS",
  numero: "1248-2025",
  sequence_id: 7,
  project_id: "p1",
  project_identifier: "TRIB",
  project_name: "Tributos",
};

const evento = (tipo: TEventoDaHome["tipo"], extra: Partial<TEventoDaHome> = {}): TEventoDaHome => ({
  id: "e1",
  tipo,
  criado_em: AGORA.toISOString(),
  chamado,
  ...extra,
});

describe("task due date groups", () => {
  it("splits into Today, Tomorrow, This week, Later and Overdue, in this order, with no empty group", () => {
    const grupos = groupTarefasPorPrazo(
      [
        tarefa("atrasada", emDias(-2)),
        tarefa("hoje", emDias(0, 18)),
        tarefa("amanha", emDias(1)),
        tarefa("sexta", emDias(2)),
        tarefa("domingo", emDias(4)),
        tarefa("segunda", emDias(5)),
      ],
      AGORA
    );
    expect(grupos.map((g) => g.rotulo)).toEqual(["Today", "Tomorrow", "This week", "Later", "Overdue"]);
    expect(grupos.map((g) => g.tarefas.map((t) => t.id))).toEqual([
      ["hoje"],
      ["amanha"],
      ["sexta", "domingo"],
      ["segunda"],
      ["atrasada"],
    ]);
  });

  it("what was due earlier today is already overdue", () => {
    const grupos = groupTarefasPorPrazo([tarefa("cedo", emDias(0, 8))], AGORA);
    expect(grupos).toEqual([
      { chave: "atrasados", rotulo: "Overdue", tarefas: [expect.objectContaining({ id: "cedo" })] },
    ]);
  });

  it("task without a due date does not enter and an empty list has no group", () => {
    expect(groupTarefasPorPrazo([tarefa("sem", null)], AGORA)).toEqual([]);
    expect(groupTarefasPorPrazo([], AGORA)).toEqual([]);
  });
});

describe("prazo relativo", () => {
  it("speaks in calendar days, in English", () => {
    expect(formatPrazoRelativo(emDias(0, 18), AGORA)).toBe("today");
    expect(formatPrazoRelativo(emDias(1), AGORA)).toBe("tomorrow");
    expect(formatPrazoRelativo(emDias(5), AGORA)).toBe("in 5 days");
    expect(formatPrazoRelativo(emDias(-1), AGORA)).toBe("yesterday");
    expect(formatPrazoRelativo(emDias(-2), AGORA)).toBe("2 days ago");
    expect(formatPrazoRelativo(emDias(2), AGORA)).toBe("in 2 days");
  });
});

describe("relative activity time", () => {
  const antes = (ms: number) => new Date(AGORA.getTime() - ms).toISOString();
  const MIN = 60_000;

  it("minutes and hours on the same day", () => {
    expect(formatTempoRelativo(antes(20_000), AGORA)).toBe("just now");
    expect(formatTempoRelativo(antes(5 * MIN), AGORA)).toBe("5 minutes ago");
    expect(formatTempoRelativo(antes(2 * 60 * MIN), AGORA)).toBe("2 hours ago");
  });

  it("calendar days and, after a week, the date", () => {
    expect(formatTempoRelativo(new Date(2026, 8, 22, 18, 0).toISOString(), AGORA)).toBe("yesterday");
    expect(formatTempoRelativo(new Date(2026, 8, 20, 9, 0).toISOString(), AGORA)).toBe("3 days ago");
    expect(formatTempoRelativo(new Date(2026, 7, 12, 9, 0).toISOString(), AGORA)).toBe("Aug 12");
  });
});

describe("event text", () => {
  it("each type has its own verb, and the ticket goes by number", () => {
    expect(readTextoDoEvento(evento("abertura"))).toBe("Opened the ticket 1248-2025");
    expect(readTextoDoEvento(evento("conclusao"))).toBe("Completed the ticket 1248-2025");
    expect(readTextoDoEvento(evento("comentario"))).toBe("Commented on the ticket 1248-2025");
    expect(readTextoDoEvento(evento("solicitacao_atendida"))).toBe("Handled the request for the ticket 1248-2025");
  });

  it("stage change says where the ticket went", () => {
    expect(readTextoDoEvento(evento("etapa", { etapa: "Em andamento" }))).toBe(
      "Moved the ticket 1248-2025 to Em andamento"
    );
    expect(readTextoDoEvento(evento("etapa", { etapa: null }))).toBe("Moved the ticket 1248-2025");
  });

  it("ticket without an annual number falls back to the system identifier", () => {
    expect(readReferenciaDoChamado({ ...chamado, numero: null })).toBe("TRIB-7");
  });
});

describe("series axis", () => {
  it("o dia sai como dd/mm", () => {
    expect(formatDiaDoEixo("2026-09-07")).toBe("07/09");
  });
});

describe("person details", () => {
  it("long date, in English", () => {
    expect(formatDataLonga(new Date(2024, 2, 12, 15, 0).toISOString())).toBe("March 12, 2024");
  });
});

describe("tempo real", () => {
  it("revalidates on a ticket change and on the person's own comment", () => {
    expect(isEventoDoPainel({ entity: "issue", actor: "bia" }, "ana")).toBe(true);
    expect(isEventoDoPainel({ entity: "comment", actor: "ana" }, "ana")).toBe(true);
    expect(isEventoDoPainel({ entity: "comment", actor: "bia" }, "ana")).toBe(false);
    expect(isEventoDoPainel({ entity: "mural", actor: "ana" }, "ana")).toBe(false);
  });
});

const resumo = (meus_atrasados: number, meus_vencem_hoje: number, meus_abertos: number) => ({
  meus_atrasados,
  meus_vencem_hoje,
  meus_abertos,
});

describe("summary of the day in the greeting", () => {
  it("overdue comes before due today, which comes before the open total", () => {
    expect(buildResumoDoDia(resumo(1, 3, 9))).toBe("1 ticket is overdue");
    expect(buildResumoDoDia(resumo(2, 3, 9))).toBe("2 tickets are overdue");
    expect(buildResumoDoDia(resumo(0, 1, 9))).toBe("1 ticket due today");
    expect(buildResumoDoDia(resumo(0, 3, 9))).toBe("3 tickets due today");
    expect(buildResumoDoDia(resumo(0, 0, 1))).toBe("1 open ticket assigned to you");
    expect(buildResumoDoDia(resumo(0, 0, 9))).toBe("9 open tickets assigned to you");
    expect(buildResumoDoDia(resumo(0, 0, 0))).toBe("No open tickets assigned to you");
  });

  it("without a summary, no sentence", () => {
    expect(buildResumoDoDia(undefined)).toBeUndefined();
  });
});
