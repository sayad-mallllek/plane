/**
 * Pure audit trail (LGPD) functions.
 * They decide what ends up in the record — an error here means writing too much
 * personal data (a violation) or too little (a useless trail).
 */

import { describe, expect, test } from "bun:test";
import { AUDIT_ACTIONS, AUDIT_ENTITIES, auditDiff, clientIp, serializeAuditLog } from "@utils/audit";

describe("clientIp", () => {
  test("uses the first address of x-forwarded-for (behind the proxy)", () => {
    expect(clientIp({ "x-forwarded-for": "203.0.113.7, 10.0.0.1, 10.0.0.2" })).toBe("203.0.113.7");
  });

  test("falls back to x-real-ip when there is no forwarded-for", () => {
    expect(clientIp({ "x-real-ip": "198.51.100.4" })).toBe("198.51.100.4");
  });

  test("returns null when there is no origin header", () => {
    expect(clientIp({})).toBeNull();
    expect(clientIp(undefined)).toBeNull();
  });

  test("accepts a standard web Headers object", () => {
    const headers = new Headers({ "x-forwarded-for": "192.0.2.10" });
    expect(clientIp(headers)).toBe("192.0.2.10");
  });

  test("ignores an empty forwarded-for instead of returning an empty string", () => {
    expect(clientIp({ "x-forwarded-for": "  " })).toBeNull();
  });
});

describe("auditDiff", () => {
  test("records only the fields that changed, with from/to", () => {
    const diff = auditDiff(
      { state: "Triagem", name: "Erro no relatório", priority: "low" },
      { state: "Em Desenvolvimento", name: "Erro no relatório", priority: "high" },
      ["state", "name", "priority"]
    );
    expect(Object.keys(diff).sort()).toEqual(["priority", "state"]);
    expect(diff.state).toEqual({ de: "Triagem", para: "Em Desenvolvimento" });
    expect(diff.name).toBeUndefined();
  });

  test("equal dates do not count as a change", () => {
    const at = new Date("2026-01-10T12:00:00Z");
    const diff = auditDiff({ targetDate: at }, { targetDate: new Date(at.getTime()) }, ["targetDate"]);
    expect(diff).toEqual({});
  });

  test("truncates long values so the whole content is not copied into the trail", () => {
    const longo = "x".repeat(900);
    const diff = auditDiff({ name: "curto" }, { name: longo }, ["name"]) as any;
    expect(String(diff.name.para).length).toBeLessThanOrEqual(501);
    expect(String(diff.name.para).endsWith("…")).toBe(true);
  });

  test("a field that exists on neither side is ignored", () => {
    expect(auditDiff({}, {}, ["inexistente"])).toEqual({});
  });
});

describe("serializeAuditLog", () => {
  test("exposes the record in snake_case, like the rest of the API", () => {
    const out = serializeAuditLog({
      id: "log-1",
      workspaceId: "ws-1",
      actorId: "user-1",
      actorEmail: "fulano@empresa.com",
      actorIp: "203.0.113.7",
      entity: AUDIT_ENTITIES.ISSUE,
      entityId: "issue-1",
      action: AUDIT_ACTIONS.VIEW,
      changes: { a: 1 },
      metadata: { origem: "web" },
      createdAt: new Date("2026-02-01T10:00:00Z"),
    });
    expect(out.workspace_id).toBe("ws-1");
    expect(out.actor_email).toBe("fulano@empresa.com");
    expect(out.actor_ip).toBe("203.0.113.7");
    expect(out.entity_id).toBe("issue-1");
    expect(out.action).toBe("view");
    expect(out.metadata).toEqual({ origem: "web" });
  });

  test("missing fields become null/empty object instead of undefined", () => {
    const out = serializeAuditLog({ id: "x", workspaceId: "w", entity: "issue", entityId: "i", action: "view" });
    expect(out.actor_id).toBeNull();
    expect(out.actor_ip).toBeNull();
    expect(out.changes).toEqual({});
    expect(out.metadata).toEqual({});
  });
});

describe("vocabulary", () => {
  test("the actions required by LGPD are provided for", () => {
    for (const acao of ["view", "create", "update", "delete", "print", "export", "close", "login", "logout"]) {
      expect(Object.values(AUDIT_ACTIONS)).toContain(acao);
    }
  });

  test("the entities that carry personal data are provided for", () => {
    for (const entidade of ["issue", "intake", "comment", "member", "user", "chat_session"]) {
      expect(Object.values(AUDIT_ENTITIES)).toContain(entidade);
    }
  });

  test("the chat mass send records who sent what (same vocabulary as chat-backend)", () => {
    expect(AUDIT_ENTITIES.CHAT_DISPARO).toBe("chat_disparo");
    expect(AUDIT_ACTIONS.SEND).toBe("send");
  });
});
