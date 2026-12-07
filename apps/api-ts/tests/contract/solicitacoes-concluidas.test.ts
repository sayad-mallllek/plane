/**
 * `GET /workspaces/:slug/global-intake-issues/?status=...`
 *
 * Global Requests tabs (23/11/2026): the accepted one with the completed request
 * waits for the service desk to say whether the customer was attended, so it stays in
 * "Pendente" (with the Concluído label, from `situacao`) until someone marks
 * Attended or Not attended. "Concluído" is only the attended one. "Aceito"
 * (`status=1`) brings only the accepted ones still in progress. "Todos" brings everything together.
 */
import { beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createIntakeIssue,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

let admin: ReturnType<typeof apiClient>;
let wsSlug: string;
let aceitaEmCurso: string;
let aceitaConcluida: string;
let atendida: string;
let pendente: string;

const listIds = async (status: string) => {
  const res = await admin.get(`/workspaces/${wsSlug}/global-intake-issues/?status=${status}`);
  expect(res.status).toBe(200);
  const corpo = (await res.json()) as any;
  return corpo.results.map((r: any) => r.issue.id).toSorted();
};

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  admin = apiClient((await createApiToken(dono.id)).token);
  const ws = await createWorkspace(dono.id);
  wsSlug = ws.slug;
  const projeto = await createProject(ws.id, dono.id);
  const estados = await prisma.state.findMany({ where: { projectId: projeto.id, deletedAt: null } });
  const concluido = estados.find((e) => e.group === "completed")!.id;
  const emCurso = estados.find((e) => e.group === "started")!.id;

  aceitaEmCurso = (await createIntakeIssue(projeto.id, ws.id, { status: 1, stateId: emCurso })).issue.id;
  aceitaConcluida = (await createIntakeIssue(projeto.id, ws.id, { status: 1, stateId: concluido })).issue.id;
  atendida = (await createIntakeIssue(projeto.id, ws.id, { status: 3, stateId: concluido })).issue.id;
  pendente = (await createIntakeIssue(projeto.id, ws.id, { status: -2 })).issue.id;
});

describe("GET global-intake-issues: tabs", () => {
  it("status=concluido brings only the attended ones", async () => {
    expect(await listIds("concluido")).toEqual([atendida]);
  });

  it("status=-2 brings the pending ones and the accepted ones with a completed request, waiting for the service desk", async () => {
    expect(await listIds("-2")).toEqual([pendente, aceitaConcluida].toSorted());
  });

  it("status=1 brings only the accepted ones still in progress", async () => {
    expect(await listIds("1")).toEqual([aceitaEmCurso]);
  });

  it("status=todos brings them all together", async () => {
    expect(await listIds("todos")).toEqual([aceitaEmCurso, aceitaConcluida, atendida, pendente].toSorted());
  });

  it("the accepted one with a completed request comes with situacao concluido, the row label", async () => {
    const res = await admin.get(`/workspaces/${wsSlug}/global-intake-issues/?status=-2,1`);
    const corpo = (await res.json()) as any;
    const situacao = Object.fromEntries(corpo.results.map((r: any) => [r.issue.id, r.situacao]));
    expect(situacao).toEqual({ [aceitaEmCurso]: "1", [aceitaConcluida]: "concluido", [pendente]: "-2" });
  });
});
