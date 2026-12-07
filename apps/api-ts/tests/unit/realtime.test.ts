/**
 * In-memory SSE bus — publishRealtime notifies the browsers connected
 * to that workspace. A broken listener must never bring down the publisher.
 */
import {describe, expect, it} from "bun:test";
import {publishRealtime, subscribeRealtime, type RealtimeEvent} from "@utils/realtime";

const ws = () => `ws-${Math.random().toString(36).slice(2)}`;

describe("subscribeRealtime / publishRealtime", () => {
  it("delivers the event to all subscribers of the workspace", () => {
    const id = ws();
    const a: RealtimeEvent[] = [];
    const b: RealtimeEvent[] = [];
    const offA = subscribeRealtime(id, (e) => a.push(e));
    const offB = subscribeRealtime(id, (e) => b.push(e));

    publishRealtime(id, {entity: "issue", action: "create", id: "i1"});

    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(a[0].entity).toBe("issue");
    expect(typeof a[0].ts).toBe("number");
    offA();
    offB();
  });

  it("does not leak events between workspaces", () => {
    const one = ws();
    const two = ws();
    const received: RealtimeEvent[] = [];
    const off = subscribeRealtime(one, (e) => received.push(e));
    publishRealtime(two, {entity: "comment", action: "update"});
    expect(received).toHaveLength(0);
    off();
  });

  it("stops delivering after unsubscribe", () => {
    const id = ws();
    const received: RealtimeEvent[] = [];
    const off = subscribeRealtime(id, (e) => received.push(e));
    publishRealtime(id, {entity: "cycle", action: "create"});
    off();
    publishRealtime(id, {entity: "cycle", action: "delete"});
    expect(received).toHaveLength(1);
  });

  it("unsubscribe is idempotent and tolerates an already removed channel", () => {
    const id = ws();
    const off = subscribeRealtime(id, () => {});
    off();
    expect(() => off()).not.toThrow();
  });

  it("ignores a null or empty workspaceId", () => {
    expect(() => publishRealtime(null, {entity: "issue", action: "create"})).not.toThrow();
    expect(() => publishRealtime(undefined, {entity: "issue", action: "create"})).not.toThrow();
    expect(() => publishRealtime("", {entity: "issue", action: "create"})).not.toThrow();
  });

  it("publishing with no subscribers is a no-op", () => {
    expect(() => publishRealtime(ws(), {entity: "state", action: "update"})).not.toThrow();
  });

  it("a listener that throws does not prevent delivery to the others", () => {
    const id = ws();
    const received: RealtimeEvent[] = [];
    const offBad = subscribeRealtime(id, () => {
      throw new Error("consumidor quebrado");
    });
    const offGood = subscribeRealtime(id, (e) => received.push(e));
    expect(() => publishRealtime(id, {entity: "intake", action: "create"})).not.toThrow();
    expect(received).toHaveLength(1);
    offBad();
    offGood();
  });
});
