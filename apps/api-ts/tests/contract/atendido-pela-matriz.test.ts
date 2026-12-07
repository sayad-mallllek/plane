/**
 * Mark the request as attended (status 3) in triage: whoever has
 * `intake.review` (Qualidade, by default), whoever opened the request or whoever
 * opens requests (`intake.create`, the whole Atendimento: covers vacation and shift
 * change, decision of 19/11/2026). Previously the
 * route cut by level (manager or above) and Qualidade got a 403, while the
 * screen (`inbox-issue-header.tsx`) already showed the button to whoever has the action.
 */
import { beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createIntakeIssue,
  createMemberWithToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

const ACEITA = 1;
const ATENDIDA = 3;

let wsId: string;
let wsSlug: string;
let projetoId: string;
let donoId: string;
let concluido: string;

const createAceitaConcluida = async (createdById: string) =>
  (await createIntakeIssue(projetoId, wsId, { status: ACEITA, stateId: concluido, createdById })).issue.id;

const markAtendida = (token: string, issueId: string) =>
  apiClient(token).patch(`/workspaces/${wsSlug}/projects/${projetoId}/inbox-issues/${issueId}/`, { status: ATENDIDA });

const readStatus = async (issueId: string) =>
  (await prisma.intakeIssue.findFirstOrThrow({ where: { issueId }, select: { status: true } })).status;

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  donoId = dono.id;
  await createApiToken(dono.id);
  const ws = await createWorkspace(dono.id);
  wsId = ws.id;
  wsSlug = ws.slug;
  projetoId = (await createProject(ws.id, dono.id)).id;
  concluido = (await prisma.state.findFirstOrThrow({ where: { projectId: projetoId, group: "completed" } })).id;
});

describe("PATCH inbox-issues status 3 (attended) via the action matrix", () => {
  it("Qualidade (intake.review), without being the opener, marks it as attended", async () => {
    const qualidade = await createMemberWithToken(wsId, 8, projetoId, 8);
    const issueId = await createAceitaConcluida(donoId);
    expect((await markAtendida(qualidade.token, issueId)).status).toBe(200);
    expect(await readStatus(issueId)).toBe(ATENDIDA);
  });

  it("Atendimento (intake.create), without having opened it, marks it as attended", async () => {
    const atendente = await createMemberWithToken(wsId, 6, projetoId, 6);
    const issueId = await createAceitaConcluida(donoId);
    expect((await markAtendida(atendente.token, issueId)).status).toBe(200);
    expect(await readStatus(issueId)).toBe(ATENDIDA);
  });

  it("without intake.create, without intake.review and without having opened it: 403", async () => {
    const atendente = await createMemberWithToken(wsId, 6, projetoId, 6);
    await prisma.workspaceMember.updateMany({
      where: { workspaceId: wsId, memberId: atendente.user.id },
      data: { revokedActions: ["intake.create"] },
    });
    const issueId = await createAceitaConcluida(donoId);
    expect((await markAtendida(atendente.token, issueId)).status).toBe(403);
    expect(await readStatus(issueId)).toBe(ACEITA);
  });

  it("whoever opened the request marks it as attended even without intake.review", async () => {
    const atendente = await createMemberWithToken(wsId, 6, projetoId, 6);
    const issueId = await createAceitaConcluida(atendente.user.id);
    expect((await markAtendida(atendente.token, issueId)).status).toBe(200);
    expect(await readStatus(issueId)).toBe(ATENDIDA);
  });

  it("Qualidade with intake.review and intake.create denied per person: 403", async () => {
    const qualidade = await createMemberWithToken(wsId, 8, projetoId, 8);
    await prisma.workspaceMember.updateMany({
      where: { workspaceId: wsId, memberId: qualidade.user.id },
      data: { revokedActions: ["intake.review", "intake.create"] },
    });
    const issueId = await createAceitaConcluida(donoId);
    expect((await markAtendida(qualidade.token, issueId)).status).toBe(403);
  });
});
