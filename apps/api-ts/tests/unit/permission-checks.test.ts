/**
 * Runtime enforcement of configurable roles: resolveRole, action guards,
 * board visibility, and the state transition matrix.
 */
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import prisma from "@db";
import {cleanDb} from "@tests/helpers/setup";
import {addMember, createProject, createUser, createWorkspace} from "@tests/helpers/factory";
import {
  EProjectAction,
  canTransition,
  hasWorkspaceAction,
  listMemberActions,
  requireOwnOrAll,
  requireProjectAction,
  requireWorkspaceAction,
  requireWorkspaceAnyAction,
  resolveRole,
} from "@utils/permission-checks";
import {getProjectOrFail} from "@utils/workspace";
import {DEFAULT_STATES} from "@utils/project-defaults";
import {seedWorkflowRoles} from "@utils/permissions";

const catchThrown = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as {status: number; message: string};
  }
};

describe("permission-checks", () => {
  let workspaceId: string;
  let projectId: string;
  let adminId: string;
  let tiId: string;
  let qualidadeId: string;
  let guestId: string;
  let roleIds: Record<string, string>;

  beforeAll(async () => {
    await cleanDb();
    const admin = await createUser();
    adminId = admin.id;
    const ws = await createWorkspace(admin.id);
    workspaceId = ws.id;
    const project = await createProject(ws.id, admin.id);
    projectId = project.id;

    // Replaces the factory's English states with the workflow's pt-BR set.
    await prisma.state.deleteMany({where: {projectId}});
    for (const st of DEFAULT_STATES) {
      await prisma.state.create({
        data: {
          projectId,
          workspaceId,
          name: st.name,
          group: st.group,
          sequence: st.sequence,
          color: st.color,
          isTriage: st.group === "triage",
          slug: st.name.toLowerCase(),
        },
      });
    }

    const ti = await createUser();
    tiId = ti.id;
    await addMember(workspaceId, ti.id, 12, projectId, 12);
    const qualidade = await createUser();
    qualidadeId = qualidade.id;
    await addMember(workspaceId, qualidade.id, 8, projectId, 8);
    const guest = await createUser();
    guestId = guest.id;
    await addMember(workspaceId, guest.id, 5, projectId, 5);

    roleIds = await seedWorkflowRoles(prisma, workspaceId);
  });

  afterAll(() => cleanDb());

  describe("resolveRole", () => {
    it("prefers the explicit workflowRoleId", async () => {
      const r = await resolveRole(workspaceId, 5, roleIds.gestor_projeto);
      expect(r.key).toBe("gestor_projeto");
      expect(r.level).toBe(18);
    });

    it("falls back to the level lookup when the id does not exist", async () => {
      const r = await resolveRole(workspaceId, 12, "00000000-0000-0000-0000-000000000000");
      expect(r.key).toBe("ti");
      expect(r.id).toBe(roleIds.ti);
    });

    it("resolves by level when there is no workflowRoleId", async () => {
      expect((await resolveRole(workspaceId, 8, null)).key).toBe("qualidade");
      expect((await resolveRole(workspaceId, 20, undefined)).key).toBe("admin");
    });

    it("uses the in-memory defaults in a workspace without seeded roles", async () => {
      const other = await createWorkspace((await createUser()).id);
      const r = await resolveRole(other.id, 15);
      expect(r.id).toBeNull();
      // DEFAULT_ROLES declares member(15) before ti(12); the lookup must be by
      // level, not by list order, or a member becomes IT.
      expect(r.key).toBe("member");
      expect((await resolveRole(other.id, 12)).key).toBe("ti");
      expect((await resolveRole(other.id, 19)).key).toBe("gestor_projeto");
    });

    it("a level below any role falls back to the most basic one", async () => {
      const other = await createWorkspace((await createUser()).id);
      expect((await resolveRole(other.id, 0)).key).toBe("guest");
    });
  });

  describe("requireProjectAction", () => {
    it("allows when the role has the action", async () => {
      const {role} = await requireProjectAction(workspaceId, projectId, tiId, EProjectAction.ISSUE_CREATE);
      expect(role.key).toBe("ti");
    });

    it("403 when the role does not have the action", async () => {
      const thrown = await catchThrown(() =>
        requireProjectAction(workspaceId, projectId, guestId, EProjectAction.ISSUE_CREATE),
      );
      expect(thrown).toMatchObject({status: 403});
    });

    it("403 for someone who is not a project member", async () => {
      const outsider = await createUser();
      const thrown = await catchThrown(() =>
        requireProjectAction(workspaceId, projectId, outsider.id, EProjectAction.ISSUE_VIEW),
      );
      expect(thrown).toMatchObject({status: 403});
    });
  });

  describe("requireOwnOrAll", () => {
    it("passes through when the role has the broad permission", async () => {
      const {role} = await requireOwnOrAll(
        workspaceId,
        projectId,
        adminId,
        "outro-usuario",
        EProjectAction.COMMENT_DELETE_OWN,
        EProjectAction.COMMENT_DELETE_ALL,
      );
      expect(role.key).toBe("admin");
    });

    it("passes when the role only has the own permission AND is the author", async () => {
      const {role} = await requireOwnOrAll(
        workspaceId,
        projectId,
        tiId,
        tiId,
        EProjectAction.COMMENT_DELETE_OWN,
        EProjectAction.COMMENT_DELETE_ALL,
      );
      expect(role.key).toBe("ti");
    });

    it("403 when it only has the own permission and the record belongs to someone else", async () => {
      const thrown = await catchThrown(() =>
        requireOwnOrAll(
          workspaceId,
          projectId,
          tiId,
          adminId,
          EProjectAction.COMMENT_DELETE_OWN,
          EProjectAction.COMMENT_DELETE_ALL,
        ),
      );
      expect(thrown).toMatchObject({status: 403});
    });

    it("403 when the record owner is unknown", async () => {
      const thrown = await catchThrown(() =>
        requireOwnOrAll(
          workspaceId,
          projectId,
          tiId,
          null,
          EProjectAction.COMMENT_DELETE_OWN,
          EProjectAction.COMMENT_DELETE_ALL,
        ),
      );
      expect(thrown).toMatchObject({status: 403});
    });
  });

  
  describe("per-person exceptions", () => {
    const setOverrides = (memberId: string, granted: string[], revoked: string[]) =>
      prisma.workspaceMember.updateMany({
        where: {workspaceId, memberId},
        data: {grantedActions: granted, revokedActions: revoked},
      });

    it("a per-person grant allows a system action the role does not have", async () => {
      await setOverrides(guestId, ["issue.priority"], []);
      const {role} = await requireProjectAction(workspaceId, projectId, guestId, EProjectAction.ISSUE_PRIORITY);
      expect(role.permissions).toContain("issue.priority");
      await setOverrides(guestId, [], []);
    });

    it("a per-person denial blocks what the role would allow", async () => {
      await setOverrides(tiId, [], ["cycle.manage"]);
      const thrown = await catchThrown(() =>
        requireProjectAction(workspaceId, projectId, tiId, EProjectAction.CYCLE_MANAGE),
      );
      expect(thrown).toMatchObject({status: 403});
      await setOverrides(tiId, [], []);
    });

    it("also applies to workspace actions", async () => {
      await setOverrides(qualidadeId, ["report.view"], ["chat.atender"]);
      expect(await hasWorkspaceAction(workspaceId, qualidadeId, EProjectAction.REPORT_VIEW)).toBe(true);
      expect(await hasWorkspaceAction(workspaceId, qualidadeId, EProjectAction.CHAT_ATENDER)).toBe(false);
      await setOverrides(qualidadeId, [], []);
    });

    it("listMemberActions returns role, effective permissions, and exceptions", async () => {
      await setOverrides(guestId, ["issue.priority"], ["comment.read"]);
      const r = await listMemberActions(workspaceId, guestId);
      expect(r.role.key).toBe("guest");
      expect(r.permissions).toContain("issue.priority");
      expect(r.permissions).not.toContain("comment.read");
      expect(r.granted).toEqual(["issue.priority"]);
      expect(r.revoked).toEqual(["comment.read"]);
      await setOverrides(guestId, [], []);
    });
  });

  describe("requireWorkspaceAction", () => {
    it("403 for someone who does not have the action in the workspace", async () => {
      const thrown = await catchThrown(() => requireWorkspaceAction(workspaceId, tiId, EProjectAction.WORKSPACE_SETTINGS));
      expect(thrown).toMatchObject({status: 403});
    });

    it("workspace admin passes", async () => {
      const role = await requireWorkspaceAction(workspaceId, adminId, EProjectAction.WORKSPACE_SETTINGS);
      expect(role.key).toBe("admin");
    });

    it("hasWorkspaceAction returns false for someone outside the workspace", async () => {
      const outsider = await createUser();
      expect(await hasWorkspaceAction(workspaceId, outsider.id, EProjectAction.ISSUE_VIEW)).toBe(false);
    });

    it("requireWorkspaceAnyAction passes with any of the actions and blocks with none", async () => {
      const acoes = [EProjectAction.POSATENDIMENTO_RECORD, EProjectAction.POSATENDIMENTO_VERIFY];
      expect((await requireWorkspaceAnyAction(workspaceId, qualidadeId, acoes)).key).toBe("qualidade");
      expect(await catchThrown(() => requireWorkspaceAnyAction(workspaceId, tiId, acoes))).toMatchObject({status: 403});
      const outsider = await createUser();
      expect(await catchThrown(() => requireWorkspaceAnyAction(workspaceId, outsider.id, acoes))).toMatchObject({
        status: 403,
      });
    });
  });

  describe("workspace admin inside the project", () => {
    it("does not inherit the low role recorded in the project membership", async () => {
      await prisma.projectMember.updateMany({
        where: {projectId, memberId: adminId},
        data: {role: 5, workflowRoleId: roleIds.guest},
      });
      const {member} = await getProjectOrFail(workspaceId, projectId, adminId);
      const role = await resolveRole(workspaceId, member.role, (member as any).workflowRoleId);
      expect(role.key).toBe("admin");
      await prisma.projectMember.updateMany({
        where: {projectId, memberId: adminId},
        data: {role: 20, workflowRoleId: roleIds.admin},
      });
    });
  });

  describe("canTransition", () => {
    const s = (group: string, name: string) => ({group, name});

    it("unrestricted role moves anywhere", async () => {
      const admin = await resolveRole(workspaceId, 20);
      expect(await canTransition(admin, s("triage", "Triagem"), s("completed", "Concluído"))).toBe(true);
    });

    it("moving to the same state is always allowed", async () => {
      const guest = await resolveRole(workspaceId, 5);
      expect(await canTransition(guest, s("backlog", "Pendências"), s("backlog", "Pendências"))).toBe(true);
    });

    it("a role not yet stored in the database falls back to the default matrix, not allow-everything", async () => {
      // Previously this returned `true` for any move: a workspace without
      // the roles stored ended up with NO stage restrictions at all.
      const other = await createWorkspace((await createUser()).id);
      const naoSemeado = await resolveRole(other.id, 15);
      expect(await canTransition(naoSemeado, s("triage", "Triagem"), s("completed", "Concluído"))).toBe(false);
      expect(await canTransition(naoSemeado, s("triage", "Triagem"), s("unstarted", "A Fazer"))).toBe(true);
    });

    it("IT takes A Fazer → Em Desenvolvimento, but not A Fazer → Concluído", async () => {
      const ti = await resolveRole(workspaceId, 12);
      expect(await canTransition(ti, s("unstarted", "A Fazer"), s("started", "Em Desenvolvimento"))).toBe(true);
      expect(await canTransition(ti, s("unstarted", "A Fazer"), s("completed", "Concluído"))).toBe(false);
    });

    it("Qualidade approves intake to A Fazer", async () => {
      const qualidade = await resolveRole(workspaceId, 8);
      expect(await canTransition(qualidade, s("triage", "Triagem"), s("unstarted", "A Fazer"))).toBe(true);
      expect(await canTransition(qualidade, s("triage", "Triagem"), s("started", "Em Desenvolvimento"))).toBe(false);
    });

    it("Viewer moves nothing", async () => {
      const guest = await resolveRole(workspaceId, 5);
      expect(await canTransition(guest, s("backlog", "Pendências"), s("unstarted", "A Fazer"))).toBe(false);
    });

    it("rule with toStateName null accepts any state in the target group", async () => {
      const ti = await resolveRole(workspaceId, 12);
      expect(await canTransition(ti, s("started", "Em Desenvolvimento"), s("cancelled", "Cancelado"))).toBe(true);
    });

    it("IT delivers in Em Teste and does not close: closing belongs to Qualidade", async () => {
      const ti = await resolveRole(workspaceId, 12);
      expect(await canTransition(ti, s("started", "Em Desenvolvimento"), s("started", "Em Teste"))).toBe(true);
      expect(await canTransition(ti, s("started", "Em Teste"), s("completed", "Concluído"))).toBe(false);
      expect(await canTransition(ti, s("started", "Em Desenvolvimento"), s("triage", "Triagem"))).toBe(false);
      expect(await canTransition(ti, s("started", "Em Desenvolvimento"), s("started", "Em Análise"))).toBe(false);
    });

    it("uses the seeded role ids (fixture sanity check)", () => {
      expect(Object.keys(roleIds)).toHaveLength(7);
      expect(qualidadeId).toBeDefined();
    });
  });
});
