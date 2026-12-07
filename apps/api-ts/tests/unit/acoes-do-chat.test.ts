/**
 * The chat module registers its own actions in the permission matrix
 * (`@utils/acoes-do-chat`): one action per button that matters, so the admin can
 * say on the Roles screen which groups transfer, close, see the queue, etc. The
 * catalog incorporates the list; `chat.gerenciar` and `chat.administrar` were the
 * coarse actions from before and are gone (the migration converts what was stored).
 */
import { describe, expect, it } from "bun:test";
import { ACOES_DO_CHAT, GRUPO_DO_CHAT } from "@utils/acoes-do-chat";
import { ACTION_CATALOG, ALL_ACTIONS, DEFAULT_ROLES, type EProjectAction, isKnownAction } from "@utils/permissions";

const donosDe = (acao: string): string[] =>
  DEFAULT_ROLES.filter((r) => r.permissions.includes(acao as EProjectAction))
    .map((r) => r.key)
    .sort();

const CHAVES: string[] = Object.values(ACOES_DO_CHAT).map((a) => a.key);

describe("chat actions", () => {
  it("the module registers the fine-grained service actions", () => {
    expect([...CHAVES].sort()).toEqual(
      [
        "chat.atender",
        "chat.transferir",
        "chat.pausar",
        "chat.encerrar",
        "chat.abrir_chamado",
        "chat.ver_todas",
        "chat.ver_fila",
        "chat.relatorios",
        "chat.disparo",
        "chat.configurar",
        "chat.frases_do_espaco",
        "chat.ver_avaliacao",
      ].sort()
    );
  });

  it("the catalog incorporates the module list, one row per action", () => {
    for (const [nome, def] of Object.entries(ACOES_DO_CHAT))
      expect((ACTION_CATALOG as Record<string, unknown>)[nome]).toBe(def);
    for (const chave of CHAVES) expect(ALL_ACTIONS.filter((a) => a === chave)).toHaveLength(1);
  });

  it("all in the chat group, on the workspace scope, with a short description and no em dash", () => {
    for (const acao of Object.values(ACOES_DO_CHAT)) {
      expect(acao.group).toBe(GRUPO_DO_CHAT);
      expect(acao.scope).toBe("workspace");
      expect(acao.description.length).toBeGreaterThan(0);
      expect(`${acao.label} ${acao.description}`).not.toContain("—");
    }
  });

  it("the coarse actions from before are gone from the catalog", () => {
    expect(isKnownAction("chat.gerenciar")).toBe(false);
    expect(isKnownAction("chat.administrar")).toBe(false);
  });
});

describe("defaults per role (reproduce the previous cut)", () => {
  const OPERAM = ["admin", "atendimento", "gestor_projeto", "member", "qualidade", "ti"];

  it("whoever serves also pauses, closes, and opens an issue", () => {
    for (const acao of ["chat.atender", "chat.pausar", "chat.encerrar", "chat.abrir_chamado"])
      expect(donosDe(acao)).toEqual(OPERAM);
  });

  it("transfer, see others' conversations, and reports: Member and up (was chat.gerenciar)", () => {
    for (const acao of ["chat.transferir", "chat.ver_todas", "chat.relatorios"])
      expect(donosDe(acao)).toEqual(["admin", "gestor_projeto", "member"]);
  });

  it("queue and bot, configuration, and workspace phrases: admin only (was chat.administrar)", () => {
    for (const acao of ["chat.ver_fila", "chat.configurar", "chat.frases_do_espaco"])
      expect(donosDe(acao)).toEqual(["admin"]);
  });

  it("see the customer rating: admin only (the rated agent does not see the score)", () => {
    expect(donosDe("chat.ver_avaliacao")).toEqual(["admin"]);
  });

  it("mass send: Manager and admin", () => {
    expect(donosDe("chat.disparo")).toEqual(["admin", "gestor_projeto"]);
  });
});
