/**
 * Technical visits seen by the client in the portal: the filter by status and what
 * of the internal report reaches them. Pure, no database.
 */
import { describe, expect, it } from "bun:test";
import { VISIT_STATUS } from "@modules/technical-visit/visit-status";
import {
  SITUACOES_DE_VISITA,
  buildVisitaDoCliente,
  buildWhereDasVisitasDoCliente,
  readSituacaoDeVisita,
} from "@modules/portal/visitas";

const AGORA = new Date("2026-09-22T15:00:00Z");
const ENTIDADE = "0192f4b8-0000-7000-8000-000000000001";

describe("readSituacaoDeVisita", () => {
  it("accepts the three statuses of the old support and falls back to open for the rest", () => {
    expect(SITUACOES_DE_VISITA).toEqual(["abertas", "efetivadas", "vencidas"]);
    expect(readSituacaoDeVisita("efetivadas")).toBe("efetivadas");
    expect(readSituacaoDeVisita("vencidas")).toBe("vencidas");
    expect(readSituacaoDeVisita("qualquer")).toBe("abertas");
    expect(readSituacaoDeVisita(undefined)).toBe("abertas");
  });
});

describe("buildWhereDasVisitasDoCliente", () => {
  it("always scopes by the account entity and never shows cancelled", () => {
    for (const situacao of SITUACOES_DE_VISITA) {
      const where = buildWhereDasVisitasDoCliente("ws", ENTIDADE, situacao, AGORA) as any;
      expect(where.workspaceId).toBe("ws");
      expect(where.entityId).toBe(ENTIDADE);
      expect(where.deletedAt).toBeNull();
      const aceitaCancelada =
        where.status === VISIT_STATUS.CANCELADA || !(where.status?.notIn ?? [VISIT_STATUS.CANCELADA]).includes(5);
      expect(aceitaCancelada).toBe(false);
    }
  });

  it("completed ones are the done ones", () => {
    const where = buildWhereDasVisitasDoCliente("ws", ENTIDADE, "efetivadas", AGORA) as any;
    expect(where.status).toBe(VISIT_STATUS.CONCLUIDA);
  });

  it("overdue: not closed and scheduled before today", () => {
    const where = buildWhereDasVisitasDoCliente("ws", ENTIDADE, "vencidas", AGORA) as any;
    expect(where.status).toEqual({ notIn: [VISIT_STATUS.CONCLUIDA, VISIT_STATUS.CANCELADA] });
    expect(where.scheduledDate.lt).toBeInstanceOf(Date);
  });

  it("open: not closed, with no date or from today onward", () => {
    const where = buildWhereDasVisitasDoCliente("ws", ENTIDADE, "abertas", AGORA) as any;
    expect(where.status).toEqual({ notIn: [VISIT_STATUS.CONCLUIDA, VISIT_STATUS.CANCELADA] });
    expect(where.OR).toHaveLength(2);
  });
});

const visitaSerializada = (status: number) => ({
  id: "v1",
  visit_number: "7-2026",
  status,
  status_label: "Completed",
  is_overdue: false,
  scheduled_date: "2026-09-10T12:00:00.000Z",
  started_at: "2026-09-10T12:00:00.000Z",
  finished_at: "2026-09-10T18:00:00.000Z",
  city: "Campo Grande",
  period: "Manhã",
  entity: { id: ENTIDADE, name: "Prefeitura" },
  technician: { id: "u1", display_name: "ana", first_name: "Ana", last_name: "Souza" },
  technician2: null,
  mot_update: true,
  mot_bug_fix: false,
  mot_training: true,
  mot_improvement: false,
  mot_commercial: false,
  mot_other: true,
  mot_other_description: "Reunião",
  summary: "<p>Resumo</p>",
  conclusion: "<p>Conclusão</p>",
  projects: [{ id: "p1", name: "SIART", identifier: "SIART" }],
  modules: [{ id: "m1", name: "IPTU", project_id: "p1" }],
  issues: [{ id: "i1", code: "SIART-3", name: "Erro", state: { name: "Concluído", group: "completed" } }],
  attachments: [{ id: "a1", name: "interno.pdf" }],
  contacts: "anotação interna",
  created_by: "u9",
  technician_id: "u1",
});

describe("buildVisitaDoCliente", () => {
  it("carries the report once the visit is closed", () => {
    const dto = buildVisitaDoCliente(visitaSerializada(VISIT_STATUS.CONCLUIDA));
    expect(dto).toMatchObject({
      id: "v1",
      numero: "7-2026",
      situacao: "Completed",
      cidade: "Campo Grande",
      tecnicos: ["Ana Souza"],
      motivos: ["Update", "Follow-up or training", "Other: Reunião"],
      sistemas: ["SIART"],
      funcionalidades: ["IPTU"],
      resumo_html: "<p>Resumo</p>",
      conclusao_html: "<p>Conclusão</p>",
      chamados: [{ codigo: "SIART-3", titulo: "Erro", situacao: "Concluído" }],
    });
  });

  it("a report in progress does not go out to the client", () => {
    const dto = buildVisitaDoCliente(visitaSerializada(VISIT_STATUS.RELATORIO));
    expect(dto.resumo_html).toBeNull();
    expect(dto.conclusao_html).toBeNull();
  });

  it("nothing internal leaks: attachments, contact notes, user ids", () => {
    const texto = JSON.stringify(buildVisitaDoCliente(visitaSerializada(VISIT_STATUS.CONCLUIDA)));
    expect(texto).not.toContain("interno.pdf");
    expect(texto).not.toContain("anotação interna");
    expect(texto).not.toContain("u9");
    expect(texto).not.toContain("technician_id");
  });
});
