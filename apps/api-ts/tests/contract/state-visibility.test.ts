/**
 * Visibility vs movement.
 *
 * New product rule: **whoever takes part in the project sees every ticket, in
 * any stage**. The cut by sector became a filter (ready-made templates in the
 * UI), not a visibility rule — before, TI simply did not receive from the API
 * whatever was in Triagem, and Qualidade did not see "Em Desenvolvimento".
 *
 * What the role still controls is where it may MOVE a ticket.
 */

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import { apiClient, createApiToken, createProject, createUser, createWorkspace } from "@tests/helpers/factory";

/** pt-BR flow stages, one per relevant group. */
const ETAPAS = [
  { name: "Triagem", group: "triage", sequence: 5000, isTriage: true },
  { name: "A Fazer", group: "unstarted", sequence: 15000 },
  { name: "Em Análise", group: "started", sequence: 20000 },
  { name: "Em Desenvolvimento", group: "started", sequence: 25000 },
  { name: "Em Teste", group: "started", sequence: 30000 },
  { name: "Concluído", group: "completed", sequence: 40000 },
];

describe("TestStateVisibilityAndTransitions", () => {
  let wsSlug: string;
  let wsId: string;
  let projectId: string;
  const stateIdByName = new Map<string, string>();
  const clientByRole = new Map<number, ReturnType<typeof apiClient>>();

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser({ email: "vis-owner@plane.test" });
    const ws = await createWorkspace(owner.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    const project = await createProject(ws.id, owner.id);
    projectId = project.id;

    // Replaces the factory's generic states with the fork's real flow.
    await prisma.state.deleteMany({ where: { projectId } });
    for (const etapa of ETAPAS) {
      const state = await prisma.state.create({
        data: {
          projectId,
          workspaceId: ws.id,
          name: etapa.name,
          group: etapa.group,
          sequence: etapa.sequence,
          isTriage: etapa.isTriage ?? false,
          color: "#111111",
          slug: etapa.name.toLowerCase().replace(/\s+/g, "-"),
        },
      });
      stateIdByName.set(etapa.name, state.id);
    }

    await seedWorkflowRoles(prisma, ws.id);

    // One ticket in EACH stage, to prove they all show up in the listing.
    for (const etapa of ETAPAS) {
      await prisma.issue.create({
        data: {
          projectId,
          workspaceId: ws.id,
          name: `Chamado em ${etapa.name}`,
          stateId: stateIdByName.get(etapa.name)!,
          sequenceId: etapa.sequence,
        },
      });
    }

    // One user per restricted role (Atendimento 6, Qualidade 8, TI 12).
    for (const role of [6, 8, 12]) {
      const user = await createUser({ email: `vis-role-${role}@plane.test` });
      await prisma.workspaceMember.create({ data: { workspaceId: ws.id, memberId: user.id, role, isActive: true } });
      await prisma.projectMember.create({
        data: { projectId, workspaceId: ws.id, memberId: user.id, role, isActive: true },
      });
      clientByRole.set(role, apiClient((await createApiToken(user.id)).token));
    }
  });

  afterAll(() => cleanDb());

  const issuesUrl = () => `/workspaces/${wsSlug}/projects/${projectId}/issues/`;

  describe("everyone sees every stage", () => {
    for (const [papel, role] of [
      ["Atendimento", 6],
      ["Qualidade", 8],
      ["TI", 12],
    ] as const) {
      it(`${papel} receives tickets from all ${ETAPAS.length} stages`, async () => {
        const res = await clientByRole.get(role)!.get(issuesUrl());
        expect(res.status).toBe(200);
        const data = (await res.json()) as any;
        expect(data.total_count).toBe(ETAPAS.length);

        const vistos = new Set(data.results.map((i: any) => i.state_id));
        for (const etapa of ETAPAS) {
          expect(vistos.has(stateIdByName.get(etapa.name))).toBe(true);
        }
      });
    }

    it("TI sees Triagem — exactly what the old rule hid", async () => {
      const res = await clientByRole.get(12)!.get(`${issuesUrl()}?state_id=${stateIdByName.get("Triagem")}`);
      const data = (await res.json()) as any;
      expect(data.total_count).toBe(1);
      expect(data.results[0].name).toBe("Chamado em Triagem");
    });

    it("Qualidade sees Em Desenvolvimento — same thing", async () => {
      const res = await clientByRole
        .get(8)!
        .get(`${issuesUrl()}?state_id=${stateIdByName.get("Em Desenvolvimento")}`);
      const data = (await res.json()) as any;
      expect(data.total_count).toBe(1);
    });
  });

  describe("moving between stages stays restricted to the role", () => {
    /** Creates a ticket in a stage and tries to move it to another with the given role. */
    async function tentarMover(role: number, de: string, para: string) {
      const issue = await prisma.issue.create({
        data: {
          projectId,
          workspaceId: wsId,
          name: `Mover ${de} → ${para} (${role})`,
          stateId: stateIdByName.get(de)!,
          sequenceId: 90000 + role,
        },
      });
      const res = await clientByRole
        .get(role)!
        .patch(`${issuesUrl()}${issue.id}/`, { state_id: stateIdByName.get(para) });
      return res.status;
    }

    it("TI moves A Fazer → Em Desenvolvimento", async () => {
      expect(await tentarMover(12, "A Fazer", "Em Desenvolvimento")).toBe(200);
    });

    it("TI does NOT take a ticket out of Triagem (that is Qualidade's role)", async () => {
      expect(await tentarMover(12, "Triagem", "A Fazer")).toBe(403);
    });

    it("Qualidade moves Triagem → A Fazer", async () => {
      expect(await tentarMover(8, "Triagem", "A Fazer")).toBe(200);
    });

    it("Atendimento moves no ticket at all", async () => {
      expect(await tentarMover(6, "Triagem", "A Fazer")).toBe(403);
    });
  });
});
