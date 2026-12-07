/**
 * Shared serializers — convert Prisma's camelCase into the snake_case
 * the frontend consumes. A field missing here becomes `undefined` in the UI.
 */
import {describe, expect, it} from "bun:test";
import {
  dateOnly,
  isoDate,
  serializeComment,
  serializeDraftIssue,
  serializeIssue,
  serializeLabel,
  serializeModule,
  serializeState,
  serializeTimeLog,
} from "@utils/serialize";

describe("isoDate / dateOnly", () => {
  it("converts Date to ISO and to a plain date", () => {
    const d = new Date("2026-03-04T15:30:00.000Z");
    expect(isoDate(d)).toBe("2026-03-04T15:30:00.000Z");
    expect(dateOnly(d)).toBe("2026-03-04");
  });

  it("returns null for empty values", () => {
    expect(isoDate(null)).toBeNull();
    expect(isoDate(undefined)).toBeNull();
    expect(isoDate("")).toBeNull();
    expect(dateOnly(null)).toBeNull();
  });

  it("passes through already formatted strings", () => {
    expect(isoDate("2026-03-04T00:00:00Z")).toBe("2026-03-04T00:00:00Z");
    expect(dateOnly("2026-03-04T00:00:00Z")).toBe("2026-03-04");
  });
});

describe("serializeIssue", () => {
  const raw = {
    id: "i1",
    sequenceId: 42,
    name: "Corrigir login",
    sortOrder: 100,
    stateId: "s1",
    priority: "urgent",
    labels: [{labelId: "l1"}, {labelId: "l2"}],
    assignees: [{assigneeId: "u1"}],
    projectId: "p1",
    workspaceId: "w1",
    parentId: "i0",
    createdAt: new Date("2026-01-02T03:04:05.000Z"),
    updatedAt: new Date("2026-01-03T03:04:05.000Z"),
    startDate: new Date("2026-01-05T00:00:00.000Z"),
    targetDate: new Date("2026-01-09T00:00:00.000Z"),
    completedAt: null,
    archivedAt: null,
    createdById: "u9",
    updatedById: "u8",
    isDraft: false,
    descriptionHtml: "<p>oi</p>",
    descriptionStripped: "oi",
    descriptionJson: {type: "doc"},
    state: {group: "started", color: "#fff", name: "Em Análise"},
    entityId: "e1",
    entity: {id: "e1", name: "Prefeitura", entityType: "cliente"},
    legacyTicketNumber: "12345",
  };

  it("maps every field to snake_case", () => {
    const out = serializeIssue(raw) as any;
    expect(out.sequence_id).toBe(42);
    expect(out.label_ids).toEqual(["l1", "l2"]);
    expect(out.assignee_ids).toEqual(["u1"]);
    expect(out.state__group).toBe("started");
    expect(out.state__name).toBe("Em Análise");
    expect(out.start_date).toBe("2026-01-05");
    // The due date comes out with a time — that is what distinguishes "due on the 9th" from "due
    // on the 9th at 14:00". The start remains a plain date.
    expect(out.target_date).toBe("2026-01-09T00:00:00.000Z");
    expect(out.created_at).toBe("2026-01-02T03:04:05.000Z");
    expect(out.entity).toEqual({id: "e1", name: "Prefeitura", entity_type: "cliente"});
    expect(out.legacy_ticket_number).toBe("12345");
  });

  it("applies defaults when the relations are not in the include", () => {
    const out = serializeIssue({id: "i2"}) as any;
    expect(out.sequence_id).toBe(0);
    expect(out.sort_order).toBe(65535);
    expect(out.priority).toBe("none");
    expect(out.label_ids).toEqual([]);
    expect(out.assignee_ids).toEqual([]);
    expect(out.description_html).toBe("<p></p>");
    expect(out.description_stripped).toBe("");
    expect(out.state__group).toBeNull();
    expect(out.entity).toBeNull();
    expect(out.is_draft).toBe(false);
    expect(out.is_epic).toBe(false);
  });
});

describe("serializeComment", () => {
  it("builds actor_detail from the author include", () => {
    const out = serializeComment({
      id: "c1",
      workspaceId: "w1",
      projectId: "p1",
      issueId: "i1",
      actorId: "u1",
      actor: {
        id: "u1",
        displayName: "Ana",
        firstName: "Ana",
        lastName: "Silva",
        email: "ana@x.com",
        avatar: "",
        avatarUrl: null,
      },
      createdAt: new Date("2026-02-02T00:00:00.000Z"),
      commentHtml: "<p>ok</p>",
      commentStripped: "ok",
      access: "EXTERNAL",
      parentId: "c0",
    }) as any;
    expect(out.actor_detail.display_name).toBe("Ana");
    expect(out.actor_detail.email).toBe("ana@x.com");
    expect(out.access).toBe("EXTERNAL");
    expect(out.parent).toBe("c0");
    expect(out.comment_reactions).toEqual([]);
  });

  it("returns a null actor_detail when the author was not included", () => {
    const out = serializeComment({id: "c2"}) as any;
    expect(out.actor_detail).toBeNull();
    expect(out.comment_html).toBe("<p></p>");
    expect(out.access).toBe("INTERNAL");
  });
});

