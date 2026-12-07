/**
 * Profile trail ("Your work" → Recent activity and Activity tab):
 * GET /workspaces/:slug/user-activity/:user_id/.
 *
 * The endpoint returned the raw Prisma object (camelCase). The screen reads
 * `IIssueActivity` in snake_case, so the author vanished (avatar "?" and empty
 * name) and the sentence came out truncated ("definiu o estado como" with nothing after it).
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { prismaReal } from "@tests/helpers/prisma-real";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createProject,
  createUser,
  createWorkspace,
  projectStates,
} from "@tests/helpers/factory";

describe("profile activity trail", () => {
  let client: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let projectId: string;
  let projectIdentifier: string;
  let userId: string;
  let issueId: string;
  let atividades: any[];

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser({ displayName: "Ana Trilha" });
    userId = user.id;
    const token = await createApiToken(user.id);
    const ws = await createWorkspace(user.id);
    wsSlug = ws.slug;
    const project = await createProject(ws.id, user.id);
    projectId = project.id;
    projectIdentifier = project.identifier;
    client = apiClient(token.token);

    const etapas = await projectStates(projectId);
    const emAndamento = etapas.byName.get("In Progress") as { id: string };

    const criado = (await (
      await client.post(`/workspaces/${wsSlug}/projects/${projectId}/issues/`, {
        name: "Chamado da trilha",
      })
    ).json()) as any;
    issueId = criado.id;

    await client.patch(`/workspaces/${wsSlug}/projects/${projectId}/issues/${issueId}/`, {
      state_id: emAndamento.id,
      target_date: "2026-09-30T14:00:00.000Z",
    });

    // Internal marker of the response to the customer: it exists for the system, not for
    // the user to read. On the screen it appeared as a single line with only the avatar.
    await prismaReal().issueActivity.create({
      data: {
        issueId,
        workspaceId: ws.id,
        projectId,
        actorId: userId,
        verb: "updated",
        field: "portal_resposta",
        newValue: "dispensada",
        epoch: Date.now(),
      },
    });

    const resposta = await client.get(`/workspaces/${wsSlug}/user-activity/${userId}/?per_page=50`);
    expect(resposta.status).toBe(200);
    atividades = ((await resposta.json()) as any).results;
  });

  afterAll(() => cleanDb());

  const doCampo = (campo: string) => atividades.find((a) => a.field === campo);

  it("every item brings the author in actor_detail", () => {
    expect(atividades.length).toBeGreaterThan(0);
    for (const a of atividades) {
      expect(a.actor).toBe(userId);
      expect(a.actor_detail).toMatchObject({ id: userId, display_name: "Ana Trilha" });
      expect(a.actor_detail).toHaveProperty("avatar_url");
    }
  });

  it("the stage change brings the NAME of the stage in new_value", () => {
    expect(doCampo("state")).toMatchObject({ old_value: "Backlog", new_value: "In Progress" });
  });

  it("the due date brings the value in new_value, not just the removal", () => {
    expect(doCampo("target_date")?.new_value).toBe("2026-09-30T14:00:00.000Z");
  });

  it("brings the request and the project for the sentence link", () => {
    const criacao = doCampo("issue");
    expect(criacao).toMatchObject({ verb: "created", issue: issueId, project: projectId });
    expect(criacao.issue_detail).toMatchObject({ id: issueId, name: "Chamado da trilha" });
    expect(criacao.issue_detail.sequence_id).toBeGreaterThan(0);
    expect(criacao.project_detail).toMatchObject({ id: projectId, identifier: projectIdentifier });
    expect(criacao.workspace_detail).toMatchObject({ slug: wsSlug });
  });

  it("dates and identifiers come out in the form the screen expects", () => {
    const a = atividades[0];
    expect(typeof a.created_at).toBe("string");
    expect(a).toHaveProperty("old_identifier");
    expect(a).toHaveProperty("new_identifier");
    expect(a).not.toHaveProperty("oldValue");
    expect(a).not.toHaveProperty("createdAt");
  });

  it("internal marker is not listed", () => {
    expect(doCampo("portal_resposta")).toBeUndefined();
  });
});
