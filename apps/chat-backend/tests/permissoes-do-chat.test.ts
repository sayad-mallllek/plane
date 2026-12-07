/**
 * Who serves, transfers, closes, sees the queue etc. in the chat, through the SAME Plane action matrix.
 *
 * The chat used to decide by role number (`role >= 6`, `>= 15`, `>= 20`) and ignored
 * the role configured in the Roles screen and the per-person exceptions. Now it reads the
 * recorded role (`workflow_roles.permissions`) and applies `granted_actions` /
 * `revoked_actions` from the membership. Without a recorded role, it denies.
 *
 * The pure rules run without a database; the last block checks that the keys and the
 * exception rule match the api-ts catalog (single source).
 */
import { describe, expect, it } from "bun:test";
import { CHAT_ACTION, applyChatOverrides, resolveChatActions } from "@/permissoes";
import { ACOES_DO_CHAT } from "@api-ts/utils/acoes-do-chat";
import { ALL_ACTIONS, applyMemberOverrides } from "@api-ts/utils/permissions";

describe("resolveChatActions", () => {
  it("uses the permissions of the recorded role", () => {
    expect(resolveChatActions({ permissions: ["chat.atender", "issue.view"], granted: [], revoked: [] })).toEqual([
      "chat.atender",
    ]);
  });

  it("without a recorded role, denies everything", () => {
    expect(resolveChatActions({ permissions: null, granted: ["chat.atender"], revoked: [] })).toEqual([]);
  });

  it("per-person grant adds, denial wins", () => {
    expect(
      resolveChatActions({ permissions: ["chat.atender"], granted: ["chat.transferir"], revoked: ["chat.atender"] })
    ).toEqual(["chat.transferir"]);
  });

  it("accepts the raw JSON from the database (text)", () => {
    expect(resolveChatActions({ permissions: '["chat.configurar"]', granted: "[]", revoked: null })).toEqual([
      "chat.configurar",
    ]);
  });
});

describe("single source with api-ts", () => {
  it("the chat actions exist in the Plane catalog", () => {
    for (const acao of Object.values(CHAT_ACTION)) expect(ALL_ACTIONS).toContain(acao);
  });

  it("the chat list is the same one the chat module registers in api-ts", () => {
    const doApiTs = Object.values(ACOES_DO_CHAT).map((a) => a.key);
    expect([...Object.values(CHAT_ACTION)].sort()).toEqual([...doApiTs].sort());
  });

  it("the old broad actions no longer exist", () => {
    const chaves: string[] = Object.values(CHAT_ACTION);
    expect(chaves).not.toContain("chat.gerenciar");
    expect(chaves).not.toContain("chat.administrar");
    expect(
      resolveChatActions({ permissions: ["chat.gerenciar", "chat.administrar"], granted: [], revoked: [] })
    ).toEqual([]);
  });

  it("mass send is a chat action, with the same catalog key", () => {
    expect(CHAT_ACTION.DISPARO).toBe("chat.disparo");
    expect(resolveChatActions({ permissions: ["chat.disparo"], granted: [], revoked: [] })).toEqual(["chat.disparo"]);
  });

  it("seeing the client rating is a chat action, separate from configuring", () => {
    expect(CHAT_ACTION.VER_AVALIACAO).toBe("chat.ver_avaliacao");
    expect(resolveChatActions({ permissions: ["chat.configurar"], granted: [], revoked: [] })).not.toContain(
      "chat.ver_avaliacao"
    );
  });

  it("the per-person exception rule is the same", () => {
    const casos = [
      { base: ["chat.atender"], granted: ["chat.transferir"], revoked: [] },
      { base: ["chat.atender", "chat.ver_todas"], granted: [], revoked: ["chat.ver_todas"] },
      { base: [], granted: ["chat.configurar"], revoked: ["chat.configurar"] },
    ];
    for (const c of casos) {
      const doChat = applyChatOverrides(c.base, { granted: c.granted, revoked: c.revoked });
      const doPlane = applyMemberOverrides(c.base, { granted: c.granted, revoked: c.revoked });
      expect(doChat).toEqual(doPlane);
    }
  });
});
