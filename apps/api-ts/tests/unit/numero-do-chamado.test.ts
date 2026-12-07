/**
 * Annual issue number ("12-2026"): generation in the database (trigger on
 * `issues`), yearly reset, per-workspace counter, legacy SAC number,
 * concurrency, idempotent backfill and reading/writing the spelling in
 * @utils/numero-do-chamado. Uses the real test database.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import { createIssue, createProject, createUser, createWorkspace } from "@tests/helpers/factory";
import {
  backfillNumerosDosChamados,
  buildNumerosDaSolicitacao,
  formatNumeroDoChamado,
  parseNumeroDoChamado,
} from "@utils/numero-do-chamado";
import { serializeIssue } from "@utils/serialize";

const ANO_ATUAL = Number(
  new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date())
);

describe("formatNumeroDoChamado", () => {
  it("builds N-YYYY", () => {
    expect(formatNumeroDoChamado({ ticketSequence: 12, ticketYear: 2026 })).toBe("12-2026");
  });

  it("returns null while the issue has no number", () => {
    expect(formatNumeroDoChamado({ ticketSequence: null, ticketYear: null })).toBeNull();
    expect(formatNumeroDoChamado({})).toBeNull();
  });
});

describe("buildNumerosDaSolicitacao", () => {
  it("joins the annual number, the system number and the system name", () => {
    const issue = {
      id: "c1",
      name: "Guia",
      projectId: "p1",
      stateId: "s1",
      sequenceId: 7,
      ticketSequence: 12,
      ticketYear: 2026,
    };
    expect(buildNumerosDaSolicitacao(issue, { identifier: "RECUR1", name: "Recursos Humanos" })).toEqual({
      id: "c1",
      name: "Guia",
      project_id: "p1",
      state_id: "s1",
      sequence_id: 7,
      ticket_number: "12-2026",
      label: "RECUR1-7",
      project_name: "Recursos Humanos",
    });
  });
});

describe("parseNumeroDoChamado", () => {
  it("reads the spellings people type", () => {
    for (const digitado of ["12-2026", " 12-2026 ", "12/2026", "12 2026", "12.2026", "#12-2026", "122026"]) {
      expect(parseNumeroDoChamado(digitado)).toEqual({ sequencial: 12, ano: 2026 });
    }
  });

  it("rejects what does not look like an issue number", () => {
    for (const digitado of ["12", "ALMOXA-12", "12-26", "abc", "", "12-1850"]) {
      expect(parseNumeroDoChamado(digitado)).toBeNull();
    }
  });
});

describe("numbering in the database", () => {
  let workspaceA: string;
  let workspaceB: string;
  let projetoA: string;
  let projetoA2: string;
  let projetoB: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    const wsA = await createWorkspace(user.id);
    const wsB = await createWorkspace(user.id);
    workspaceA = wsA.id;
    workspaceB = wsB.id;
    projetoA = (await createProject(wsA.id, user.id)).id;
    projetoA2 = (await createProject(wsA.id, user.id)).id;
    projetoB = (await createProject(wsB.id, user.id)).id;
  });

  afterAll(() => cleanDb());

  it("every created issue gets a number, without the creation path needing to remember", async () => {
    const primeiro = await createIssue(projetoA, workspaceA);
    const segundo = await createIssue(projetoA, workspaceA);
    expect(primeiro.ticketYear).toBe(ANO_ATUAL);
    expect(primeiro.ticketSequence).toBe(1);
    expect(segundo.ticketSequence).toBe(2);
  });

  it("the counter belongs to the workspace, not the project", async () => {
    const outroProjeto = await createIssue(projetoA2, workspaceA);
    expect(outroProjeto.ticketSequence).toBe(3);
  });

  it("each workspace has its own count", async () => {
    const noOutro = await createIssue(projetoB, workspaceB);
    expect(noOutro.ticketSequence).toBe(1);
  });

  it("the year is the opening year and the count resets every year", async () => {
    const antigo = await prisma.issue.create({
      data: {
        projectId: projetoA,
        workspaceId: workspaceA,
        name: "De 2024",
        createdAt: new Date("2024-06-10T15:00:00Z"),
      },
    });
    expect(antigo.ticketYear).toBe(2024);
    expect(antigo.ticketSequence).toBe(1);
  });

  it("the year rollover follows Brasília time", async () => {
    // Dec 31, 2024, 10 pm in Brasília is already 2025 in UTC.
    const reveillon = await prisma.issue.create({
      data: {
        projectId: projetoA,
        workspaceId: workspaceA,
        name: "Réveillon",
        createdAt: new Date("2025-01-01T01:00:00Z"),
      },
    });
    expect(reveillon.ticketYear).toBe(2024);
    expect(reveillon.ticketSequence).toBe(2);
  });

  it("a migrated issue keeps the legacy number, and the count continues after it", async () => {
    const migrado = await createIssue(projetoA, workspaceA, { legacyTicketNumber: "500-2023" });
    expect(migrado.ticketSequence).toBe(500);
    expect(migrado.ticketYear).toBe(2023);

    const seguinte = await prisma.issue.create({
      data: {
        projectId: projetoA,
        workspaceId: workspaceA,
        name: "Depois",
        createdAt: new Date("2023-11-01T12:00:00Z"),
      },
    });
    expect(seguinte.ticketSequence).toBe(501);
  });

  it("a legacy number outside the N-YYYY pattern is not reused: the issue gets a new number", async () => {
    const estranho = await createIssue(projetoA, workspaceA, { legacyTicketNumber: "458325" });
    expect(estranho.ticketYear).toBe(ANO_ATUAL);
    expect(estranho.ticketSequence).toBeGreaterThan(0);
  });

  it("simultaneous creations never repeat a number", async () => {
    const criados = await Promise.all(Array.from({ length: 25 }, () => createIssue(projetoB, workspaceB)));
    const numeros = new Set(criados.map((c) => c.ticketSequence));
    expect(numeros.size).toBe(25);
  });

  it("the serializer delivers the number ready for the screen", async () => {
    const chamado = await createIssue(projetoB, workspaceB);
    expect(serializeIssue(chamado).ticket_number).toBe(`${chamado.ticketSequence}-${ANO_ATUAL}`);
  });

  describe("backfill", () => {
    it("numbers whatever was left without a number, respecting legacy and opening order, and is idempotent", async () => {
      const user = await createUser();
      const ws = await createWorkspace(user.id);
      const projeto = (await createProject(ws.id, user.id)).id;
      const criar = (nome: string, quando: string, legado: string | null = null) =>
        prisma.issue.create({
          data: {
            projectId: projeto,
            workspaceId: ws.id,
            name: nome,
            createdAt: new Date(quando),
            legacyTicketNumber: legado,
          },
        });
      const [b, a, legado] = [
        await criar("B", "2022-05-02T12:00:00Z"),
        await criar("A", "2022-05-01T12:00:00Z"),
        await criar("L", "2022-01-01T12:00:00Z", "40-2022"),
      ];
      // Simulates the pre-migration database: no numbered issues, empty counter.
      await prisma.issue.updateMany({
        where: { workspaceId: ws.id },
        data: { ticketSequence: null, ticketYear: null },
      });
      await prisma.$executeRaw`DELETE FROM issue_ticket_counters WHERE workspace_id = ${ws.id}::uuid`;

      expect(await backfillNumerosDosChamados()).toBeGreaterThanOrEqual(3);

      const numero = async (id: string) => {
        const i = await prisma.issue.findUniqueOrThrow({ where: { id } });
        return formatNumeroDoChamado(i);
      };
      expect(await numero(legado.id)).toBe("40-2022");
      expect(await numero(a.id)).toBe("41-2022");
      expect(await numero(b.id)).toBe("42-2022");

      expect(await backfillNumerosDosChamados()).toBe(0);
      const novo = await criar("Novo", "2022-06-01T12:00:00Z");
      expect(novo.ticketSequence).toBe(43);
    });
  });
});
