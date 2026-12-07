/**
 * The ticket slice the detail keeps in the store. It is built field by field,
 * and the entity was left out: opened directly (urgent strip, notification
 * link), the ticket showed "Add entity" even when it had one.
 * Run with `bun test core/store/issue/issue-details`.
 */
import { describe, expect, it } from "bun:test";
import type { TIssue } from "@plane/types";
import { buildIssueDoDetalhe } from "@/store/issue/issue-details/issue-do-detalhe";

const chamado = {
  id: "c1",
  sequence_id: 6,
  name: "Teste cliente parado",
  entity_id: "e1",
  entity: { id: "e1", name: "CAMARA MUNICIPAL DE ANGELICA", entity_type: 2 },
} as unknown as TIssue;

describe("buildIssueDoDetalhe", () => {
  it("keeps the ticket's entity", () => {
    expect(buildIssueDoDetalhe(chamado)).toMatchObject({
      entity_id: "e1",
      entity: { id: "e1", name: "CAMARA MUNICIPAL DE ANGELICA", entity_type: 2 },
    });
  });

  it("whoever opens the detail has just read the ticket", () => {
    expect(buildIssueDoDetalhe({ ...chamado, is_unread: true }).is_unread).toBe(false);
  });
});
