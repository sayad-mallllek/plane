/**
 * Changing someone's role in Settings > Members must save on THAT person.
 *
 * The screen sent the membership id (workspace_members.id) and the route looks
 * up by the user id. The `updateMany` matched nobody, the response was 200 and,
 * on reload, each row went back to the old role. With two people of the same
 * name in the search, it looked like the roles had swapped rows.
 *
 * Contract: `/workspaces/:slug/members/:pk/` receives the USER id (the same as
 * reset-password, freeze and the listing in `member.id`). An id that is not from
 * a workspace member responds 404, never 200 without saving.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { defaultRoleForLevel, seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import { apiClient, createApiToken, createUser, createWorkspace } from "@tests/helpers/factory";

const MEMBRO = 15;
const GESTOR_DE_PROJETO = 18;
const QUALIDADE = 8;

type MembroDaListagem = { id: string; role: number; member: { id: string; email: string } };

const findLinha = (linhas: MembroDaListagem[], userId: string) => linhas.find((l) => l.member.id === userId);

describe("member role change", () => {
  let slug: string;
  let wsId: string;
  let admin: ReturnType<typeof apiClient>;
  let fabianeQualidade: { id: string; client: ReturnType<typeof apiClient> };
  let fabiane: { id: string; client: ReturnType<typeof apiClient> };

  const createFabiane = async (email: string, role: number) => {
    const user = await createUser({ email, firstName: "Fabiane", lastName: "Carvalho", displayName: "fabiane" });
    await prisma.workspaceMember.create({ data: { workspaceId: wsId, memberId: user.id, role, isActive: true } });
    return { id: user.id, client: apiClient((await createApiToken(user.id)).token) };
  };

  const readListagem = async () =>
    (await (await admin.get(`/workspaces/${slug}/members/`)).json()) as MembroDaListagem[];
  const readVinculo = (userId: string) =>
    prisma.workspaceMember.findFirst({
      where: { workspaceId: wsId, memberId: userId },
      include: { workflowRole: true },
    });

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser({ email: "dono-funcoes@plane.test" });
    const ws = await createWorkspace(dono.id);
    slug = ws.slug;
    wsId = ws.id;
    admin = apiClient((await createApiToken(dono.id)).token);
    fabianeQualidade = await createFabiane("fabiane.fabiane@plane.test", QUALIDADE);
    fabiane = await createFabiane("fabiane@plane.test", MEMBRO);
    await seedWorkflowRoles(prisma, ws.id);
  });

  afterAll(() => cleanDb());

  it("the membership id (what the screen sent) responds 404 and saves on nobody", async () => {
    const linha = findLinha(await readListagem(), fabianeQualidade.id)!;
    expect(linha.id).not.toBe(fabianeQualidade.id);

    const res = await admin.patch(`/workspaces/${slug}/members/${linha.id}/`, { role: GESTOR_DE_PROJETO });
    expect(res.status).toBe(404);

    expect((await readVinculo(fabianeQualidade.id))?.role).toBe(QUALIDADE);
    expect((await readVinculo(fabiane.id))?.role).toBe(MEMBRO);
  });

  it("changing by the person saves their level and role and returns the member in snake_case", async () => {
    const res = await admin.patch(`/workspaces/${slug}/members/${fabianeQualidade.id}/`, { role: GESTOR_DE_PROJETO });
    expect(res.status).toBe(200);
    const corpo = (await res.json()) as any;
    expect(corpo.member.id).toBe(fabianeQualidade.id);
    expect(corpo.member.email).toBe("fabiane.fabiane@plane.test");
    expect(corpo.role).toBe(GESTOR_DE_PROJETO);
    expect(corpo.workflow_role.name).toBe(defaultRoleForLevel(GESTOR_DE_PROJETO).name);

    const vinculo = await readVinculo(fabianeQualidade.id);
    expect(vinculo?.role).toBe(GESTOR_DE_PROJETO);
    expect(vinculo?.workflowRole?.level).toBe(GESTOR_DE_PROJETO);
  });

  it("the namesake does not change: each listing row shows that person's own role", async () => {
    await admin.patch(`/workspaces/${slug}/members/${fabiane.id}/`, { role: QUALIDADE });

    const linhas = await readListagem();
    expect(findLinha(linhas, fabianeQualidade.id)?.role).toBe(GESTOR_DE_PROJETO);
    expect(findLinha(linhas, fabiane.id)?.role).toBe(QUALIDADE);
    expect((await readVinculo(fabiane.id))?.workflowRole?.level).toBe(QUALIDADE);
  });

  it("the member detail reads the new role", async () => {
    const res = await admin.get(`/workspaces/${slug}/members/${fabianeQualidade.id}/`);
    expect(res.status).toBe(200);
    const corpo = (await res.json()) as any;
    expect(corpo.role).toBe(GESTOR_DE_PROJETO);
    expect(corpo.member.email).toBe("fabiane.fabiane@plane.test");
    expect(corpo.workflow_role.name).toBe(defaultRoleForLevel(GESTOR_DE_PROJETO).name);
  });

  it("the person's own /me already comes with the new role, without logging out and in", async () => {
    const me = (await (await fabianeQualidade.client.get(`/workspaces/${slug}/workspace-members/me/`)).json()) as any;
    expect(me.role).toBe(GESTOR_DE_PROJETO);
    const membersMe = (await (await fabianeQualidade.client.get(`/workspaces/${slug}/members/me/`)).json()) as any;
    expect(membersMe.role).toBe(GESTOR_DE_PROJETO);
    const acoes = (await (await fabianeQualidade.client.get(`/workspaces/${slug}/roles/me/`)).json()) as any;
    expect(acoes.role.level).toBe(GESTOR_DE_PROJETO);
  });

  it("removing with the membership id responds 404 and the person remains in the workspace", async () => {
    const linha = findLinha(await readListagem(), fabiane.id)!;
    expect((await admin.delete(`/workspaces/${slug}/members/${linha.id}/`)).status).toBe(404);
    expect((await readVinculo(fabiane.id))?.deletedAt).toBeNull();
  });
});
