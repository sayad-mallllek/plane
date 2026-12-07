/**
 * Who still sees the conversation, through the action matrix: the same rule as the list
 * decides whether the socket can open the conversation and whether whoever transferred stays connected
 * to it.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { isSessaoVisivelPara } from "@/acesso-a-sessao";
import { CHAT_ACTION } from "@/permissoes";
import {
  cleanWorkspace,
  createPessoaComAcoes,
  criarWorkspacePlane,
  limparWorkspacePlane,
  uniqueWorkspace,
} from "@tests/helpers/harness";

const slug = uniqueWorkspace("wsvisivel");
let soAtende: string;
let veTodas: string;

const buildSessao = (dados: { status: string; assignedAttendantId: string | null }) => ({
  id: crypto.randomUUID(),
  workspaceId: slug,
  ...dados,
});

beforeAll(async () => {
  await criarWorkspacePlane(slug);
  soAtende = (await createPessoaComAcoes(slug, [CHAT_ACTION.ATENDER])).id;
  veTodas = (await createPessoaComAcoes(slug, [CHAT_ACTION.ATENDER, CHAT_ACTION.VER_TODAS])).id;
});

afterAll(async () => {
  await cleanWorkspace(slug);
  await limparWorkspacePlane(slug);
  await prisma.$disconnect();
});

describe("isSessaoVisivelPara", () => {
  it("the attendant sees their own conversation", async () => {
    expect(await isSessaoVisivelPara(soAtende, buildSessao({ status: "active", assignedAttendantId: soAtende }))).toBe(
      true
    );
  });

  it("transferred to another person, whoever only serves stops seeing it", async () => {
    const transferida = buildSessao({ status: "active", assignedAttendantId: crypto.randomUUID() });
    expect(await isSessaoVisivelPara(soAtende, transferida)).toBe(false);
  });

  it("whoever sees all keeps seeing the conversation they transferred", async () => {
    const transferida = buildSessao({ status: "active", assignedAttendantId: crypto.randomUUID() });
    expect(await isSessaoVisivelPara(veTodas, transferida)).toBe(true);
  });

  it("a queue without chat.ver_fila does not open", async () => {
    expect(await isSessaoVisivelPara(veTodas, buildSessao({ status: "queued", assignedAttendantId: null }))).toBe(
      false
    );
  });
});
