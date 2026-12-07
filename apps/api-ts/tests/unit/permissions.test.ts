/**
 * Catalog of configurable roles (H1–H3). Levels are structural:
 * resolveRole() matches the association's `role` column (Int) with the WorkflowRole's
 * `level`, so a divergent level silently disables the workflow.
 */
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import prisma from "@db";
import {cleanDb} from "@tests/helpers/setup";
import {createProject, createUser, createWorkspace} from "@tests/helpers/factory";
import {
  ALL_ACTIONS,
  DEFAULT_ROLES,
  DEFAULT_TRANSITIONS,
  EProjectAction,
  STATE,
  roleCan,
  canOwnOrAll,
  defaultRoleForLevel,
  isTransitionAllowed,
  seedWorkflowRoles,
  type EffectiveRole,
} from "@utils/permissions";

const role = (key: string) => DEFAULT_ROLES.find((r) => r.key === key)!;

describe("DEFAULT_ROLES", () => {
  it("defines the 7 system roles with the levels of the legacy enum", () => {
    expect(DEFAULT_ROLES.map((r) => [r.key, r.level])).toEqual([
      ["guest", 5],
      ["atendimento", 6],
      ["qualidade", 8],
      ["member", 15],
      ["ti", 12],
      ["gestor_projeto", 18],
      ["admin", 20],
    ]);
  });

  it("admin holds every action in the catalog", () => {
    expect(role("admin").permissions).toEqual(ALL_ACTIONS);
  });

  it("Viewer only reads", () => {
    // `issue.require_comment_to_move` is an obligation, not a power: it is checked for
    // every role and only matters if the Viewer gains a way to move.
    // `intake.review_urgent` comes to everyone at the owner's request (23/11/2026), until
    // he adjusts it on the Roles screen.
    expect(role("guest").permissions).toEqual([
      EProjectAction.ISSUE_VIEW,
      EProjectAction.ISSUE_REQUIRE_COMMENT_TO_MOVE,
      EProjectAction.COMMENT_READ,
      EProjectAction.ATTACHMENT_VIEW,
      EProjectAction.INTAKE_REVIEW_URGENT,
      EProjectAction.WIKI_VIEW,
    ]);
  });

  it("Support opens intake but never creates/edits a work item", () => {
    const atendimento = role("atendimento").permissions;
    expect(atendimento).toContain(EProjectAction.INTAKE_CREATE);
    expect(atendimento).toContain(EProjectAction.COMMENT_CREATE);
    expect(atendimento).not.toContain(EProjectAction.ISSUE_CREATE);
    expect(atendimento).not.toContain(EProjectAction.ISSUE_EDIT_OWN);
  });

  it("only admin and Manager move states freely", () => {
    const livres = DEFAULT_ROLES.filter((r) => r.permissions.includes(EProjectAction.STATE_MOVE_UNRESTRICTED));
    expect(livres.map((r) => r.key).sort()).toEqual(["admin", "gestor_projeto"]);
  });

  it("member stays at level 15 (mirrors EUserPermissions.MEMBER)", () => {
    expect(role("member").level).toBe(15);
  });
});

describe("defaultRoleForLevel", () => {
  it("chooses by level, not by the list's declaration order", () => {
    // member(15) is declared BEFORE ti(12); scanning the reversed list returned
    // "ti" for level 15 and turned every member into IT.
    expect(defaultRoleForLevel(15).key).toBe("member");
    expect(defaultRoleForLevel(12).key).toBe("ti");
  });

  it("matches the exact level of each system role", () => {
    for (const def of DEFAULT_ROLES) {
      expect(defaultRoleForLevel(def.level).key).toBe(def.key);
    }
  });

  it("rounds down on intermediate levels", () => {
    expect(defaultRoleForLevel(19).key).toBe("gestor_projeto");
    expect(defaultRoleForLevel(14).key).toBe("ti");
    expect(defaultRoleForLevel(7).key).toBe("atendimento");
    expect(defaultRoleForLevel(100).key).toBe("admin");
  });

  it("levels below the minimum fall back to the most basic role", () => {
    expect(defaultRoleForLevel(0).key).toBe("guest");
    expect(defaultRoleForLevel(-5).key).toBe("guest");
  });
});

