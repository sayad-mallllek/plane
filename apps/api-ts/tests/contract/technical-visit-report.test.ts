/**
 * Technical visit report (`GET /technical-visits/report/`).
 *
 * "Concluída" is `VISIT_STATUS.CONCLUIDA` (4). The report counted `status: 1`,
 * which in Plane is "Em Andamento": the completed total and the average
 * duration came from visits that were still open. Real API + test database.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { VISIT_STATUS } from "@modules/technical-visit/visit-status";
import { apiClient, createApiToken, createUser, createWorkspace } from "@tests/helpers/factory";
import { prismaReal } from "@tests/helpers/prisma-real";
import { cleanDb } from "@tests/helpers/setup";

const HORA = 3_600_000;

describe("technical visit report", () => {
  let client: ReturnType<typeof apiClient>;
  let wsSlug: string;

  const createVisita = (workspaceId: string, status: number, horas: number) => {
    const inicio = new Date("2026-05-04T12:00:00Z");
    return prismaReal().technicalVisit.create({
      data: { workspaceId, status, startedAt: inicio, finishedAt: new Date(inicio.getTime() + horas * HORA) },
    });
  };

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    const token = await createApiToken(user.id);
    const ws = await createWorkspace(user.id);
    wsSlug = ws.slug;
    client = apiClient(token.token);

    await createVisita(ws.id, VISIT_STATUS.CONCLUIDA, 2);
    await createVisita(ws.id, VISIT_STATUS.CONCLUIDA, 4);
    await createVisita(ws.id, VISIT_STATUS.EM_ANDAMENTO, 100);
    await createVisita(ws.id, VISIT_STATUS.AGENDADA, 50);
  });

  afterAll(() => cleanDb());

  it("counts only CONCLUIDA visits as completed", async () => {
    const res = await client.get(`/workspaces/${wsSlug}/technical-visits/report/`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.summary.total).toBe(4);
    expect(data.summary.scheduled).toBe(1);
    expect(data.summary.completed).toBe(2);
  });

  it("the average duration uses only completed visits", async () => {
    const res = await client.get(`/workspaces/${wsSlug}/technical-visits/report/`);
    const data = (await res.json()) as any;
    expect(data.summary.avg_duration_hours).toBe(3);
  });
});
