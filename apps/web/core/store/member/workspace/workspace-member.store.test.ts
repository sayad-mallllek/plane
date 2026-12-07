/**
 * Settings > Members: changing the role and removing someone need to address the
 * PERSON (user id), which is the `:pk` of `/workspaces/:slug/members/:pk/` in
 * api-ts. The store sent the membership id; the API found nobody, answered 200
 * and, on reload, the old role came back.
 * Run with `bun test core/store/member`.
 */
import { describe, expect, it } from "bun:test";
import { WorkspaceMemberStore } from "@/store/member/workspace/workspace-member.store";

const SLUG = "quality";
const USUARIO = "usuario-fabiane";
const ASSOCIACAO = "associacao-fabiane";

const buildStore = () => {
  const chamadas: { metodo: string; slug: string; id: string; data?: unknown }[] = [];
  const store = new WorkspaceMemberStore(
    { memberMap: { [USUARIO]: { id: USUARIO, display_name: "fabiane" } } } as any,
    { router: { workspaceSlug: SLUG }, user: { data: { id: "dono" } } } as any
  );
  store.workspaceService = {
    updateWorkspaceMember: async (slug: string, id: string, data: unknown) => {
      chamadas.push({ metodo: "update", slug, id, data });
    },
    deleteWorkspaceMember: async (slug: string, id: string) => {
      chamadas.push({ metodo: "delete", slug, id });
    },
  } as any;
  store.workspaceMemberMap = { [SLUG]: { [USUARIO]: { id: ASSOCIACAO, member: USUARIO, role: 8, is_active: true } } };
  return { store, chamadas };
};

describe("WorkspaceMemberStore", () => {
  it("changes the role by the user id, not the membership id", async () => {
    const { store, chamadas } = buildStore();
    await store.updateMember(SLUG, USUARIO, { role: 18 as any });
    expect(chamadas).toEqual([{ metodo: "update", slug: SLUG, id: USUARIO, data: { role: 18 } }]);
    expect(store.workspaceMemberMap[SLUG][USUARIO].role).toBe(18 as any);
  });

  it("restores the old role on screen when the API refuses", async () => {
    const { store } = buildStore();
    store.workspaceService = {
      updateWorkspaceMember: async () => {
        throw { detail: "Pessoa não encontrada neste espaço de trabalho." };
      },
    } as any;
    await expect(store.updateMember(SLUG, USUARIO, { role: 18 as any })).rejects.toBeDefined();
    expect(store.workspaceMemberMap[SLUG][USUARIO].role).toBe(8 as any);
  });

  it("removes by the user id", async () => {
    const { store, chamadas } = buildStore();
    await store.removeMemberFromWorkspace(SLUG, USUARIO);
    expect(chamadas).toEqual([{ metodo: "delete", slug: SLUG, id: USUARIO }]);
    expect(store.workspaceMemberMap[SLUG][USUARIO].is_active).toBe(false);
  });
});
