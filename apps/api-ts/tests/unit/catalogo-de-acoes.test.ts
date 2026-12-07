/**
 * Action catalog (single source of the permission matrix) and the pure rules that
 * depend on it: each role's default permissions, per-person granting and denial,
 * and the entry of new actions into already stored system roles. No database.
 */
import { describe, expect, it } from "bun:test";
import {
  ACTION_CATALOG,
  ALL_ACTIONS,
  BASELINE_KNOWN_ACTIONS,
  DEFAULT_ROLES,
  EProjectAction,
  applyMemberOverrides,
  isKnownAction,
  mergeNewActions,
} from "@utils/permissions";

const permissoesDe = (key: string): string[] => [...DEFAULT_ROLES.find((r) => r.key === key)!.permissions].sort();
const donosDe = (acao: string) =>
  DEFAULT_ROLES.filter((r) => r.permissions.includes(acao as EProjectAction))
    .map((r) => r.key)
    .sort();

// Snapshot of what each role had BEFORE the catalog became the single source,
// restricted to the 28 old actions. The only intentional differences are `state.manage` and
// `project.settings` for Member (and `project.settings` for Manager): the backend already
// released stages and system settings for roles >= 15, just by
// number, without going through the matrix.
const ANTES: Record<string, string[]> = {
  guest: ["issue.view", "comment.read", "attachment.view"],
  atendimento: [
    "issue.view",
    "comment.read",
    "attachment.view",
    "comment.create",
    "comment.edit.own",
    "comment.delete.own",
    "attachment.upload",
    "attachment.delete.own",
    "intake.create",
  ],
  qualidade: [
    "issue.view",
    "comment.read",
    "attachment.view",
    "comment.create",
    "comment.edit.own",
    "comment.delete.own",
    "attachment.upload",
    "attachment.delete.own",
    "intake.create",
    "issue.create",
    "issue.edit.own",
    "issue.assign.self",
    "issue.edit.all",
    "intake.review",
    "view.create",
  ],
  member: [
    "issue.view",
    "comment.read",
    "attachment.view",
    "comment.create",
    "comment.edit.own",
    "comment.delete.own",
    "attachment.upload",
    "attachment.delete.own",
    "intake.create",
    "issue.create",
    "issue.edit.own",
    "issue.assign.self",
    "issue.edit.all",
    "issue.delete.own",
    "issue.assign.others",
    "intake.review",
    "cycle.manage",
    "module.manage",
    "label.manage",
    "view.create",
    "page.create",
    "state.manage",
    "project.settings",
  ],
  ti: [
    "issue.view",
    "comment.read",
    "attachment.view",
    "comment.create",
    "comment.edit.own",
    "comment.delete.own",
    "attachment.upload",
    "attachment.delete.own",
    "intake.create",
    "issue.create",
    "issue.edit.own",
    "issue.assign.self",
    "issue.edit.all",
    "issue.assign.others",
    "cycle.manage",
    "module.manage",
    "view.create",
  ],
  gestor_projeto: [
    "issue.view",
    "comment.read",
    "attachment.view",
    "comment.create",
    "comment.edit.own",
    "comment.delete.own",
    "attachment.upload",
    "attachment.delete.own",
    "intake.create",
    "issue.create",
    "issue.edit.own",
    "issue.assign.self",
    "issue.edit.all",
    "issue.delete.own",
    "issue.delete.all",
    "issue.assign.others",
    "state.unrestricted",
    "comment.delete.all",
    "attachment.delete.all",
    "intake.review",
    "cycle.manage",
    "module.manage",
    "label.manage",
    "view.create",
    "page.create",
    "member.manage",
    "state.manage",
    "project.settings",
  ],
};

const ACOES_ANTIGAS = [...BASELINE_KNOWN_ACTIONS, "state.manage", "project.settings"];

describe("ACTION_CATALOG", () => {
  it("every action has a unique key, label, group and scope", () => {
    const entradas = Object.values(ACTION_CATALOG);
    expect(new Set(entradas.map((a) => a.key)).size).toBe(entradas.length);
    for (const acao of entradas) {
      expect(acao.label.length).toBeGreaterThan(0);
      expect(acao.group.length).toBeGreaterThan(0);
      expect(["project", "workspace"]).toContain(acao.scope);
    }
  });

  it("no label carries an em dash", () => {
    for (const acao of Object.values(ACTION_CATALOG)) expect(acao.label).not.toContain("—");
  });

  it("default role cited in an action exists", () => {
    const chaves = DEFAULT_ROLES.map((r) => r.key);
    for (const acao of Object.values(ACTION_CATALOG)) {
      for (const papel of acao.roles) expect(chaves).toContain(papel);
    }
  });

  it("EProjectAction and ALL_ACTIONS come from the catalog", () => {
    expect(ALL_ACTIONS).toEqual(Object.values(ACTION_CATALOG).map((a) => a.key));
    expect(EProjectAction.ISSUE_PRIORITY).toBe("issue.priority");
    expect(EProjectAction.CHAT_ATENDER).toBe("chat.atender");
  });

  it("isKnownAction recognizes only what is in the catalog", () => {
    expect(isKnownAction("issue.view")).toBe(true);
    expect(isKnownAction("qualquer.coisa")).toBe(false);
  });
});

