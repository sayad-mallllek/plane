/**
 * Advanced analytics.
 *
 * The Analytics screen always called `advance-analytics`, `-charts` and
 * `-stats`; since the backend had none of those routes, it opened with ALL the
 * counters at zero and empty charts — with no visible error, because the
 * service swallows the failure. These tests fix the three contracts.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import { apiClient, createApiToken, createProject, createUser, createWorkspace } from "@tests/helpers/factory";

const ETAPAS = [
  { name: "Triagem", group: "triage", sequence: 5000 },
  { name: "A Fazer", group: "unstarted", sequence: 15000 },
  { name: "Em Desenvolvimento", group: "started", sequence: 25000 },
  { name: "Concluído", group: "completed", sequence: 40000 },
];

describe("TestAdvanceAnalytics", () => {
  let client: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let projectId: string;
  let outroProjetoId: string;
  const etapa = new Map<string, string>();

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser({ email: "analytics-owner@plane.test" });
    const ws = await createWorkspace(owner.id);
    wsSlug = ws.slug;
    client = apiClient((await createApiToken(owner.id)).token);

    const projeto = await createProject(ws.id, owner.id);
    projectId = projeto.id;
    const outro = await createProject(ws.id, owner.id, { name: "Outro", identifier: "OUT" });
    outroProjetoId = outro.id;

    await prisma.state.deleteMany({ where: { projectId } });
    for (const e of ETAPAS) {
      const state = await prisma.state.create({
        data: {
          projectId,
          workspaceId: ws.id,
          name: e.name,
          group: e.group,
          sequence: e.sequence,
          color: "#111111",
          slug: e.name.toLowerCase().replace(/\s+/g, "-"),
        },
      });
      etapa.set(e.name, state.id);
    }

    // 4 tickets in the main project: one per stage, different priorities.
    const prioridades = ["urgent", "high", "low", "low"];
    for (const [i, e] of ETAPAS.entries()) {
      await prisma.issue.create({
        data: {
          projectId,
          workspaceId: ws.id,
          name: `Chamado ${e.name}`,
          stateId: etapa.get(e.name)!,
          priority: prioridades[i],
          sequenceId: 1000 + i,
          ...(e.group === "completed" ? { completedAt: new Date() } : {}),
        },
      });
    }
    // 1 ticket in the other project, to prove the per-project filter cuts.
    await prisma.issue.create({
      data: { projectId: outroProjetoId, workspaceId: ws.id, name: "De outro projeto", sequenceId: 1 },
    });
  });

  afterAll(() => cleanDb());

  const url = (caminho: string) => `/workspaces/${wsSlug}/${caminho}`;

  describe("GET /advance-analytics", () => {
    it("the overview counts what exists in the workspace", async () => {
      const res = await client.get(url("advance-analytics?tab=overview"));
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      // The cards read `field.count`, not a loose number.
      expect(data.total_work_items).toEqual({ count: 5, filter_count: 5 });
      expect(data.total_projects.count).toBe(2);
      expect(data.total_users.count).toBeGreaterThanOrEqual(1);
      // Everyone falls into exactly one role bucket.
      expect(data.total_admins.count + data.total_members.count + data.total_guests.count).toBe(data.total_users.count);
    });

    it("the tickets tab splits by stage group", async () => {
      const data = (await (await client.get(url("advance-analytics?tab=work-items"))).json()) as any;
      expect(data.total_work_items.count).toBe(5);
      expect(data.started_work_items.count).toBe(1);
      expect(data.completed_work_items.count).toBe(1);
      expect(data.un_started_work_items.count).toBe(1);
      expect(data.backlog_work_items.count).toBe(1); // Triagem falls into "backlog"
    });

    it("project_ids cuts the counters", async () => {
      const data = (await (
        await client.get(url(`advance-analytics?tab=overview&project_ids=${outroProjetoId}`))
      ).json()) as any;
      expect(data.total_work_items.count).toBe(1);
    });
  });

  describe("GET /advance-analytics-charts", () => {
    it("type=projects returns one point per project", async () => {
      const data = (await (await client.get(url("advance-analytics-charts?type=projects"))).json()) as any[];
      expect(Array.isArray(data)).toBe(true);
      const porNome = new Map(data.map((d) => [d.name, d.count]));
      expect(porNome.get("Outro")).toBe(1);
      expect([...porNome.values()].reduce((a, b) => a + b, 0)).toBe(5);
      // The radar only handles about a dozen axes.
      expect(data.length).toBeLessThanOrEqual(10);
      // The radar expects exactly these three keys.
      expect(Object.keys(data[0]).sort()).toEqual(["count", "key", "name"]);
    });

    it("type=work-items returns the created vs resolved series", async () => {
      const data = (await (await client.get(url("advance-analytics-charts?type=work-items"))).json()) as any;
      expect(Object.keys(data.schema).sort()).toEqual(["completed_issues", "created_issues"]);
      expect(data.data.length).toBeGreaterThan(0);
      const criados = data.data.reduce((soma: number, d: any) => soma + d.created_issues, 0);
      expect(criados).toBe(5);
    });

    it("custom-work-items groups by priority, largest to smallest", async () => {
      const data = (await (
        await client.get(url("advance-analytics-charts?type=custom-work-items&x_axis=PRIORITY&y_axis=WORK_ITEM_COUNT"))
      ).json()) as any;
      expect(data.schema).toEqual({ count: "Quantidade" });
      expect(data.data[0]).toEqual({ key: "low", name: "Low", count: 2 });
      const contagens = data.data.map((d: any) => d.count);
      expect([...contagens].sort((a: number, b: number) => b - a)).toEqual(contagens);
    });

    it("the Y axis cuts the counted set", async () => {
      const data = (await (
        await client.get(
          url("advance-analytics-charts?type=custom-work-items&x_axis=PRIORITY&y_axis=COMPLETED_WORK_ITEM_COUNT"),
        )
      ).json()) as any;
      expect(data.data.reduce((s: number, d: any) => s + d.count, 0)).toBe(1);
    });

    it("an unknown X axis falls back to priority instead of blowing up", async () => {
      const res = await client.get(url("advance-analytics-charts?type=custom-work-items&x_axis=INVENTADO"));
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.data.length).toBeGreaterThan(0);
    });

    it("groups by stage group", async () => {
      const data = (await (
        await client.get(url("advance-analytics-charts?type=custom-work-items&x_axis=STATE_GROUPS"))
      ).json()) as any;
      const porGrupo = new Map(data.data.map((d: any) => [d.key, d.count]));
      expect(porGrupo.get("completed")).toBe(1);
      expect(porGrupo.get("started")).toBe(1);
    });
  });

  describe("GET /advance-analytics-stats", () => {
    it("one row per project, with the columns the table consumes", async () => {
      const linhas = (await (await client.get(url("advance-analytics-stats?type=work-items"))).json()) as any[];
      expect(linhas.length).toBe(2);
      const principal = linhas.find((l) => l.project_id === projectId)!;
      expect(principal.completed_work_items).toBe(1);
      expect(principal.started_work_items).toBe(1);
      expect(principal.un_started_work_items).toBe(1);
      expect(principal.project__name).toBeDefined();
    });

    it("within a project, groups by assignee", async () => {
      const res = await client.get(`/workspaces/${wsSlug}/projects/${projectId}/advance-analytics-stats?type=work-items`);
      expect(res.status).toBe(200);
      expect(await res.json()).toBeInstanceOf(Array);
    });
  });

  it("requires authentication", async () => {
    const res = await fetch(`${process.env.API_BASE_URL ?? "http://localhost:8011"}/api/v1${url("advance-analytics")}`);
    expect(res.status).toBe(401);
  });
});
