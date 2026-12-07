/**
 * The global request list shows the number, the entity and where the request
 * stands (new intranet tests, item 9 and the question "where is the ticket and
 * with whom"). Before, only the system acronym and the title came through.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  buildPedidoDeSolicitacao,
  createApiToken,
  createProject,
  createState,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

type Item = {
  issue: { id: string; sequence_id: number; ticket_number: string | null; state_name: string | null } | null;
  project: { identifier: string } | null;
  entity: { id: string; name: string } | null;
  setor: string | null;
};

let admin: ReturnType<typeof apiClient>;
let wsSlug: string;
let issueId: string;
let entidadeId: string;
let wsId: string;
let base: string;

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  admin = apiClient((await createApiToken(dono.id)).token);
  const ws = await createWorkspace(dono.id);
  wsSlug = ws.slug;
  wsId = ws.id;
  await seedWorkflowRoles(prisma, ws.id);
  const sistema = await createProject(ws.id, dono.id, { identifier: "ALMOXA" });
  await createState(sistema.id, ws.id, { name: "Triagem", group: "triage", isTriage: true });
  const pedido = await buildPedidoDeSolicitacao(ws.id, { name: "13/11/2026 teste 4" });
  entidadeId = pedido.entity_id;
  base = `/workspaces/${ws.slug}/projects/${sistema.id}`;
  const res = await admin.post(`${base}/inbox-issues/`, pedido);
  issueId = ((await res.json()) as { issue: { id: string } }).issue.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("global request list", () => {
  it("each item carries the yearly number, the system number, the entity, the stage and the sector", async () => {
    const res = await admin.get(`/workspaces/${wsSlug}/global-intake-issues/`);
    expect(res.status).toBe(200);
    const item = ((await res.json()) as { results: Item[] }).results.find((i) => i.issue?.id === issueId)!;
    expect(item.issue?.ticket_number).toMatch(/^\d+-\d{4}$/);
    expect(item.issue?.sequence_id).toBeGreaterThan(0);
    expect(item.project?.identifier).toBe("ALMOXA");
    expect(item.entity).toMatchObject({ id: entidadeId });
    expect(item.issue?.state_name).toBe("Triagem");
    expect(item.setor).toBe("Qualidade");
  });

  it("the triage detail carries the entity", async () => {
    const res = await admin.get(`${base}/inbox-issues/${issueId}/`);
    expect(((await res.json()) as any).issue.entity).toMatchObject({ id: entidadeId });
  });

  it("triage corrects the entity", async () => {
    const outra = await prisma.entity.create({ data: { workspaceId: wsId, name: "Câmara de Teste" } });
    const res = await admin.patch(`${base}/inbox-issues/${issueId}/`, { issue: { entity_id: outra.id } });
    expect(res.status).toBe(200);
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).entityId).toBe(outra.id);
  });
});
