/**
 * Who can publish extensions (plugins/widgets): instance admin, superuser
 * or whoever has the `extension.upload` action (IT by default) or `plugin.manage` in
 * some active workspace. It used to be the NUMBER of the IT role (12); now it follows the action
 * matrix, with per-person exceptions (W44).
 */
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import prisma from "@db";
import {cleanDb} from "@tests/helpers/setup";
import {addMember, createUser, createWorkspace} from "@tests/helpers/factory";
import {isUploader, requireUploader} from "@utils/registry-access";

describe("registry-access", () => {
  let workspaceId: string;
  let tiId: string;
  let memberId: string;

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser();
    const ws = await createWorkspace(owner.id);
    workspaceId = ws.id;

    const ti = await createUser();
    tiId = ti.id;
    await addMember(workspaceId, ti.id, 12);

    const member = await createUser();
    memberId = member.id;
    await addMember(workspaceId, member.id, 15);
  });

  afterAll(() => cleanDb());

  const asUser = (id: string, flags: Partial<{isInstanceAdmin: boolean; isSuperuser: boolean}> = {}) => ({
    id,
    isInstanceAdmin: flags.isInstanceAdmin ?? false,
    isSuperuser: flags.isSuperuser ?? false,
  });

  describe("isUploader", () => {
    it("allows instance admin and superuser without querying the database", async () => {
      expect(await isUploader(asUser("qualquer", {isInstanceAdmin: true}))).toBe(true);
      expect(await isUploader(asUser("qualquer", {isSuperuser: true}))).toBe(true);
    });

    it("allows whoever has the IT role in some workspace", async () => {
      expect(await isUploader(asUser(tiId))).toBe(true);
    });

    it("denies a regular member and a user with no workspace", async () => {
      expect(await isUploader(asUser(memberId))).toBe(false);
      expect(await isUploader(asUser((await createUser()).id))).toBe(false);
    });

    it("allows whoever received extension.upload per person, without being IT", async () => {
      const concedido = await createUser();
      await prisma.workspaceMember.create({
        data: {workspaceId, memberId: concedido.id, role: 8, isActive: true, grantedActions: ["extension.upload"]},
      });
      expect(await isUploader(asUser(concedido.id))).toBe(true);
    });

    it("denies IT to whoever had extension.upload revoked per person", async () => {
      const negado = await createUser();
      await prisma.workspaceMember.create({
        data: {workspaceId, memberId: negado.id, role: 12, isActive: true, revokedActions: ["extension.upload"]},
      });
      expect(await isUploader(asUser(negado.id))).toBe(false);
    });

    it("denies when the IT membership is inactive", async () => {
      const inativo = await createUser();
      await prisma.workspaceMember.create({
        data: {workspaceId, memberId: inativo.id, role: 12, isActive: false},
      });
      expect(await isUploader(asUser(inativo.id))).toBe(false);
    });

    it("denies (without throwing) when the id is not a valid UUID", async () => {
      expect(await isUploader(asUser("não-é-uuid"))).toBe(false);
    });
  });

  describe("requireUploader", () => {
    it("does not throw for whoever can publish", async () => {
      const set: {status?: number | string} = {};
      await requireUploader(asUser(tiId), set);
      expect(set.status).toBeUndefined();
    });

    it("throws 403 and sets the status on the response", async () => {
      const set: {status?: number | string} = {};
      let thrown: any = null;
      try {
        await requireUploader(asUser(memberId), set);
      } catch (e) {
        thrown = e;
      }
      expect(set.status).toBe(403);
      expect(thrown?.status).toBe(403);
    });
  });
});