describe("serializeState / serializeLabel", () => {
  it("exposes `order` as a mirror of `sequence`", () => {
    const out = serializeState({
      id: "s1",
      name: "A Fazer",
      color: "#64748b",
      group: "unstarted",
      sequence: 15000,
      default: false,
      slug: "a-fazer",
      projectId: "p1",
      workspaceId: "w1",
    }) as any;
    expect(out.order).toBe(15000);
    expect(out.description).toBe("");
  });

  it("normalizes the label optionals", () => {
    const out = serializeLabel({id: "l1", name: "Correção", projectId: "p1", workspaceId: "w1"}) as any;
    expect(out.color).toBe("");
    expect(out.parent).toBeNull();
    expect(out.sla_hours).toBeNull();
    expect(out.sort_order).toBe(65535);
  });

  it("preserves sla_hours when set", () => {
    const out = serializeLabel({id: "l1", name: "Correção", slaHours: 16, parentId: "l0", sortOrder: 1}) as any;
    expect(out.sla_hours).toBe(16);
    expect(out.parent).toBe("l0");
    expect(out.sort_order).toBe(1);
  });
});

describe("serializeModule", () => {
  it("uses _count.moduleIssues as total_issues and maps members/links", () => {
    const out = serializeModule({
      id: "m1",
      name: "Sprint 1",
      workspaceId: "w1",
      projectId: "p1",
      leadId: "u1",
      members: [{memberId: "u1"}, {memberId: "u2"}],
      links: [{id: "ml1", url: "https://x", title: "doc", createdAt: new Date("2026-01-01T00:00:00.000Z")}],
      _count: {moduleIssues: 7},
      completedIssues: 3,
    }) as any;
    expect(out.total_issues).toBe(7);
    expect(out.completed_issues).toBe(3);
    expect(out.member_ids).toEqual(["u1", "u2"]);
    expect(out.link_module[0].url).toBe("https://x");
    expect(out.status).toBe("backlog");
  });

  it("applies zeros/defaults when the module comes without aggregations", () => {
    const out = serializeModule({id: "m2", name: "Vazio"}) as any;
    expect(out.total_issues).toBe(0);
    expect(out.member_ids).toEqual([]);
    expect(out.link_module).toEqual([]);
    expect(out.sort_order).toBe(65535);
    expect(out.view_props).toEqual({filters: {}});
  });
});

describe("serializeTimeLog", () => {
  const bruto = {
    id: "tl1",
    issueId: "i1",
    projectId: "p1",
    workspaceId: "w1",
    memberId: "u1",
    member: {id: "u1", displayName: "mateus"},
    loggedDate: new Date("2026-08-25T00:00:00.000Z"),
    durationMinutes: 90,
    description: "Alguma coisa com certeza",
    isApproved: false,
    approvedById: null,
    createdAt: new Date("2026-08-25T12:00:00.000Z"),
    updatedAt: new Date("2026-08-25T12:00:00.000Z"),
    createdById: "u1",
  };

  it("exposes duration and date in the snake_case the screen reads", () => {
    const out = serializeTimeLog(bruto) as any;
    // The original defect: the screen read duration_minutes/logged_date and got
    // undefined, becoming "NaNh NaNm · Invalid Date".
    expect(out.duration_minutes).toBe(90);
    expect(out.logged_date).toBe("2026-08-25");
    expect(out.description).toBe("Alguma coisa com certeza");
    expect(out.member_id).toBe("u1");
    expect(out.member_detail).toEqual({id: "u1", display_name: "mateus"});
    expect(out.issue_id).toBe("i1");
    expect(out.is_approved).toBe(false);
    expect(out.created_at).toBe("2026-08-25T12:00:00.000Z");
  });

  it("returns no key in camelCase", () => {
    const out = serializeTimeLog(bruto) as any;
    expect(out.durationMinutes).toBeUndefined();
    expect(out.loggedDate).toBeUndefined();
  });

  it("accepts a record with no member loaded and no description", () => {
    const out = serializeTimeLog({id: "tl2", durationMinutes: 0, loggedDate: null}) as any;
    expect(out.member_detail).toBeNull();
    expect(out.description).toBeNull();
    expect(out.duration_minutes).toBe(0);
    expect(out.logged_date).toBeNull();
  });
});

describe("serializeDraftIssue", () => {
  // The drafts screen hides the row without `project_id` and sorts by `created_at`:
  // with the raw Prisma object the header counted 1 and the list stayed empty.
  const raw = {
    id: "d1",
    name: "Rascunho",
    projectId: "p1",
    workspaceId: "w1",
    stateId: "s1",
    priority: "high",
    descriptionHtml: "<p>texto</p>",
    startDate: new Date("2026-10-01T12:00:00.000Z"),
    targetDate: new Date("2026-10-09T23:59:00.000Z"),
    createdAt: new Date("2026-10-08T10:00:00.000Z"),
    updatedAt: new Date("2026-10-08T11:00:00.000Z"),
    createdById: "u1",
    typeId: null,
  };

  it("delivers the draft in the TWorkspaceDraftIssue format", () => {
    expect(serializeDraftIssue(raw)).toMatchObject({
      id: "d1",
      name: "Rascunho",
      project_id: "p1",
      workspace_id: "w1",
      state_id: "s1",
      priority: "high",
      description_html: "<p>texto</p>",
      start_date: "2026-10-01",
      target_date: "2026-10-09T23:59:00.000Z",
      created_at: "2026-10-08T10:00:00.000Z",
      updated_at: "2026-10-08T11:00:00.000Z",
      created_by: "u1",
      label_ids: [],
      assignee_ids: [],
      module_ids: [],
      is_draft: true,
    });
  });

  it("does not leak Prisma's camelCase", () => {
    const out = serializeDraftIssue(raw);
    expect(out).not.toHaveProperty("projectId");
    expect(out).not.toHaveProperty("createdAt");
  });
});
