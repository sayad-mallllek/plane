/**
 * Issue list filters — PROJECT level and WORKSPACE level.
 *
 * The frontend filter panel sends everything in `filters` (JSON, with
 * and/or nodes); integrations and direct links send loose params. Both formats
 * must produce the same selection, and a filter that matches nothing must
 * return an empty list — never the whole list (the classic silent failure).
 */
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import prisma from "@db";
import {cleanDb} from "@tests/helpers/setup";
import {inicioRecebido} from "@utils/prazo";
import {
  addAssignee,
  addLabelToIssue,
  addMention,
  addSubscriber,
  apiClient,
  createApiToken,
  createCycle,
  createEntity,
  createIssue,
  createLabel,
  createMemberWithToken,
  createModule,
  createProject,
  createUser,
  createWorkspace,
  projectStates,
} from "@tests/helpers/factory";

type Envelope = {
  results: any[];
  total_count: number;
  total_results: number;
  next_cursor: string;
  prev_cursor: string;
  next_page_results: boolean;
  prev_page_results: boolean;
};

const ids = (e: Envelope) => e.results.map((i) => i.id).sort();

describe("Issue filters", () => {
  let client: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let workspaceId: string;
  let projectA: string;
  let projectB: string;
  let adminId: string;
  let assigneeId: string;
  let watcherId: string;
  let entity1: string;
  let entity2: string;
  let labelCorrecaoA: string;
  let labelCorrecaoB: string;
  let labelMelhoria: string;
  let cycleId: string;
  let moduleId: string;
  let stateTodo: string;
  let stateProgress: string;
  let stateDone: string;
  let stateTodoB: string;
  // issues
  let i1: string; // urgent / Todo / Correção / assignee / entity1 / dates
  let i2: string; // high / In Progress / Melhoria / entity2 / mention+subscriber
  let i3: string; // none / Done / created by another user
  let i4: string; // cycle + module
  let i5: string; // project B, urgent, label "Correção" (same name)

  beforeAll(async () => {
    await cleanDb();
    const admin = await createUser();
    adminId = admin.id;
    const token = await createApiToken(admin.id);
    client = apiClient(token.token);
    const ws = await createWorkspace(admin.id);
    wsSlug = ws.slug;
    workspaceId = ws.id;

    projectA = (await createProject(ws.id, admin.id, {identifier: "PRJA"})).id;
    projectB = (await createProject(ws.id, admin.id, {identifier: "PRJB"})).id;

    const statesA = await projectStates(projectA);
    stateTodo = statesA.byName.get("Todo")!.id;
    stateProgress = statesA.byName.get("In Progress")!.id;
    stateDone = statesA.byName.get("Done")!.id;
    stateTodoB = (await projectStates(projectB)).byName.get("Todo")!.id;

    const assignee = await createMemberWithToken(ws.id, 15, projectA, 15);
    assigneeId = assignee.user.id;
    const watcher = await createMemberWithToken(ws.id, 15, projectA, 15);
    watcherId = watcher.user.id;

    entity1 = (await createEntity(ws.id, {name: "Prefeitura Alfa"})).id;
    entity2 = (await createEntity(ws.id, {name: "Prefeitura Beta"})).id;

    labelCorrecaoA = (await createLabel(projectA, ws.id, {name: "Correção"})).id;
    labelMelhoria = (await createLabel(projectA, ws.id, {name: "Melhoria"})).id;
    labelCorrecaoB = (await createLabel(projectB, ws.id, {name: "Correção"})).id;

    cycleId = (await createCycle(projectA, ws.id, admin.id, {name: "Sprint 1"})).id;
    moduleId = (await createModule(projectA, ws.id, {name: "Financeiro"})).id;

    i1 = (
      await createIssue(projectA, workspaceId, {
        name: "Erro no login",
        priority: "urgent",
        stateId: stateTodo,
        entityId: entity1,
        createdById: adminId,
        // Stores the same instant the API stores when it receives "2026-01-01":
        // midnight IN THE OFFICE TIMEZONE. Pinning UTC midnight put the
        // start at 20h on 12/31 for whoever looks at the screen, and the filter by
        // 01/01 — which now cuts the local day — stopped finding it.
        startDate: inicioRecebido("2026-01-01")!,
        targetDate: new Date("2026-01-10"),
        sequenceId: 1,
        legacyTicketNumber: "458325",
      })
    ).id;
    await addLabelToIssue(i1, labelCorrecaoA, projectA, workspaceId);
    await addAssignee(i1, assigneeId, projectA, workspaceId);

    i2 = (
      await createIssue(projectA, workspaceId, {
        name: "Relatório lento",
        priority: "high",
        stateId: stateProgress,
        entityId: entity2,
        createdById: adminId,
        targetDate: new Date("2026-02-20"),
        sequenceId: 2,
      })
    ).id;
    await addLabelToIssue(i2, labelMelhoria, projectA, workspaceId);
    await addMention(i2, watcherId, projectA, workspaceId);
    await addSubscriber(i2, watcherId, projectA, workspaceId);

    i3 = (
      await createIssue(projectA, workspaceId, {
        name: "Ajuste concluído",
        priority: "none",
        stateId: stateDone,
        createdById: assigneeId,
        sequenceId: 3,
      })
    ).id;

    i4 = (await createIssue(projectA, workspaceId, {name: "No ciclo e no módulo", priority: "low", sequenceId: 4})).id;
    await prisma.cycleIssue.create({data: {cycleId, issueId: i4, projectId: projectA, workspaceId}});
    await prisma.moduleIssue.create({data: {moduleId, issueId: i4, projectId: projectA, workspaceId}});

    i5 = (
      await createIssue(projectB, workspaceId, {name: "Outro projeto", priority: "urgent", stateId: stateTodoB, sequenceId: 1})
    ).id;
    await addLabelToIssue(i5, labelCorrecaoB, projectB, workspaceId);
  });

  afterAll(() => cleanDb());

  const projectUrl = () => `/workspaces/${wsSlug}/projects/${projectA}/issues/`;
  const wsUrl = () => `/workspaces/${wsSlug}/issues/`;

  async function listProject(qs = ""): Promise<Envelope> {
    const res = await client.get(`${projectUrl()}${qs}`);
    expect(res.status).toBe(200);
    return (await res.json()) as Envelope;
  }

  async function listWorkspace(qs = ""): Promise<Envelope> {
    const res = await client.get(`${wsUrl()}${qs}`);
    expect(res.status).toBe(200);
    return (await res.json()) as Envelope;
  }

  const jsonFilters = (conditions: Record<string, unknown>[]) =>
    `?filters=${encodeURIComponent(JSON.stringify({and: conditions}))}`;

  // ── Response shape and pagination ─────────────────────────────────────────

  describe("envelope and pagination", () => {
    it("returns the complete paginated envelope", async () => {
      const page = await listProject();
      expect(page.results).toBeInstanceOf(Array);
      expect(page.total_count).toBe(4);
      expect(page.total_results).toBe(4);
      expect(page.next_cursor).toBe("100:1:0");
      expect(page.prev_cursor).toBe("100:0:1");
      expect(page.next_page_results).toBe(false);
      expect(page.prev_page_results).toBe(false);
    });

    it("each item carries the issue serializer contract", async () => {
      const page = await listProject();
      const item = page.results.find((i) => i.id === i1);
      expect(item.sequence_id).toBe(1);
      expect(item.priority).toBe("urgent");
      expect(item.label_ids).toEqual([labelCorrecaoA]);
      expect(item.assignee_ids).toEqual([assigneeId]);
      expect(item.state__group).toBe("unstarted");
      expect(item.target_date).toBe("2026-01-10T00:00:00.000Z");
      expect(item.entity).toMatchObject({id: entity1, name: "Prefeitura Alfa"});
    });

    it("navigates the pages using the cursor", async () => {
      const first = await listProject("?cursor=2:0:0");
      expect(first.results).toHaveLength(2);
      expect(first.total_count).toBe(4);
      expect(first.next_page_results).toBe(true);
      expect(first.prev_page_results).toBe(false);

      const second = await listProject(`?cursor=${first.next_cursor}`);
      expect(second.results).toHaveLength(2);
      expect(second.next_page_results).toBe(false);
      expect(second.prev_page_results).toBe(true);

      // disjoint pages
      const overlap = ids(first).filter((id) => ids(second).includes(id));
      expect(overlap).toEqual([]);
    });

    it("a page beyond the end returns an empty list but keeps the total", async () => {
      const page = await listProject("?cursor=2:99:0");
      expect(page.results).toEqual([]);
      expect(page.total_count).toBe(4);
    });
  });

  // ── Ordering ─────────────────────────────────────────────────────────────

  describe("ordering", () => {
    it("order_by=sequence_id sorts ascending", async () => {
      const page = await listProject("?order_by=sequence_id");
      expect(page.results.map((i) => i.sequence_id)).toEqual([1, 2, 3, 4]);
    });

    it("order_by=-sequence_id reverses", async () => {
      const page = await listProject("?order_by=-sequence_id");
      expect(page.results.map((i) => i.sequence_id)).toEqual([4, 3, 2, 1]);
    });

    it("an unknown order_by falls back to the default without error", async () => {
      const page = await listProject("?order_by=campo_inexistente");
      expect(page.results).toHaveLength(4);
    });

    it("order_by=target_date puts the ones without a due date last", async () => {
      const page = await listProject("?order_by=target_date");
      const withDates = page.results.filter((i) => i.target_date).map((i) => i.target_date);
      expect(withDates).toEqual(["2026-01-10T00:00:00.000Z", "2026-02-20T00:00:00.000Z"]);
    });
  });

  // ── Isolated filters ─────────────────────────────────────────────────────

  describe("isolated filters (loose params)", () => {
    it("priority", async () => {
      expect(ids(await listProject("?priority=urgent"))).toEqual([i1]);
      expect(ids(await listProject("?priority=urgent,high")).sort()).toEqual([i1, i2].sort());
    });

    it("state (id)", async () => {
      expect(ids(await listProject(`?state=${stateDone}`))).toEqual([i3]);
    });

    it("state_group", async () => {
      expect(ids(await listProject("?state_group=completed"))).toEqual([i3]);
      expect(ids(await listProject("?state_group=unstarted,started")).sort()).toEqual([i1, i2].sort());
    });

    it("labels", async () => {
      expect(ids(await listProject(`?labels=${labelMelhoria}`))).toEqual([i2]);
    });

    it("assignees", async () => {
      expect(ids(await listProject(`?assignees=${assigneeId}`))).toEqual([i1]);
    });

    it("created_by", async () => {
      expect(ids(await listProject(`?created_by=${assigneeId}`))).toEqual([i3]);
    });

    it("entity (entity_id__in)", async () => {
      expect(ids(await listProject(`?entity_id__in=${entity1}`))).toEqual([i1]);
      expect(ids(await listProject(`?entity_id__in=${entity1},${entity2}`)).sort()).toEqual([i1, i2].sort());
    });

    it("mentions", async () => {
      expect(ids(await listProject(`?mention_id__in=${watcherId}`))).toEqual([i2]);
    });

    it("subscriber", async () => {
      expect(ids(await listProject(`?subscriber_id__in=${watcherId}`))).toEqual([i2]);
    });

    it("cycle", async () => {
      expect(ids(await listProject(`?cycle_id__in=${cycleId}`))).toEqual([i4]);
    });

    it("module", async () => {
      expect(ids(await listProject(`?module_id__in=${moduleId}`))).toEqual([i4]);
    });

    it("target_date as an interval", async () => {
      expect(ids(await listProject("?target_date=2026-01-01;2026-01-31"))).toEqual([i1]);
      expect(ids(await listProject("?target_date=2026-01-01;2026-12-31")).sort()).toEqual([i1, i2].sort());
    });

    it("exact start_date", async () => {
      expect(ids(await listProject("?start_date=2026-01-01"))).toEqual([i1]);
    });

    it("legacy_ticket_number", async () => {
      expect(ids(await listProject("?legacy_ticket_number=458325"))).toEqual([i1]);
    });
  });

  // ── JSON format of the filter panel ──────────────────────────────────────

  describe("`filters` JSON format", () => {
    it("single condition nested in `and`", async () => {
      expect(ids(await listProject(jsonFilters([{priority__in: "urgent"}])))).toEqual([i1]);
    });

    it("conditions nested in `or` inside `and`", async () => {
      const qs = `?filters=${encodeURIComponent(
        JSON.stringify({and: [{or: [{priority__in: "urgent"}, {priority__in: "high"}]}]}),
      )}`;
      expect(ids(await listProject(qs)).sort()).toEqual([i1, i2].sort());
    });

    it("flat format (no and/or)", async () => {
      const qs = `?filters=${encodeURIComponent(JSON.stringify({state_group__in: "completed"}))}`;
      expect(ids(await listProject(qs))).toEqual([i3]);
    });

    it("JSON and loose param add up", async () => {
      const qs = `${jsonFilters([{state_group__in: "unstarted"}])}&priority=urgent`;
      expect(ids(await listProject(qs))).toEqual([i1]);
    });

    it("malformed JSON is ignored (does not break the listing)", async () => {
      const page = await listProject("?filters=%7Bnao-e-json");
      expect(page.results).toHaveLength(4);
    });
  });

  // ── Combined filters ─────────────────────────────────────────────────────

  describe("combined filters", () => {
    it("priority + state group", async () => {
      expect(ids(await listProject("?priority=urgent&state_group=unstarted"))).toEqual([i1]);
      expect(await listProject("?priority=urgent&state_group=completed").then(ids)).toEqual([]);
    });

    it("label + assignee + entity", async () => {
      const qs = `?labels=${labelCorrecaoA}&assignees=${assigneeId}&entity_id__in=${entity1}`;
      expect(ids(await listProject(qs))).toEqual([i1]);
    });

    it("three filters where one does not match returns empty", async () => {
      const qs = `?labels=${labelCorrecaoA}&assignees=${assigneeId}&priority=low`;
      expect(ids(await listProject(qs))).toEqual([]);
    });

    it("date range + priority", async () => {
      expect(ids(await listProject("?target_date=2026-02-01;2026-03-01&priority=high"))).toEqual([i2]);
    });
  });

  // ── Filters that do not match and invalid values ─────────────────────────

  describe("values with no match or invalid", () => {
    it("a nonexistent priority returns an empty list", async () => {
      const page = await listProject("?priority=critica");
      expect(page.results).toEqual([]);
      expect(page.total_count).toBe(0);
    });

    it("a nonexistent state group returns an empty list", async () => {
      expect(ids(await listProject("?state_group=inexistente"))).toEqual([]);
    });

    it("a valid but nonexistent uuid returns an empty list", async () => {
      expect(ids(await listProject("?assignees=00000000-0000-0000-0000-000000000000"))).toEqual([]);
      expect(ids(await listProject("?labels=00000000-0000-0000-0000-000000000000"))).toEqual([]);
    });

    it("an invalid date is ignored instead of breaking the route", async () => {
      const page = await listProject("?target_date=ontem");
      expect(page.results).toHaveLength(4);
    });

    it("an unknown parameter is ignored", async () => {
      const page = await listProject("?filtro_que_nao_existe=1");
      expect(page.results).toHaveLength(4);
    });
  });

  // ── group_by ───────────────────────────────────────────────────────────────

  describe("group_by", () => {
    it("groups by priority with one block per known value", async () => {
      const res = await client.get(`${projectUrl()}?group_by=priority`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.total_count).toBe(4);
      expect(Object.keys(data.results).sort()).toEqual(["high", "low", "medium", "none", "urgent"]);
      expect(data.results.urgent.results.map((i: any) => i.id)).toEqual([i1]);
      expect(data.results.medium.results).toEqual([]);
      expect(data.results.urgent.total_results).toBe(1);
    });

    it("groups by state__group", async () => {
      const res = await client.get(`${projectUrl()}?group_by=state__group`);
      const data = (await res.json()) as any;
      expect(Object.keys(data.results).sort()).toEqual([
        "backlog",
        "cancelled",
        "completed",
        "started",
        "triage",
        "unstarted",
      ]);
      expect(data.results.completed.results.map((i: any) => i.id)).toEqual([i3]);
    });

    it("groups by state_id using the project's states", async () => {
      const res = await client.get(`${projectUrl()}?group_by=state_id`);
      const data = (await res.json()) as any;
      expect(data.results[stateDone].results.map((i: any) => i.id)).toEqual([i3]);
    });

    it("group_by respects the applied filters", async () => {
      const res = await client.get(`${projectUrl()}?group_by=priority&state_group=completed`);
      const data = (await res.json()) as any;
      expect(data.total_count).toBe(1);
      expect(data.results.none.results.map((i: any) => i.id)).toEqual([i3]);
      expect(data.results.urgent.results).toEqual([]);
    });
  });

  // ── Workspace level ──────────────────────────────────────────────────────

  describe("workspace-level listing", () => {
    it("returns issues from every project the user is a member of", async () => {
      const page = await listWorkspace();
      expect(ids(page)).toEqual([i1, i2, i3, i4, i5].sort());
    });

    it("project_id limits to one project", async () => {
      expect(ids(await listWorkspace(`?project_id=${projectB}`))).toEqual([i5]);
    });

    it("project filter (CSV) respects the accessible projects", async () => {
      expect(ids(await listWorkspace(`?project_id__in=${projectA}`)).sort()).toEqual([i1, i2, i3, i4].sort());
    });

    it("entity_id filters at the workspace level", async () => {
      expect(ids(await listWorkspace(`?entity_id=${entity2}`))).toEqual([i2]);
    });

    it("a label id matches labels of the same name in other projects", async () => {
      // "Correção" exists in both projects with different ids; the workspace
      // view deduplicates by name, so selecting one id brings both.
      expect(ids(await listWorkspace(`?labels=${labelCorrecaoA}`)).sort()).toEqual([i1, i5].sort());
    });

    it("a state id matches states of the same name in other projects", async () => {
      expect(ids(await listWorkspace(`?state=${stateTodo}`)).sort()).toEqual([i1, i5].sort());
    });

    it("state_group resolves across all workspace projects", async () => {
      expect(ids(await listWorkspace("?state_group=unstarted")).sort()).toEqual([i1, i5].sort());
    });

    it("type=my_issues brings only the ones assigned to the caller", async () => {
      const page = await listWorkspace("?type=my_issues");
      expect(page.results).toEqual([]);
    });

    it("assignees=me is an alias for the user themselves", async () => {
      await addAssignee(i3, adminId, projectA, workspaceId);
      expect(ids(await listWorkspace("?assignees=me"))).toEqual([i3]);
      await prisma.issueAssignee.deleteMany({where: {issueId: i3, assigneeId: adminId}});
    });

    it("combines priority and entity", async () => {
      expect(ids(await listWorkspace(`?priority=high&entity_id__in=${entity2}`))).toEqual([i2]);
      expect(ids(await listWorkspace(`?priority=urgent&entity_id__in=${entity2}`))).toEqual([]);
    });

    it("accepts the same `filters` JSON as the project level", async () => {
      const qs = `?filters=${encodeURIComponent(JSON.stringify({and: [{priority__in: "urgent"}]}))}`;
      expect(ids(await listWorkspace(qs)).sort()).toEqual([i1, i5].sort());
    });

    it("a filter without a match returns an empty list", async () => {
      const page = await listWorkspace("?priority=critica");
      expect(page.results).toEqual([]);
      expect(page.total_count).toBe(0);
    });
  });

  // ── Isolation and authorization ──────────────────────────────────────────

  describe("isolation and authorization", () => {
    it("issues from another workspace never appear", async () => {
      const outsider = await createUser();
      const otherWs = await createWorkspace(outsider.id);
      const otherProject = await createProject(otherWs.id, outsider.id);
      await createIssue(otherProject.id, otherWs.id, {name: "Segredo alheio", priority: "urgent"});

      const page = await listWorkspace("?priority=urgent");
      expect(page.results.every((i: any) => i.workspace_id === workspaceId)).toBe(true);
      expect(page.results.some((i: any) => i.name === "Segredo alheio")).toBe(false);
    });

    it("a workspace member without access to the project does not see its issues", async () => {
      const stranger = await createMemberWithToken(workspaceId, 15);
      const strangerClient = apiClient(stranger.token);
      const res = await strangerClient.get(wsUrl());
      expect(res.status).toBe(200);
      expect(((await res.json()) as Envelope).results).toEqual([]);
    });

    it("without a token it returns 401", async () => {
      const anon = apiClient("token-invalido");
      expect((await anon.get(projectUrl())).status).toBe(401);
      expect((await anon.get(wsUrl())).status).toBe(401);
    });

    it("a non-member of the workspace receives 403", async () => {
      const outsider = await createUser();
      const token = await createApiToken(outsider.id);
      const outsiderClient = apiClient(token.token);
      expect((await outsiderClient.get(wsUrl())).status).toBe(403);
      expect((await outsiderClient.get(projectUrl())).status).toBe(403);
    });

    it("a nonexistent workspace returns 404", async () => {
      const res = await client.get(`/workspaces/nao-existe/issues/`);
      expect(res.status).toBe(404);
    });

    it("a nonexistent project returns 404", async () => {
      const res = await client.get(
        `/workspaces/${wsSlug}/projects/00000000-0000-0000-0000-000000000000/issues/`,
      );
      expect(res.status).toBe(404);
    });
  });
});
