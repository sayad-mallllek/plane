/**
 * Issue filters — the frontend packs work item filters into a single
 * `filters` query param (JSON, with nested and/or nodes) and sometimes also
 * sends loose params. normalizeFilters merges the two sources; applyIssueFilters
 * translates the result into a Prisma `where`.
 *
 * Each accepted field is covered in isolation and combined, because an
 * unrecognized key makes the filter be SILENTLY ignored (it does not error).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
// The real Prisma: `auth-middleware.test.ts` swaps `@db` for a double and
// Bun's mock.restore() does not undo the swap. Importing `@db` here made these
// tests fail depending on file ORDER — they passed alone and
// broke in the full suite.
import { prismaReal } from "@tests/helpers/prisma-real";
import { cleanDb } from "@tests/helpers/setup";
import { createLabel, createProject, createUser, createWorkspace } from "@tests/helpers/factory";
import { applyIssueFilters, normalizeFilters } from "@utils/filters";
import { fimDoDia, inicioDoDia } from "@utils/prazo";

const prisma = prismaReal();

describe("normalizeFilters", () => {
  it("accepts the Django aliases of each field", () => {
    expect(normalizeFilters({ priority__in: "urgent,high" })).toEqual({ priority: ["urgent", "high"] });
    expect(normalizeFilters({ state_id__in: "s1" })).toEqual({ state: ["s1"] });
    expect(normalizeFilters({ state__group__in: "backlog" })).toEqual({ state_group: ["backlog"] });
    expect(normalizeFilters({ assignee_id__in: "u1" })).toEqual({ assignees: ["u1"] });
    expect(normalizeFilters({ label__in: "l1" })).toEqual({ labels: ["l1"] });
    expect(normalizeFilters({ entity_id__in: "e1" })).toEqual({ entity: ["e1"] });
    expect(normalizeFilters({ created_by_id__in: "u2" })).toEqual({ created_by: ["u2"] });
    expect(normalizeFilters({ mention__in: "u3" })).toEqual({ mentions: ["u3"] });
    expect(normalizeFilters({ project_id__in: "p1" })).toEqual({ project: ["p1"] });
    expect(normalizeFilters({ subscriber_id__in: "u4" })).toEqual({ subscriber: ["u4"] });
    expect(normalizeFilters({ cycle_id__in: "c1" })).toEqual({ cycle: ["c1"] });
    expect(normalizeFilters({ module_id__in: "m1" })).toEqual({ module: ["m1"] });
    expect(normalizeFilters({ start_date: "2026-01-01" })).toEqual({ start_date: ["2026-01-01"] });
    expect(normalizeFilters({ target_date: "2026-01-31" })).toEqual({ target_date: ["2026-01-31"] });
  });

  // With ONE chosen value, the screen switches the operator from `in` to `exact`;
  // dates go as `range`. Without recognizing these suffixes, filtering by a single state
  // returned the whole list (23/11/2026).
  it("accepts the screen's exact and range operators", () => {
    expect(normalizeFilters({ filters: JSON.stringify({ state_id__exact: "s1" }) })).toEqual({ state: ["s1"] });
    expect(normalizeFilters({ filters: JSON.stringify({ priority__exact: "high" }) })).toEqual({ priority: ["high"] });
    expect(normalizeFilters({ filters: JSON.stringify({ state_group__exact: "started" }) })).toEqual({
      state_group: ["started"],
    });
    expect(
      normalizeFilters({ filters: JSON.stringify({ and: [{ target_date__range: "2026-01-01,2026-01-31" }] }) })
    ).toEqual({ target_date: ["2026-01-01", "2026-01-31"] });
    expect(normalizeFilters({ filters: JSON.stringify({ start_date__exact: "2026-02-10" }) })).toEqual({
      start_date: ["2026-02-10"],
    });
  });

  it("splits CSV, flattens arrays and discards empties", () => {
    expect(normalizeFilters({ priority: "urgent, high ,,low" })).toEqual({ priority: ["urgent", "high", "low"] });
    expect(normalizeFilters({ labels: ["a,b", "c"] })).toEqual({ labels: ["a", "b", "c"] });
    expect(normalizeFilters({ priority: "" })).toEqual({});
    expect(normalizeFilters({ priority: null })).toEqual({});
    expect(normalizeFilters({ priority: undefined })).toEqual({});
  });

  it("ignores unknown keys instead of blowing up", () => {
    expect(normalizeFilters({ foo: "bar", cursor: "100:0:0", per_page: "20" })).toEqual({});
  });

  it("reads the frontend's `filters` JSON, including nested and/or", () => {
    const filters = JSON.stringify({
      and: [{ state_group__in: "started" }, { or: [{ priority__in: "medium" }, { priority__in: "urgent" }] }],
    });
    expect(normalizeFilters({ filters })).toEqual({
      state_group: ["started"],
      priority: ["medium", "urgent"],
    });
  });

  it("accepts the flat format (without and/or) of the `filters` JSON", () => {
    const filters = JSON.stringify({ priority__in: "high", labels__in: ["l1", "l2"] });
    expect(normalizeFilters({ filters })).toEqual({ priority: ["high"], labels: ["l1", "l2"] });
  });

  it("merges the `filters` JSON with the loose params", () => {
    const out = normalizeFilters({
      filters: JSON.stringify({ priority__in: "high" }),
      state_group: "started",
    });
    expect(out).toEqual({ priority: ["high"], state_group: ["started"] });
  });

  it("ignores malformed `filters` without losing the loose params", () => {
    expect(normalizeFilters({ filters: "{isso não é json", priority: "low" })).toEqual({ priority: ["low"] });
  });

  it("ignores `filters` that is not an object/array", () => {
    expect(normalizeFilters({ filters: "42" })).toEqual({});
    expect(normalizeFilters({ filters: "null" })).toEqual({});
  });

  it("accumulates the same field coming from both sources", () => {
    const out = normalizeFilters({
      filters: JSON.stringify({ priority__in: "high" }),
      priority: "urgent",
    });
    expect(out.priority.toSorted()).toEqual(["high", "urgent"]);
  });
});

describe("applyIssueFilters", () => {
  let workspaceId: string;
  let projectId: string;
  let otherProjectId: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    const ws = await createWorkspace(user.id);
    workspaceId = ws.id;
    projectId = (await createProject(ws.id, user.id)).id;
    otherProjectId = (await createProject(ws.id, user.id)).id;
  });

  afterAll(() => cleanDb());

  const scopeProject = () => ({ projectId });
  const scopeWorkspace = () => ({ workspaceId });

  it("maps scalar fields straight to columns", async () => {
    const where = await applyIssueFilters(
      {},
      normalizeFilters({ priority: "urgent,high", created_by: "u1" }),
      scopeProject()
    );
    expect(where.priority).toEqual({ in: ["urgent", "high"] });
    expect(where.createdById).toEqual({ in: ["u1"] });
  });

  it("filters by entity (customer/agency)", async () => {
    const where = await applyIssueFilters({}, normalizeFilters({ entity_id__in: "e1,e2" }), scopeWorkspace());
    expect(where.entityId).toEqual({ in: ["e1", "e2"] });
  });

  it("applies project only when the where has not pinned the project yet", async () => {
    const free = await applyIssueFilters({}, normalizeFilters({ project: "p1,p2" }), scopeWorkspace());
    expect(free.projectId).toEqual({ in: ["p1", "p2"] });

    const pinned = await applyIssueFilters({ projectId }, normalizeFilters({ project: "p1" }), scopeProject());
    expect(pinned.projectId).toBe(projectId);
  });

  it("translates assignees and mentions into `some` relations", async () => {
    const where = await applyIssueFilters({}, normalizeFilters({ assignees: "u1", mentions: "u2" }), scopeProject());
    expect(where.assignees).toEqual({ some: { assigneeId: { in: ["u1"] }, deletedAt: null } });
    // IssueMention.mentionId — the old name (`mentionedId`) does not exist in the schema
    // and made Prisma reject the entire query.
    expect(where.mentions).toEqual({ some: { mentionId: { in: ["u2"] }, deletedAt: null } });
  });

  it("generates a where Prisma accepts for mentions, subscribers, cycle and module", async () => {
    const where = await applyIssueFilters(
      { projectId, deletedAt: null },
      normalizeFilters({
        mention_id__in: "00000000-0000-0000-0000-000000000000",
        subscriber_id__in: "00000000-0000-0000-0000-000000000000",
        cycle_id__in: "00000000-0000-0000-0000-000000000000",
        module_id__in: "00000000-0000-0000-0000-000000000000",
      }),
      scopeProject()
    );
    expect(where.subscribers).toEqual({
      some: { subscriberId: { in: ["00000000-0000-0000-0000-000000000000"] }, deletedAt: null },
    });
    expect(where.cycleIssues.some.cycleId.in).toHaveLength(1);
    expect(where.moduleIssues.some.moduleId.in).toHaveLength(1);
    // Proof that the where is valid: Prisma runs it without an argument error.
    expect(await prisma.issue.findMany({ where, take: 1 })).toEqual([]);
  });

  it("in project scope uses exactly the given label ids", async () => {
    const label = await createLabel(projectId, workspaceId, { name: "Correção" });
    const where = await applyIssueFilters({}, normalizeFilters({ labels: label.id }), scopeProject());
    expect(where.labels.some.labelId.in).toEqual([label.id]);
  });

  it("in workspace scope expands same-name labels in other projects", async () => {
    const a = await createLabel(projectId, workspaceId, { name: "Melhoria" });
    const b = await createLabel(otherProjectId, workspaceId, { name: "Melhoria" });
    const where = await applyIssueFilters({}, normalizeFilters({ labels: a.id }), scopeWorkspace());
    const ids: string[] = where.labels.some.labelId.in;
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
  });

  it("in workspace scope expands same-name states in other projects", async () => {
    const todoA = await prisma.state.findFirstOrThrow({ where: { projectId, name: "Todo" } });
    const todoB = await prisma.state.findFirstOrThrow({ where: { projectId: otherProjectId, name: "Todo" } });
    const where = await applyIssueFilters({}, normalizeFilters({ state: todoA.id }), scopeWorkspace());
    expect(where.stateId.in).toContain(todoA.id);
    expect(where.stateId.in).toContain(todoB.id);
  });

  it("resolves state_group to state ids within the scope", async () => {
    const where = await applyIssueFilters({}, normalizeFilters({ state_group: "completed" }), scopeProject());
    const done = await prisma.state.findFirstOrThrow({ where: { projectId, group: "completed" } });
    expect(where.stateId.in).toEqual([done.id]);

    const otherDone = await prisma.state.findFirstOrThrow({ where: { projectId: otherProjectId, group: "completed" } });
    const wsWhere = await applyIssueFilters({}, normalizeFilters({ state_group: "completed" }), scopeWorkspace());
    expect(wsWhere.stateId.in).toContain(done.id);
    expect(wsWhere.stateId.in).toContain(otherDone.id);
  });

  // The "load more" of a board column by stage sends `state_name`.
  it("state_name filters by same-name states in the scope", async () => {
    expect(normalizeFilters({ state_name: "Todo" })).toEqual({ state_name: ["Todo"] });
    const todoA = await prisma.state.findFirstOrThrow({ where: { projectId, name: "Todo" } });
    const todoB = await prisma.state.findFirstOrThrow({ where: { projectId: otherProjectId, name: "Todo" } });
    const where = await applyIssueFilters({}, normalizeFilters({ state_name: "Todo" }), scopeWorkspace());
    expect(where.stateId.in.toSorted()).toEqual([todoA.id, todoB.id].toSorted());
  });

  // The screen combines conditions with "and": state AND state group. Adding the
  // two returned the whole group when the person chose one of its stages.
  it("state and state group together require both", async () => {
    const backlog = await prisma.state.findFirstOrThrow({ where: { projectId, group: "backlog" } });
    const started = await prisma.state.findFirstOrThrow({ where: { projectId, group: "started" } });
    const fora = await applyIssueFilters(
      {},
      normalizeFilters({ state: backlog.id, state_group: "started" }),
      scopeProject()
    );
    expect(fora.stateId).toEqual({ in: [] });

    const dentro = await applyIssueFilters(
      {},
      normalizeFilters({ state: started.id, state_group: "started" }),
      scopeProject()
    );
    expect(dentro.stateId).toEqual({ in: [started.id] });
  });

  it("a group without a matching state returns an empty set (and not the whole list)", async () => {
    const where = await applyIssueFilters({}, normalizeFilters({ state_group: "grupo_inexistente" }), scopeProject());
    expect(where.stateId).toEqual({ in: [] });

    const byId = await applyIssueFilters(
      {},
      normalizeFilters({ state: "00000000-0000-0000-0000-000000000000" }),
      scopeWorkspace()
    );
    expect(byId.stateId.in).toEqual(["00000000-0000-0000-0000-000000000000"]);
  });

  it("does not touch stateId when no state filter was requested", async () => {
    const where = await applyIssueFilters({}, normalizeFilters({ priority: "low" }), scopeProject());
    expect(where.stateId).toBeUndefined();
  });

  /**
   * Now that the due date has a time, each bound takes the EDGE of its day: the
   * start for `gte`, the end for `lte`. With `lte` at 00:00, a range that
   * ends on 31/01 would lose everything due throughout day 31 itself — and
   * the legacy Django, comparing against a DATE column, always included the
   * whole day. See @utils/prazo.
   */
  it("interprets a 'from;to' date range covering whole days", async () => {
    const where = await applyIssueFilters(
      {},
      normalizeFilters({ target_date: "2026-01-01;2026-01-31" }),
      scopeProject()
    );
    expect(where.targetDate.gte).toEqual(inicioDoDia(2026, 1, 1));
    expect(where.targetDate.lte).toEqual(fimDoDia(2026, 1, 31));
  });

  it("accepts a single date and ignores invalid dates", async () => {
    // A loose date is the WHOLE DAY. Before, it became an exact equality against
    // UTC midnight, which only matched while no date had a time.
    const exact = await applyIssueFilters({}, normalizeFilters({ start_date: "2026-02-10" }), scopeProject());
    expect(exact.startDate).toEqual({ gte: inicioDoDia(2026, 2, 10), lte: fimDoDia(2026, 2, 10) });

    const bad = await applyIssueFilters({}, normalizeFilters({ start_date: "não-é-data" }), scopeProject());
    expect(bad.startDate).toBeUndefined();

    const halfBad = await applyIssueFilters({}, normalizeFilters({ target_date: "xx;2026-03-01" }), scopeProject());
    expect(halfBad.targetDate).toEqual({ lte: fimDoDia(2026, 3, 1) });
  });

  it("a bound that already has a time is respected literally", async () => {
    const where = await applyIssueFilters(
      {},
      normalizeFilters({ target_date: "2026-01-10T14:00:00.000Z;before" }),
      scopeProject()
    );
    expect(where.targetDate).toEqual({ lte: new Date("2026-01-10T14:00:00.000Z") });
  });

  /**
   * The filter panel sends the two bounds of the range as separate
   * entries ("<date>;after,<date>;before") — `toArray` splits on the comma.
   * Reading only the first entry and treating the token as if it were a date, the
   * range became an equality on the start date and the listing came back empty.
   */
  describe("range in separate entries", () => {
    const alvo = async (valor: string) =>
      (await applyIssueFilters({}, normalizeFilters({ target_date: valor }), scopeProject())).targetDate;

    it("builds gte/lte from the after/before tokens", async () => {
      expect(await alvo("2026-01-01;after,2026-01-31;before")).toEqual({
        gte: inicioDoDia(2026, 1, 1),
        lte: fimDoDia(2026, 1, 31),
      });
    });

    it("accepts only the lower bound", async () => {
      expect(await alvo("2026-01-01;after")).toEqual({ gte: inicioDoDia(2026, 1, 1) });
    });

    it("accepts only the upper bound", async () => {
      expect(await alvo("2026-01-31;before")).toEqual({ lte: fimDoDia(2026, 1, 31) });
    });

    it("recognizes the from/to and gte/lte aliases", async () => {
      expect(await alvo("2026-04-01;from,2026-04-30;to")).toEqual({
        gte: inicioDoDia(2026, 4, 1),
        lte: fimDoDia(2026, 4, 30),
      });
      expect(await alvo("2026-05-01;GTE,2026-05-31;LTE")).toEqual({
        gte: inicioDoDia(2026, 5, 1),
        lte: fimDoDia(2026, 5, 31),
      });
    });

    it("two dates without a token also form a range, in the right order", async () => {
      expect(await alvo("2026-06-30,2026-06-01")).toEqual({
        gte: inicioDoDia(2026, 6, 1),
        lte: fimDoDia(2026, 6, 30),
      });
    });

    it("a date with an unknown token becomes the whole day", async () => {
      expect(await alvo("2026-07-15;seila")).toEqual({
        gte: inicioDoDia(2026, 7, 15),
        lte: fimDoDia(2026, 7, 15),
      });
    });
  });

  it("a where without filters stays untouched", async () => {
    const where = await applyIssueFilters({ projectId }, normalizeFilters({ page: "2" }), scopeProject());
    expect(where).toEqual({ projectId });
  });

  it("combines several filters in the same where", async () => {
    const label = await createLabel(projectId, workspaceId, { name: "Projeto" });
    const where = await applyIssueFilters(
      { projectId },
      normalizeFilters({
        filters: JSON.stringify({
          and: [{ priority__in: "urgent" }, { state_group__in: "started" }, { labels__in: label.id }],
        }),
        assignees: "u1",
      }),
      scopeProject()
    );
    expect(where.priority).toEqual({ in: ["urgent"] });
    expect(where.stateId.in.length).toBeGreaterThan(0);
    expect(where.labels.some.labelId.in).toContain(label.id);
    expect(where.assignees.some.assigneeId.in).toEqual(["u1"]);
    expect(where.projectId).toBe(projectId);
  });
});