describe("DEFAULT_TRANSITIONS", () => {
  // Per-role visibility was removed from the product: anyone in the project sees
  // every ticket, at any stage. The sector cut became a filter
  // (ready-made templates in the UI). What the role controls is where it can MOVE to.
  it("there is no longer an exported visibility matrix", async () => {
    const mod = (await import("@utils/permissions")) as Record<string, unknown>;
    expect(mod.DEFAULT_VISIBILITY).toBeUndefined();
  });

  it("Support only moves within triage", () => {
    expect(DEFAULT_TRANSITIONS.atendimento).toEqual([{fromGroup: "triage", toGroup: "triage"}]);
  });

  it("guest has no transitions", () => {
    expect(DEFAULT_TRANSITIONS.guest).toBeUndefined();
  });
});

describe("roleCan", () => {
  const build = (permissions: string[]): EffectiveRole => ({id: "r", key: "x", level: 10, permissions});

  it("answers according to the effective permission list", () => {
    const r = build([EProjectAction.ISSUE_VIEW]);
    expect(roleCan(r, EProjectAction.ISSUE_VIEW)).toBe(true);
    expect(roleCan(r, EProjectAction.ISSUE_CREATE)).toBe(false);
  });

  it("a role with no permissions denies everything", () => {
    expect(roleCan(build([]), EProjectAction.COMMENT_READ)).toBe(false);
  });
});

describe("seedWorkflowRoles", () => {
  let workspaceId: string;
  let userId: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    userId = user.id;
    const ws = await createWorkspace(user.id);
    workspaceId = ws.id;
    await createProject(ws.id, user.id);
  });

  afterAll(() => cleanDb());

  it("creates the 7 roles with the default rules", async () => {
    const keyToId = await seedWorkflowRoles(prisma, workspaceId);
    expect(Object.keys(keyToId).sort()).toEqual(DEFAULT_ROLES.map((r) => r.key).sort());

    const roles = await prisma.workflowRole.findMany({where: {workspaceId}});
    expect(roles).toHaveLength(7);
    expect(roles.every((r) => r.isSystem)).toBe(true);

    const qualidade = roles.find((r) => r.key === "qualidade")!;
    expect(await prisma.roleStateTransition.count({where: {roleId: qualidade.id}})).toBe(
      DEFAULT_TRANSITIONS.qualidade.length,
    );
  });

  it("links a level 15 membership to the Member role (not the IT one)", async () => {
    const membro = await createUser();
    await prisma.workspaceMember.create({
      data: {workspaceId, memberId: membro.id, role: 15, isActive: true},
    });
    await seedWorkflowRoles(prisma, workspaceId);
    const memberRole = await prisma.workflowRole.findFirstOrThrow({where: {workspaceId, key: "member"}});
    const link = await prisma.workspaceMember.findFirstOrThrow({where: {workspaceId, memberId: membro.id}});
    expect(link.workflowRoleId).toBe(memberRole.id);
  });

  it("links existing memberships to the role matching the level", async () => {
    const admin = await prisma.workflowRole.findFirstOrThrow({where: {workspaceId, key: "admin"}});
    const membership = await prisma.workspaceMember.findFirstOrThrow({where: {workspaceId, memberId: userId}});
    expect(membership.workflowRoleId).toBe(admin.id);

    const projectMembership = await prisma.projectMember.findFirstOrThrow({where: {workspaceId, memberId: userId}});
    expect(projectMembership.workflowRoleId).toBe(admin.id);
  });

  it("is idempotent and duplicates neither roles nor rules", async () => {
    await seedWorkflowRoles(prisma, workspaceId);
    expect(await prisma.workflowRole.count({where: {workspaceId}})).toBe(7);
    const qualidade = await prisma.workflowRole.findFirstOrThrow({where: {workspaceId, key: "qualidade"}});
    expect(await prisma.roleStateTransition.count({where: {roleId: qualidade.id}})).toBe(
      DEFAULT_TRANSITIONS.qualidade.length,
    );
  });

  it("realigns the `level` of a system role that has drifted", async () => {
    const ti = await prisma.workflowRole.findFirstOrThrow({where: {workspaceId, key: "ti"}});
    await prisma.workflowRole.update({where: {id: ti.id}, data: {level: 99}});
    await seedWorkflowRoles(prisma, workspaceId);
    const after = await prisma.workflowRole.findFirstOrThrow({where: {id: ti.id}});
    expect(after.level).toBe(12);
  });

  it("preserves permissions edited by the admin (without RESEED_WORKFLOW)", async () => {
    const guest = await prisma.workflowRole.findFirstOrThrow({where: {workspaceId, key: "guest"}});
    await prisma.workflowRole.update({where: {id: guest.id}, data: {permissions: ["issue.view"]}});
    await seedWorkflowRoles(prisma, workspaceId);
    const after = await prisma.workflowRole.findFirstOrThrow({where: {id: guest.id}});
    expect(after.permissions).toEqual(["issue.view"]);
  });

  it("a role stored before the catalog receives the new actions once, without losing edits", async () => {
    const atend = await prisma.workflowRole.findFirstOrThrow({where: {workspaceId, key: "atendimento"}});
    await prisma.workflowRole.update({
      where: {id: atend.id},
      data: {permissions: ["issue.view"], knownActions: null as any},
    });
    await seedWorkflowRoles(prisma, workspaceId);
    const depois = await prisma.workflowRole.findFirstOrThrow({where: {id: atend.id}});
    expect(depois.permissions).toContain("chat.atender");
    expect(depois.permissions).not.toContain("comment.create");
    expect(depois.knownActions).toEqual(ALL_ACTIONS);

    await prisma.workflowRole.update({where: {id: atend.id}, data: {permissions: ["issue.view"]}});
    await seedWorkflowRoles(prisma, workspaceId);
    const deNovo = await prisma.workflowRole.findFirstOrThrow({where: {id: atend.id}});
    expect(deNovo.permissions).toEqual(["issue.view"]);
  });

  it("RESEED_WORKFLOW=true restores the defaults from the code", async () => {
    process.env.RESEED_WORKFLOW = "true";
    try {
      await seedWorkflowRoles(prisma, workspaceId);
      const guest = await prisma.workflowRole.findFirstOrThrow({where: {workspaceId, key: "guest"}});
      expect(guest.permissions).toEqual(role("guest").permissions);
    } finally {
      delete process.env.RESEED_WORKFLOW;
    }
  });
});