describe("DEFAULT_ROLES from the catalog", () => {
  for (const key of Object.keys(ANTES)) {
    it(`${key} keeps the old actions it already had`, () => {
      const antigas = permissoesDe(key).filter((a) => ACOES_ANTIGAS.includes(a));
      expect(antigas).toEqual([...ANTES[key]].sort());
    });
  }

  it("admin gets every action, including the ones that come later", () => {
    expect(DEFAULT_ROLES.find((r) => r.key === "admin")!.permissions).toEqual(ALL_ACTIONS);
  });

  it("whoever served by role serves the chat (Support and above)", () => {
    expect(donosDe("chat.atender")).toEqual(["admin", "atendimento", "gestor_projeto", "member", "qualidade", "ti"]);
  });

  it("sending bulk messages belongs to Manager and admin; everyone else gets it per person", () => {
    expect(donosDe("chat.disparo")).toEqual(["admin", "gestor_projeto"]);
    expect(ACTION_CATALOG.CHAT_DISPARO).toMatchObject({ label: "Send bulk messages", scope: "workspace" });
  });

  it("changing priority belongs to Manager and admin; everyone else gets it per person", () => {
    expect(donosDe("issue.priority")).toEqual(["admin", "gestor_projeto"]);
  });

  it("changing the ticket system belongs to whoever deletes any ticket, plus IT", () => {
    expect(donosDe("issue.change_system")).toEqual(["admin", "gestor_projeto", "ti"]);
    expect(ACTION_CATALOG.ISSUE_CHANGE_SYSTEM).toMatchObject({
      label: "Change the ticket system",
      group: "Tickets",
      scope: "project",
    });
    expect(ACTION_CATALOG.ISSUE_CHANGE_SYSTEM.description).not.toContain("—");
  });

  it("workspace settings, members, audit, plugins and portal stay with admin only", () => {
    for (const acao of [
      "workspace.settings",
      "workspace.members",
      "audit.view",
      "plugin.manage",
      "portal.manage",
      "entity.freeze",
    ]) {
      expect(donosDe(acao)).toEqual(["admin"]);
    }
  });

  it("what was role >= 15 in the workspace applies to Member, Manager and admin", () => {
    for (const acao of ["report.view", "entity.manage", "integration.manage", "workspace.invite"]) {
      expect(donosDe(acao)).toEqual(["admin", "gestor_projeto", "member"]);
    }
  });

  it("posting on the message board belongs to Manager and admin; everyone else gets it per person", () => {
    expect(donosDe("mural.publish")).toEqual(["admin", "gestor_projeto"]);
    expect(ACTION_CATALOG.MURAL_PUBLISH).toMatchObject({ label: "Post notes on the message board", scope: "workspace" });
  });

  it("the ombudsman, reports, résumés and the e-mail list belong to Manager and admin", () => {
    for (const acao of ["ouvidoria.read", "denuncia.read", "curriculo.read", "contato.export"]) {
      expect(donosDe(acao)).toEqual(["admin", "gestor_projeto"]);
    }
    expect(ACTION_CATALOG.OUVIDORIA_READ).toMatchObject({ label: "Read the ombudsman", scope: "workspace" });
    expect(ACTION_CATALOG.DENUNCIA_READ).toMatchObject({ label: "Read anonymous reports", scope: "workspace" });
    expect(ACTION_CATALOG.CURRICULO_READ).toMatchObject({ label: "View and manage résumés", scope: "workspace" });
    expect(ACTION_CATALOG.CONTATO_EXPORT).toMatchObject({
      label: "Generate and export the assignee e-mail list",
      scope: "workspace",
    });
  });

  it("the wiki is read by every role and written by whoever writes tickets", () => {
    expect(donosDe("wiki.view")).toEqual([
      "admin",
      "atendimento",
      "gestor_projeto",
      "guest",
      "member",
      "qualidade",
      "ti",
    ]);
    expect(donosDe("wiki.edit")).toEqual(["admin", "gestor_projeto", "member", "qualidade", "ti"]);
    expect(ACTION_CATALOG.WIKI_VIEW.scope).toBe("workspace");
    expect(ACTION_CATALOG.WIKI_EDIT.scope).toBe("workspace");
  });

  it("roles and label SLA, which were role >= 18, stay with Manager and admin", () => {
    expect(donosDe("role.manage")).toEqual(["admin", "gestor_projeto"]);
    expect(donosDe("label.sla")).toEqual(["admin", "gestor_projeto"]);
  });

  it("visit: whoever operates records it; changing technician and date and canceling belong to Manager and admin", () => {
    expect(donosDe("visit.manage")).toEqual(["admin", "atendimento", "gestor_projeto", "member", "qualidade", "ti"]);
    // In the SAC only project management canceled and changed the technician or date.
    expect(donosDe("visit.manage.all")).toEqual(["admin", "gestor_projeto"]);
  });

  it("commenting before changing the stage is checked for every role", () => {
    expect(donosDe("issue.require_comment_to_move")).toEqual([
      "admin",
      "atendimento",
      "gestor_projeto",
      "guest",
      "member",
      "qualidade",
      "ti",
    ]);
    expect(ACTION_CATALOG.ISSUE_REQUIRE_COMMENT_TO_MOVE).toMatchObject({
      label: "Must comment before changing the stage",
      group: "Tickets",
      scope: ACTION_CATALOG.STATE_MOVE_UNRESTRICTED.scope,
    });
    expect(ACTION_CATALOG.ISSUE_REQUIRE_COMMENT_TO_MOVE.description).not.toContain("—");
  });

  // 23/11/2026: clicking the urgent strip leads to the request with accept and
  // decline. The owner asked for the action for all roles for now; he will adjust it on the screen.
  it("accepting or declining an urgent request is checked for every role", () => {
    expect(donosDe("intake.review_urgent")).toEqual([
      "admin",
      "atendimento",
      "gestor_projeto",
      "guest",
      "member",
      "qualidade",
      "ti",
    ]);
    expect(ACTION_CATALOG.INTAKE_REVIEW_URGENT).toMatchObject({ group: "Requests", scope: "project" });
  });

  it("post-service: Support records, Quality verifies; Manager and admin do both", () => {
    expect(donosDe("posatendimento.record")).toEqual(["admin", "atendimento", "gestor_projeto", "qualidade"]);
    expect(donosDe("posatendimento.verify")).toEqual(["admin", "gestor_projeto", "qualidade"]);
    expect(ACTION_CATALOG.POSATENDIMENTO_RECORD).toMatchObject({ scope: "workspace" });
    expect(ACTION_CATALOG.POSATENDIMENTO_VERIFY).toMatchObject({ scope: "workspace" });
  });

  // W44: the screen stopped deciding by level. The two cuts that had no action
  // became actions with the same default as before, so nothing changes on deploy.
  it("exporting tickets stays with whoever exported from the screen (Member and admin)", () => {
    expect(donosDe("issue.export")).toEqual(["admin", "member"]);
    expect(ACTION_CATALOG.ISSUE_EXPORT).toMatchObject({ scope: "workspace" });
  });

  it("uploading plugins and widgets stays with IT and admin", () => {
    expect(donosDe("extension.upload")).toEqual(["admin", "ti"]);
    expect(ACTION_CATALOG.EXTENSION_UPLOAD).toMatchObject({ scope: "workspace" });
  });
});

