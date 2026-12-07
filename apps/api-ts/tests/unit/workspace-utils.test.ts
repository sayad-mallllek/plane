/**
 * Workspace/project guards — every scoped route goes through here, so the
 * thrown statuses (404 vs 403) are the error contract of practically the whole API.
 */
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import prisma from "@db";
import {cleanDb} from "@tests/helpers/setup";
import {addMember, createProject, createUser, createWorkspace} from "@tests/helpers/factory";
import {
  getProjectOrFail,
  getWorkspaceOrFail,
  isWorkspaceMember,
  requireWorkspaceMember,
} from "@utils/workspace";

const catchThrown = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as {status: number; message: string};
  }
};

describe("workspace guards", () => {
  let ws: {id: string; slug: string};
  let adminId: string;
  let memberId: string;
  let guestId: string;
  let outsiderId: string;
  let projectId: string;
  let otherProjectId: string;

  beforeAll(async () => {
    await cleanDb();
    const admin = await createUser();
    adminId = admin.id;
    const w = await createWorkspace(admin.id);
    ws = {id: w.id, slug: w.slug};
    const project = await createProject(w.id, admin.id);
    projectId = project.id;

    const member = await createUser();
    memberId = member.id;
    await addMember(w.id, member.id, 15, projectId, 15);
    // Project created by another user: the workspace admin does NOT have a row in
    // project_members on it, which is the synthetic-access scenario.
    otherProjectId = (await createProject(w.id, member.id)).id;

    const guest = await createUser();
    guestId = guest.id;
    await addMember(w.id, guest.id, 5);

    outsiderId = (await createUser()).id;
  });

  afterAll(() => cleanDb());

  describe("getWorkspaceOrFail", () => {
    it("resolves by slug", async () => {
      expect((await getWorkspaceOrFail(ws.slug)).id).toBe(ws.id);
    });

    it("throws 404 for a nonexistent slug", async () => {
      expect(await catchThrown(() => getWorkspaceOrFail("nao-existe"))).toMatchObject({status: 404});
    });
  });

  describe("isWorkspaceMember", () => {
    it("true for an active member, false for an outsider", async () => {
      expect(await isWorkspaceMember(ws.id, memberId)).toBe(true);
      expect(await isWorkspaceMember(ws.id, outsiderId)).toBe(false);
    });

    it("false when the membership is inactive", async () => {
      const inactive = await createUser();
      await prisma.workspaceMember.create({
        data: {workspaceId: ws.id, memberId: inactive.id, role: 15, isActive: false},
      });
      expect(await isWorkspaceMember(ws.id, inactive.id)).toBe(false);
    });
  });

  describe("requireWorkspaceMember", () => {
    it("returns the member's membership", async () => {
      expect((await requireWorkspaceMember(ws.id, memberId)).role).toBe(15);
    });

    it("throws 403 for someone who is not a member", async () => {
      expect(await catchThrown(() => requireWorkspaceMember(ws.id, outsiderId))).toMatchObject({status: 403});
    });
  });

  describe("getProjectOrFail", () => {
    it("returns the project and the project member's membership", async () => {
      const {project, member} = await getProjectOrFail(ws.id, projectId, memberId);
      expect(project.id).toBe(projectId);
      expect(member.role).toBe(15);
    });

    it("throws 404 when the project does not exist in the workspace", async () => {
      const other = await createWorkspace((await createUser()).id);
      expect(await catchThrown(() => getProjectOrFail(other.id, projectId, adminId))).toMatchObject({status: 404});
    });

    it("throws 403 for a workspace member without access to the project", async () => {
      expect(await catchThrown(() => getProjectOrFail(ws.id, projectId, guestId))).toMatchObject({status: 403});
    });

    it("workspace admin accesses a project they are not a member of, with role 20", async () => {
      const {member} = await getProjectOrFail(ws.id, otherProjectId, adminId);
      expect(member.role).toBe(20);
      expect(member.id).toBe(`ws-admin-${adminId}`);
    });

    it("project manager accesses a system they are not a member of, with the workspace level and role", async () => {
      const gestor = await createUser();
      const funcao = await prisma.workflowRole.create({
        data: {workspaceId: ws.id, name: "Gestor de Projeto", key: "gestor_projeto", level: 18, permissions: []},
      });
      await prisma.workspaceMember.create({
        data: {workspaceId: ws.id, memberId: gestor.id, role: 18, workflowRoleId: funcao.id, isActive: true},
      });
      const {member} = await getProjectOrFail(ws.id, otherProjectId, gestor.id);
      expect(member.role).toBe(18);
      expect(member.workflowRoleId).toBe(funcao.id);
      expect(member.id).toBe(`ws-gestor-${gestor.id}`);
    });

    it("raises the admin's project membership to 20 even if stored at a lower level", async () => {
      const downgraded = await createUser();
      await addMember(ws.id, downgraded.id, 20, projectId, 15);
      const {member} = await getProjectOrFail(ws.id, projectId, downgraded.id);
      expect(member.role).toBe(20);
    });

    it("allowInstanceAdmin allows an instance admin without membership", async () => {
      const instanceAdmin = await prisma.user.create({
        data: {
          email: `ia-${Date.now()}@plane.test`,
          username: `ia_${Date.now()}`,
          displayName: "InstanceAdmin",
          isActive: true,
          isInstanceAdmin: true,
        },
      });
      const {member} = await getProjectOrFail(ws.id, projectId, instanceAdmin.id, {allowInstanceAdmin: true});
      expect(member.role).toBe(20);
      expect(member.id).toBe(`instance-admin-${instanceAdmin.id}`);

      // without the flag, the same user is still blocked
      expect(await catchThrown(() => getProjectOrFail(ws.id, projectId, instanceAdmin.id))).toMatchObject({
        status: 403,
      });
    });

    it("allowInstanceAdmin does not allow a regular user", async () => {
      const thrown = await catchThrown(() =>
        getProjectOrFail(ws.id, projectId, outsiderId, {allowInstanceAdmin: true}),
      );
      expect(thrown).toMatchObject({status: 403});
    });
  });
});