describe("isTransitionAllowed (the board's pure rule)", () => {
  const funcao = (key: string): EffectiveRole => ({id: null, key, level: role(key).level, permissions: role(key).permissions});
  const emTeste = {group: "started", name: STATE.EM_TESTE};
  const aFazer = {group: "unstarted", name: STATE.A_FAZER};
  const concluido = {group: "completed", name: STATE.CONCLUIDO};

  it("whoever moves freely passes without any rule", () => {
    expect(isTransitionAllowed(funcao("gestor_projeto"), [], aFazer, concluido)).toBe(true);
    expect(isTransitionAllowed(funcao("admin"), [], aFazer, concluido)).toBe(true);
  });

  it("staying in the same stage is not a transition", () => {
    expect(isTransitionAllowed(funcao("guest"), [], aFazer, aFazer)).toBe(true);
  });

  it("matches the group and stage name of each rule", () => {
    const regras = DEFAULT_TRANSITIONS.qualidade;
    expect(isTransitionAllowed(funcao("qualidade"), regras, emTeste, concluido)).toBe(true);
    expect(isTransitionAllowed(funcao("qualidade"), regras, aFazer, concluido)).toBe(false);
    expect(isTransitionAllowed(funcao("ti"), DEFAULT_TRANSITIONS.ti, emTeste, concluido)).toBe(false);
  });
});

const buildFuncao = (permissions: string[]): EffectiveRole => ({id: "r", key: "x", level: 10, permissions});

describe("canOwnOrAll", () => {
  const {ISSUE_EDIT_OWN: OWN, ISSUE_EDIT_ALL: ALL} = EProjectAction;

  it("the action over all applies to any record", () => {
    expect(canOwnOrAll(buildFuncao([ALL]), false, OWN, ALL)).toBe(true);
  });

  it("the action over one's own applies only to the author", () => {
    expect(canOwnOrAll(buildFuncao([OWN]), true, OWN, ALL)).toBe(true);
    expect(canOwnOrAll(buildFuncao([OWN]), false, OWN, ALL)).toBe(false);
  });

  it("with neither, it denies", () => {
    expect(canOwnOrAll(buildFuncao([]), true, OWN, ALL)).toBe(false);
  });
});
