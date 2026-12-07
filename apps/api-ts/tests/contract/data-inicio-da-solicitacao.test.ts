/**
 * The start date of an issue counts from when the request was opened.
 *
 * Customer request (23/10/2026): Support opens the request and the issue
 * deadline starts counting from there, not from the day triage accepted it.
 * `start_date` is a pure date (start day in the office timezone, see
 * @utils/prazo); the request is created with the opening day and accepting in
 * triage does not change it.
 */
import { beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { dataLocal, inicioDoDia } from "@utils/prazo";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  buildPedidoDeSolicitacao,
  createApiToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

let admin: ReturnType<typeof apiClient>;
let base: string;
let wsId: string;

const openSolicitacao = async (name: string): Promise<string> => {
  const res = await admin.post(`${base}/inbox-issues/`, await buildPedidoDeSolicitacao(wsId, { name }));
  expect(res.status).toBe(201);
  return ((await res.json()) as any).issue.id;
};

const readInicio = async (issueId: string): Promise<string | null> =>
  ((await (await admin.get(`${base}/issues/${issueId}/`)).json()) as any).start_date;

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  admin = apiClient((await createApiToken(dono.id)).token);
  const ws = await createWorkspace(dono.id);
  wsId = ws.id;
  const projeto = await createProject(ws.id, dono.id);
  base = `/workspaces/${ws.slug}/projects/${projeto.id}`;
});

describe("request start date", () => {
  it("a new request starts with the opening day as its start date", async () => {
    const issueId = await openSolicitacao("Guia não emite");
    expect(await readInicio(issueId)).toBe(dataLocal(new Date()));
  });

  it("accepting in triage keeps the recorded start date", async () => {
    const issueId = await openSolicitacao("Relatório lento");
    // Opened on an earlier day: today's acceptance must not move the start to today.
    await prisma.issue.update({ where: { id: issueId }, data: { startDate: inicioDoDia(2026, 10, 1) } });

    const res = await admin.patch(`${base}/inbox-issues/${issueId}/`, { status: 1 });
    expect(res.status).toBe(200);
    expect(await readInicio(issueId)).toBe("2026-10-01");
  });
});
