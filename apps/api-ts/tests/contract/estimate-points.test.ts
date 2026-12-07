/**
 * Estimate points.
 *
 * The request always had the `estimate_point` field in the shared type
 * (`IIssue`), but the backend returned a fixed `null`, did not accept the field on
 * creation/editing, did not know how to sort by `estimate_point__key`, analytics
 * ignored `?type=points` and the module distributions (`*_estimate_points`)
 * were literal zeros. These tests lock the four contracts.
 *
 * `EstimatePoint.value` is text: a scale can be categorical ("P"/"M"/"G").
 * Only what is a number enters the sum — the rest counts as zero, never NaN.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import { apiClient, createApiToken, createProject, createUser, createWorkspace } from "@tests/helpers/factory";

describe("TestEstimatePoints", () => {
  let client: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let wsId: string;
  let projetoId: string; // read fixture (analytics, module, sorting)
  let projetoMutavelId: string; // where POST/PATCH can change freely
  let projetoAlheioId: string;

  const ponto = new Map<string, string>(); // label → EstimatePoint id
  const chamado = new Map<string, string>(); // nickname → request id
  const etapa = new Map<string, string>(); // group → stage id

  /** Creates an estimate with its points and indexes the ids by label. */
  async function criarEstimativa(projectId: string, nome: string, tipo: string, pontos: Array<[number, string]>) {
    const estimate = await prisma.estimate.create({
      data: { workspaceId: wsId, projectId, name: nome, type: tipo },
    });
    for (const [key, value] of pontos) {
      const criado = await prisma.estimatePoint.create({
        data: { estimateId: estimate.id, workspaceId: wsId, projectId, key, value },
      });
      ponto.set(`${nome}:${value}`, criado.id);
    }
    return estimate;
  }

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser({ email: "estimate-dono@plane.test" });
    const ws = await createWorkspace(dono.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    client = apiClient((await createApiToken(dono.id)).token);

    projetoId = (await createProject(ws.id, dono.id, { name: "Principal", identifier: "PRI" })).id;
    projetoMutavelId = (await createProject(ws.id, dono.id, { name: "Mutável", identifier: "MUT" })).id;
    projetoAlheioId = (await createProject(ws.id, dono.id, { name: "Alheio", identifier: "ALH" })).id;

    const etapas = await prisma.state.findMany({ where: { projectId: projetoId, deletedAt: null } });
    for (const e of etapas) etapa.set(e.group, e.id);

    // Numeric scale and category scale, in the same project.
    await criarEstimativa(projetoId, "Pontos", "points", [
      [0, "1"],
      [1, "3"],
      [2, "5"],
    ]);
    await criarEstimativa(projetoId, "Camisas", "categories", [
      [5, "M"],
      [6, "G"],
    ]);
    await criarEstimativa(projetoMutavelId, "Pontos", "points", [
      [0, "2"],
      [1, "8"],
    ]);
    await criarEstimativa(projetoAlheioId, "Pontos", "points", [[0, "13"]]);

    // Fixture of the main project: 5 completed points, 3 in progress,
    // 1 in the backlog, one category (worth 0) and one request without an estimate.
    const fixtures: Array<[string, string, string | null]> = [
      ["concluido", "completed", "Pontos:5"],
      ["andamento", "started", "Pontos:3"],
      ["backlog", "backlog", "Pontos:1"],
      ["categoria", "backlog", "Camisas:M"],
      ["sem_estimate", "backlog", null],
    ];
    for (const [apelido, grupo, rotulo] of fixtures) {
      const criado = await prisma.issue.create({
        data: {
          projectId: projetoId,
          workspaceId: wsId,
          name: `Chamado ${apelido}`,
          stateId: etapa.get(grupo)!,
          sequenceId: chamado.size + 1,
          estimatePointId: rotulo ? ponto.get(rotulo)! : null,
          ...(grupo === "completed" ? { completedAt: new Date() } : {}),
        },
      });
      chamado.set(apelido, criado.id);
    }
  });

  afterAll(() => cleanDb());

  const urlChamados = (projectId: string) => `/workspaces/${wsSlug}/projects/${projectId}/issues/`;

  // ── Request ───────────────────────────────────────────────────────────────

  describe("request", () => {
    it("stores and returns the estimate point on creation", async () => {
      const res = await client.post(urlChamados(projetoMutavelId), {
        name: "Nasce estimado",
        estimate_point: ponto.get("Pontos:2"),
      });
      expect(res.status).toBe(201);
      const criado = (await res.json()) as any;
      expect(criado.estimate_point).toBe(ponto.get("Pontos:2"));

      // And it stays there on read — it is not just an echo of the sent body.
      const detalhe = (await (await client.get(`${urlChamados(projetoMutavelId)}${criado.id}`)).json()) as any;
      expect(detalhe.estimate_point).toBe(ponto.get("Pontos:2"));
    });

    it("rejects, on creation, a point from another project", async () => {
      const res = await client.post(urlChamados(projetoMutavelId), {
        name: "Ponto emprestado",
        estimate_point: ponto.get("Pontos:13"),
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as any).detail).toContain("estimate");
    });

    it("changes the point on editing and records it in the history", async () => {
      const criado = (await (
        await client.post(urlChamados(projetoMutavelId), { name: "Reestimado" })
      ).json()) as any;
      expect(criado.estimate_point).toBeNull();

      const res = await client.patch(`${urlChamados(projetoMutavelId)}${criado.id}`, {
        estimate_point: ponto.get("Pontos:8"),
      });
      expect(res.status).toBe(200);
      expect(((await res.json()) as any).estimate_point).toBe(ponto.get("Pontos:8"));

      const historico = (await (
        await client.get(`${urlChamados(projetoMutavelId)}${criado.id}/history/?activity_type=issue-property`)
      ).json()) as any[];
      // The front reads `estimate_${tipo}` (activity-list.tsx) and shows the label of the
      // point, not the uuid.
      const atividade = historico.find((a) => a.field === "estimate_points");
      expect(atividade).toBeDefined();
      expect(atividade.new_value).toBe("8");
      expect(atividade.old_value).toBeNull();
    });

    it("clears the point with null and records the removal", async () => {
      const criado = (await (
        await client.post(urlChamados(projetoMutavelId), { name: "Desestimado", estimate_point: ponto.get("Pontos:2") })
      ).json()) as any;

      const res = await client.patch(`${urlChamados(projetoMutavelId)}${criado.id}`, { estimate_point: null });
      expect(res.status).toBe(200);
      expect(((await res.json()) as any).estimate_point).toBeNull();

      const historico = (await (
        await client.get(`${urlChamados(projetoMutavelId)}${criado.id}/history/?activity_type=issue-property`)
      ).json()) as any[];
      const remocao = historico.find((a) => a.field === "estimate_points" && a.verb === "removed");
      expect(remocao).toBeDefined();
      expect(remocao.old_value).toBe("2");
      expect(remocao.new_value).toBeNull();
    });

    it("rejects, on editing, a point from another project and does not touch the current value", async () => {
      const criado = (await (
        await client.post(urlChamados(projetoMutavelId), { name: "Intocado", estimate_point: ponto.get("Pontos:2") })
      ).json()) as any;

      const res = await client.patch(`${urlChamados(projetoMutavelId)}${criado.id}`, {
        estimate_point: ponto.get("Pontos:13"),
      });
      expect(res.status).toBe(400);

      const detalhe = (await (await client.get(`${urlChamados(projetoMutavelId)}${criado.id}`)).json()) as any;
      expect(detalhe.estimate_point).toBe(ponto.get("Pontos:2"));
    });
  });

  // ── Sorting ───────────────────────────────────────────────────────────────

  describe("sorting", () => {
    /** Ids of the estimated requests, in the order the listing returned them. */
    const estimados = async (ordem: string) => {
      const page = (await (await client.get(`${urlChamados(projetoId)}?order_by=${ordem}`)).json()) as any;
      const comPonto = new Set([
        chamado.get("backlog"),
        chamado.get("andamento"),
        chamado.get("concluido"),
        chamado.get("categoria"),
      ]);
      return page.results.map((i: any) => i.id).filter((id: string) => comPonto.has(id));
    };

    it("order_by=estimate_point__key follows the scale, not the label", async () => {
      // Scale order: 1 (key 0) · 3 (key 1) · 5 (key 2) · M (key 5).
      expect(await estimados("estimate_point__key")).toEqual([
        chamado.get("backlog"),
        chamado.get("andamento"),
        chamado.get("concluido"),
        chamado.get("categoria"),
      ]);
    });

    it("-estimate_point__key reverses", async () => {
      expect(await estimados("-estimate_point__key")).toEqual([
        chamado.get("categoria"),
        chamado.get("concluido"),
        chamado.get("andamento"),
        chamado.get("backlog"),
      ]);
    });
  });

  // ── Analytics ─────────────────────────────────────────────────────────────

  describe("analytics", () => {
    const url = (caminho: string) => `/workspaces/${wsSlug}/${caminho}&project_ids=${projetoId}`;

    it("tab=work-items&type=points sums the points instead of counting requests", async () => {
      const data = (await (await client.get(url("advance-analytics?tab=work-items&type=points"))).json()) as any;
      expect(data.total_work_items.count).toBe(9); // 5 + 3 + 1 + category (0)
      expect(data.completed_work_items.count).toBe(5);
      expect(data.started_work_items.count).toBe(3);
      expect(data.backlog_work_items.count).toBe(1);
      expect(data.un_started_work_items.count).toBe(0);
    });

    it("without type=points it keeps counting requests", async () => {
      const data = (await (await client.get(url("advance-analytics?tab=work-items"))).json()) as any;
      expect(data.total_work_items.count).toBe(5);
      expect(data.backlog_work_items.count).toBe(3);
    });

    it("charts with type=points sum by stage group", async () => {
      const data = (await (await client.get(url("advance-analytics-charts?type=points&x_axis=STATE_GROUPS"))).json()) as any;
      expect(data.schema).toEqual({ count: "Pontos" });
      const porGrupo = new Map(data.data.map((d: any) => [d.key, d.count]));
      expect(porGrupo.get("completed")).toBe(5);
      expect(porGrupo.get("started")).toBe(3);
      expect(porGrupo.get("backlog")).toBe(1); // the category "M" does not become a point
    });

    it("y_axis=ESTIMATE_POINT_COUNT asks for the same sum", async () => {
      const data = (await (
        await client.get(url("advance-analytics-charts?type=custom-work-items&x_axis=STATE_GROUPS&y_axis=ESTIMATE_POINT_COUNT"))
      ).json()) as any;
      expect(data.schema).toEqual({ count: "Pontos" });
      expect(data.data.reduce((s: number, d: any) => s + d.count, 0)).toBe(9);
    });

    it("x_axis=ESTIMATE_POINTS groups by the scale points", async () => {
      const data = (await (
        await client.get(url("advance-analytics-charts?type=custom-work-items&x_axis=ESTIMATE_POINTS"))
      ).json()) as any;
      const porRotulo = new Map(data.data.map((d: any) => [d.name, d.count]));
      // One request at each used point; the one without an estimate falls into "none".
      expect(porRotulo.get("5")).toBe(1);
      expect(porRotulo.get("M")).toBe(1);
    });

    it("stats with type=points returns the columns in points", async () => {
      const linhas = (await (await client.get(url("advance-analytics-stats?type=points"))).json()) as any[];
      const principal = linhas.find((l) => l.project_id === projetoId)!;
      expect(principal.completed_work_items).toBe(5);
      expect(principal.started_work_items).toBe(3);
      expect(principal.backlog_work_items).toBe(1);
    });
  });

  // ── Module ────────────────────────────────────────────────────────────────

  describe("module distribution", () => {
    it("*_estimate_points really sum", async () => {
      const base = `/workspaces/${wsSlug}/projects/${projetoId}/modules/`;
      const modulo = (await (await client.post(base, { name: "Entrega 1" })).json()) as any;
      const vinculo = await client.post(`${base}${modulo.id}/issues/`, { issues: [...chamado.values()] });
      expect(vinculo.status).toBe(201);

      const detalhe = (await (await client.get(`${base}${modulo.id}/`)).json()) as any;
      expect(detalhe.total_issues).toBe(5);
      expect(detalhe.completed_issues).toBe(1);

      expect(detalhe.total_estimate_points).toBe(9);
      expect(detalhe.completed_estimate_points).toBe(5);
      expect(detalhe.started_estimate_points).toBe(3);
      expect(detalhe.backlog_estimate_points).toBe(1);
      expect(detalhe.unstarted_estimate_points).toBe(0);
      expect(detalhe.cancelled_estimate_points).toBe(0);
    });

    it("an empty module remains all zeros", async () => {
      const base = `/workspaces/${wsSlug}/projects/${projetoId}/modules/`;
      const modulo = (await (await client.post(base, { name: "Entrega vazia" })).json()) as any;
      expect(modulo.total_estimate_points).toBe(0);
      expect(modulo.completed_estimate_points).toBe(0);
    });
  });
});