describe("applyMemberOverrides", () => {
  it("adds what was granted to the person", () => {
    expect(applyMemberOverrides(["issue.view"], { granted: ["issue.priority"], revoked: [] })).toEqual([
      "issue.view",
      "issue.priority",
    ]);
  });

  it("per-person denial beats the role and the grant", () => {
    const efetivas = applyMemberOverrides(["issue.view", "chat.atender"], {
      granted: ["issue.priority"],
      revoked: ["chat.atender", "issue.priority"],
    });
    expect(efetivas).toEqual(["issue.view"]);
  });

  it("ignores a key that does not exist in the catalog", () => {
    expect(applyMemberOverrides([], { granted: ["qualquer.coisa"], revoked: [] })).toEqual([]);
  });

  it("accepts the raw JSON from the database (null or malformed)", () => {
    expect(applyMemberOverrides(["issue.view"], { granted: null, revoked: "x" })).toEqual(["issue.view"]);
  });
});

describe("mergeNewActions", () => {
  it("a role with no record of known actions yet receives the new actions from its default", () => {
    const r = mergeNewActions({ permissions: ["issue.view"], knownActions: null }, ["issue.view", "chat.atender"]);
    expect(r.permissions).toEqual(["issue.view", "chat.atender"]);
    expect(r.knownActions).toEqual(ALL_ACTIONS);
  });

  it("does not return an old action the admin removed from the role", () => {
    const r = mergeNewActions({ permissions: [], knownActions: null }, ["issue.view", "chat.atender"]);
    expect(r.permissions).toEqual(["chat.atender"]);
  });

  it("an already known action does not come back after removal", () => {
    const r = mergeNewActions({ permissions: [], knownActions: ALL_ACTIONS }, ["chat.atender"]);
    expect(r.permissions).toEqual([]);
  });

  it("does not duplicate what the role already has", () => {
    const r = mergeNewActions({ permissions: ["chat.atender"], knownActions: null }, ["chat.atender"]);
    expect(r.permissions).toEqual(["chat.atender"]);
  });

  it("system stages and settings reach the already stored Member", () => {
    const r = mergeNewActions({ permissions: ["issue.view"], knownActions: null }, permissoesDe("member"));
    expect(r.permissions).toContain("state.manage");
    expect(r.permissions).toContain("project.settings");
  });
});
