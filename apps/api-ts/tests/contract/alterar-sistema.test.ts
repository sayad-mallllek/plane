/**
 * `POST /workspaces/:slug/projects/:project_id/issues/:issue_id/alterar-sistema/`
 *
 * The issue does not switch projects in place: the old one goes to Cancelados and
 * points to a new one, opened in the destination with everything the old one had
 * (description, priority, entity, dates, labels by name, assignees,
 * comments with author and date, attachments, versions, numbers and the intake
 * it came from). The two stay related and each records in the history where it
 * came from or where it went. Requires `issue.change_system` (action matrix, with
 * per-person exception) in the current project and membership in the destination.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import {
  TEST_API_BASE_URL,
  addMember,
  apiClient,
  createApiToken,
  createEntity,
  createIssue,
  createLabel,
  createProject,
  createUser,
  createWorkspace,
  ensureIntake,
} from "@tests/helpers/factory";

type Cliente = ReturnType<typeof apiClient>;

let wsSlug: string;
let wsId: string;
let origemId: string;
let destinoId: string;
let semCanceladosId: string;
let donoId: string;
let admin: Cliente;
let tokenDaDona: string;
let membro: { id: string; api: Cliente };
let ti: { id: string; api: Cliente };

const rota = (projeto: string, chamado: string) =>
  `/workspaces/${wsSlug}/projects/${projeto}/issues/${chamado}/alterar-sistema/`;

const assetsUrl = (assetId: string) => `${TEST_API_BASE_URL}/api/v1/assets/v2/workspaces/${wsSlug}/${assetId}/`;

/** Multipart: the Content-Type comes from FormData. */
const uploadBytesDoAnexo = async (assetId: string, conteudo: string) => {
  const formulario = new FormData();
  formulario.append("file", new Blob([conteudo], { type: "image/png" }), "print.png");
  const res = await fetch(`${assetsUrl(assetId)}upload/`, {
    method: "POST",
    headers: { "X-Api-Key": tokenDaDona },
    body: formulario,
  });
  if (!res.ok) throw new Error(`upload do anexo de teste falhou: ${res.status}`);
};

const readBytesDoAnexo = (assetId: string) => fetch(assetsUrl(assetId), { headers: { "X-Api-Key": tokenDaDona } });

const etapaDe = async (projectId: string, name: string) =>
  (await prisma.state.findFirstOrThrow({ where: { projectId, name, deletedAt: null } })).id;

const createPessoa = async (role: number, projetos: string[]) => {
  const user = await createUser();
  await addMember(wsId, user.id, role);
  await prisma.projectMember.createMany({
    data: projetos.map((projectId) => ({ projectId, workspaceId: wsId, memberId: user.id, role, isActive: true })),
  });
  return { id: user.id, api: apiClient((await createApiToken(user.id)).token) };
};

const createChamadoSimples = async (projectId: string, name: string) =>
  createIssue(projectId, wsId, {
    name,
    sequenceId: (await prisma.issue.count({ where: { projectId } })) + 1,
    stateId: await etapaDe(projectId, "Todo"),
  });

/** The LGPD trail is written without `await` on the route: wait for it to arrive. */
async function waitAuditoria(entityId: string, metadataKey: string) {
  // Wait in series on purpose: each round only happens if the previous one found nothing.
  for (let tentativa = 0; tentativa < 20; tentativa++) {
    // oxlint-disable-next-line no-await-in-loop
    const logs = await prisma.auditLog.findMany({ where: { entityId } });
    const achado = logs.find((l) => (l.metadata as Record<string, unknown>)?.[metadataKey] !== undefined);
    if (achado) return achado;
    // oxlint-disable-next-line no-await-in-loop
    await Bun.sleep(100);
  }
  return null;
}

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser({ displayName: "Dona do Espaço" });
  donoId = dono.id;
  const ws = await createWorkspace(dono.id);
  wsSlug = ws.slug;
  wsId = ws.id;
  origemId = (await createProject(wsId, dono.id, { identifier: "INTEG", name: "Integração" })).id;
  destinoId = (await createProject(wsId, dono.id, { identifier: "SIART", name: "Siart" })).id;
  semCanceladosId = (await createProject(wsId, dono.id, { identifier: "SEMC", name: "Sem cancelados" })).id;
  await prisma.state.deleteMany({ where: { projectId: semCanceladosId, group: "cancelled" } });
  await seedWorkflowRoles(prisma, wsId);
  tokenDaDona = (await createApiToken(dono.id)).token;
  admin = apiClient(tokenDaDona);
  membro = await createPessoa(15, [origemId, destinoId]);
  ti = await createPessoa(12, [origemId]);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("change project: the complete issue", () => {
  let antigo: Awaited<ReturnType<typeof createIssue>>;
  let novoId: string;
  let resposta: any;
  let anexoAntigoId: string;
  let etiquetaErroDoDestinoId: string;
  const comentadoEm = new Date("2026-03-04T10:00:00.000Z");

  beforeAll(async () => {
    const entidade = await createEntity(wsId, { name: "Prefeitura de Itu" });
    antigo = await prisma.issue.create({
      data: {
        projectId: origemId,
        workspaceId: wsId,
        sequenceId: 24,
        name: "Relatório da folha não fecha",
        descriptionHtml: "<p>texto editado</p>",
        descriptionStripped: "texto editado",
        descriptionJson: { type: "doc" },
        priority: "high",
        stateId: await etapaDe(origemId, "In Progress"),
        entityId: entidade.id,
        startDate: new Date("2026-03-01T00:00:00.000Z"),
        targetDate: new Date("2026-03-20T18:00:00.000Z"),
        legacyTicketNumber: "2292-2025",
        externalSource: "chat",
        externalId: "sessao-1",
        createdById: membro.id,
      },
    });

    const erroDaOrigem = await createLabel(origemId, wsId, { name: "Erro", color: "#f00" });
    const exclusiva = await createLabel(origemId, wsId, { name: "Exclusiva", color: "#0f0" });
    etiquetaErroDoDestinoId = (await createLabel(destinoId, wsId, { name: "erro", color: "#111" })).id;
    await prisma.issueLabel.createMany({
      data: [erroDaOrigem.id, exclusiva.id].map((labelId) => ({
        issueId: antigo.id,
        labelId,
        projectId: origemId,
        workspaceId: wsId,
      })),
    });
    await prisma.issueAssignee.createMany({
      data: [donoId, membro.id].map((assigneeId) => ({
        issueId: antigo.id,
        assigneeId,
        projectId: origemId,
        workspaceId: wsId,
      })),
    });

    const pai = await prisma.issueComment.create({
      data: {
        issueId: antigo.id,
        projectId: origemId,
        workspaceId: wsId,
        actorId: membro.id,
        createdById: membro.id,
        commentHtml: "<p>primeiro</p>",
        createdAt: comentadoEm,
        access: "EXTERNAL",
      },
    });
    await prisma.issueComment.create({
      data: {
        issueId: antigo.id,
        projectId: origemId,
        workspaceId: wsId,
        actorId: donoId,
        createdById: donoId,
        commentHtml: "<p>resposta</p>",
        parentId: pai.id,
        createdAt: new Date(comentadoEm.getTime() + 60_000),
      },
    });

    anexoAntigoId = (
      await prisma.fileAsset.create({
        data: {
          workspaceId: wsId,
          projectId: origemId,
          entityType: 2,
          entityId: antigo.id,
          asset: `issues/${antigo.id}/print.png`,
          size: 4,
          mimeType: "image/png",
          attributes: { name: "print.png", type: "image/png", size: 4 },
          isUploaded: true,
        },
      })
    ).id;
    // Through the server, not this process's disk: the test server's storage
    // may be in another folder (MEDIA_ROOT), and that is where the copy happens.
    await uploadBytesDoAnexo(anexoAntigoId, "abcd");
    await prisma.issueAttachment.create({
      data: {
        issueId: antigo.id,
        projectId: origemId,
        workspaceId: wsId,
        asset: anexoAntigoId,
        attributes: { name: "print.png", type: "image/png", size: 4 },
      },
    });

    await prisma.issueVersion.create({
      data: {
        issueId: antigo.id,
        projectId: origemId,
        workspaceId: wsId,
        lastSavedAt: new Date("2026-03-02T00:00:00.000Z"),
        descriptionHtml: "<p>texto pedido</p>",
        name: "Relatório não fecha",
        ownedById: donoId,
      },
    });
    const intake = await ensureIntake(origemId, wsId);
    await prisma.intakeIssue.create({
      data: {
        intakeId: intake.id,
        issueId: antigo.id,
        projectId: origemId,
        workspaceId: wsId,
        status: 1,
        createdById: membro.id,
      },
    });

    const res = await admin.post(rota(origemId, antigo.id), { project_id_destino: destinoId });
    expect(res.status).toBe(201);
    resposta = await res.json();
    novoId = resposta.id;
  });

  it("returns the new issue in the destination, with the identifier to navigate", () => {
    expect(resposta).toMatchObject({
      project_id: destinoId,
      sequence_id: 1,
      project_identifier: "SIART",
      issue: { id: novoId, project_id: destinoId, name: "Relatório da folha não fecha" },
    });
  });

  it("the new one carries text, priority, entity, dates, numbers, origin and author", async () => {
    const novo = await prisma.issue.findUniqueOrThrow({ where: { id: novoId } });
    const velho = await prisma.issue.findUniqueOrThrow({ where: { id: antigo.id } });
    expect(novo).toMatchObject({
      projectId: destinoId,
      sequenceId: 1,
      name: antigo.name,
      descriptionHtml: antigo.descriptionHtml,
      descriptionStripped: antigo.descriptionStripped,
      descriptionJson: { type: "doc" },
      priority: "high",
      entityId: antigo.entityId,
      startDate: antigo.startDate,
      targetDate: antigo.targetDate,
      legacyTicketNumber: "2292-2025",
      ticketSequence: velho.ticketSequence,
      ticketYear: velho.ticketYear,
      externalSource: "chat",
      externalId: "sessao-1",
      createdById: membro.id,
      stateId: await etapaDe(destinoId, "In Progress"),
    });
  });

  it("the old one goes to Cancelados, points to the new one and leaves the chat conversation to it", async () => {
    const velho = await prisma.issue.findUniqueOrThrow({ where: { id: antigo.id } });
    expect(velho.stateId).toBe(await etapaDe(origemId, "Cancelled"));
    expect(velho.movedToIssueId).toBe(novoId);
    expect(velho.externalSource).toBeNull();
    expect(velho.externalId).toBeNull();
  });

  it("labels match by name: reuses the destination's and creates the missing one", async () => {
    const vinculos = await prisma.issueLabel.findMany({
      where: { issueId: novoId, deletedAt: null },
      include: { label: true },
    });
    const porNome = Object.fromEntries(vinculos.map((v) => [v.label.name, v.label]));
    expect(Object.keys(porNome).toSorted()).toEqual(["Exclusiva", "erro"]);
    expect(porNome.erro!.id).toBe(etiquetaErroDoDestinoId);
    expect(porNome.Exclusiva).toMatchObject({ projectId: destinoId, color: "#0f0" });
  });

  it("the assignees go along", async () => {
    const responsaveis = await prisma.issueAssignee.findMany({ where: { issueId: novoId, deletedAt: null } });
    expect(responsaveis.map((r) => r.assigneeId).toSorted()).toEqual([donoId, membro.id].toSorted());
  });

  it("comments go with author, date, visibility and the reply attached to its parent", async () => {
    const comentarios = await prisma.issueComment.findMany({
      where: { issueId: novoId },
      orderBy: { createdAt: "asc" },
    });
    expect(comentarios.map((c) => [c.commentHtml, c.actorId])).toEqual([
      ["<p>primeiro</p>", membro.id],
      ["<p>resposta</p>", donoId],
    ]);
    expect(comentarios[0]!.createdAt).toEqual(comentadoEm);
    expect(comentarios[0]!.access).toBe("EXTERNAL");
    expect(comentarios[1]!.parentId).toBe(comentarios[0]!.id);
  });

  it("the attachment is copied: new record and new file in storage", async () => {
    const anexos = await prisma.issueAttachment.findMany({ where: { issueId: novoId, deletedAt: null } });
    expect(anexos).toHaveLength(1);
    expect(anexos[0]!.asset).not.toBe(anexoAntigoId);
    expect(anexos[0]!.attributes).toMatchObject({ name: "print.png" });
    const arquivo = await prisma.fileAsset.findUniqueOrThrow({ where: { id: anexos[0]!.asset } });
    expect(arquivo).toMatchObject({ entityId: novoId, projectId: destinoId, mimeType: "image/png", isUploaded: true });
    const baixado = await readBytesDoAnexo(arquivo.id);
    expect(baixado.status).toBe(200);
    expect(await baixado.text()).toBe("abcd");
  });

  it("description versions go along, and the request panel shows the requested text", async () => {
    expect(await prisma.issueVersion.count({ where: { issueId: novoId } })).toBe(1);
    const res = await admin.get(`/workspaces/${wsSlug}/projects/${destinoId}/issues/${novoId}/`);
    expect(res.status).toBe(200);
    const chamado = (await res.json()) as any;
    expect(chamado.solicitacao).toMatchObject({
      descricao_html: "<p>texto pedido</p>",
      is_texto_atual: false,
      origem: "chat",
    });
  });

  it("the originating request now points to the new one, in the destination triage", async () => {
    const vinculo = await prisma.intakeIssue.findFirstOrThrow({ where: { createdById: membro.id, deletedAt: null } });
    expect(vinculo).toMatchObject({ issueId: novoId, projectId: destinoId });
    const caixa = await prisma.intake.findUniqueOrThrow({ where: { id: vinculo.intakeId } });
    expect(caixa.projectId).toBe(destinoId);
  });

  it("the two stay related", async () => {
    const relacao = await prisma.issueRelation.findFirst({
      where: { issueId: antigo.id, relatedIssueId: novoId, deletedAt: null },
    });
    expect(relacao?.relationType).toBe("relates_to");
  });

  it("each one's history says where it went and where it came from", async () => {
    const doAntigo = await prisma.issueActivity.findMany({ where: { issueId: antigo.id } });
    expect(doAntigo.find((a) => a.field === "moved_to")?.newValue).toBe("SIART-1");
    expect(doAntigo.find((a) => a.field === "state")).toMatchObject({ oldValue: "In Progress", newValue: "Cancelled" });
    const doNovo = await prisma.issueActivity.findMany({ where: { issueId: novoId } });
    expect(doNovo.find((a) => a.field === "moved_from")?.newValue).toBe("INTEG-24");
  });

  it("the GET of both brings the other side for the badge", async () => {
    const velho = (await (
      await admin.get(`/workspaces/${wsSlug}/projects/${origemId}/issues/${antigo.id}/`)
    ).json()) as any;
    expect(velho.moved_to_issue).toEqual({
      id: novoId,
      project_id: destinoId,
      sequence_id: 1,
      project_identifier: "SIART",
    });
    expect(velho.moved_from_issue).toBeNull();
    const novo = (await (await admin.get(`/workspaces/${wsSlug}/work-items/SIART-1/`)).json()) as any;
    expect(novo.moved_from_issue).toEqual({
      id: antigo.id,
      project_id: origemId,
      sequence_id: 24,
      project_identifier: "INTEG",
    });
    expect(novo.moved_to_issue).toBeNull();
  });

  it("the LGPD trail records the change on both issues", async () => {
    expect(await waitAuditoria(antigo.id, "moved_to_issue_id")).not.toBeNull();
    expect(await waitAuditoria(novoId, "moved_from_issue_id")).not.toBeNull();
  });

  it("an issue already moved does not move again", async () => {
    const res = await admin.post(rota(origemId, antigo.id), { project_id_destino: destinoId });
    expect(res.status).toBe(409);
    expect(((await res.json()) as any).detail).toBe("This ticket has already been moved to another system.");
  });
});

describe("change project: refusals", () => {
  it("without a destination, the error comes back on the field", async () => {
    const chamado = await createChamadoSimples(origemId, "Sem destino");
    const res = await admin.post(rota(origemId, chamado.id), {});
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).errors).toEqual([
      { path: "project_id_destino", message: "Choose the destination system." },
    ]);
  });

  it("the destination cannot be the project itself", async () => {
    const chamado = await createChamadoSimples(origemId, "Mesmo sistema");
    const res = await admin.post(rota(origemId, chamado.id), { project_id_destino: origemId });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).errors[0].path).toBe("project_id_destino");
  });

  it("a nonexistent issue is 404", async () => {
    const res = await admin.post(rota(origemId, crypto.randomUUID()), { project_id_destino: destinoId });
    expect(res.status).toBe(404);
  });

  it("a project without a cancelled stage refuses with 422 and opens nothing in the destination", async () => {
    const chamado = await createChamadoSimples(semCanceladosId, "Sem cancelados");
    const antes = await prisma.issue.count({ where: { projectId: destinoId } });
    const res = await admin.post(rota(semCanceladosId, chamado.id), { project_id_destino: destinoId });
    expect(res.status).toBe(422);
    expect(((await res.json()) as any).detail).toBe(
      "The current system has no canceled stage. Create one in the system stages."
    );
    expect(await prisma.issue.count({ where: { projectId: destinoId } })).toBe(antes);
  });
});

describe("change project: permission through the action matrix", () => {
  it("Membro does not have the action by default", async () => {
    const chamado = await createChamadoSimples(origemId, "Do membro");
    const res = await membro.api.post(rota(origemId, chamado.id), { project_id_destino: destinoId });
    expect(res.status).toBe(403);
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: chamado.id } })).movedToIssueId).toBeNull();
  });

  it("with the action granted per person, Membro can change it", async () => {
    const excecao = await admin.put(`/workspaces/${wsSlug}/roles/members/${membro.id}/`, {
      granted: ["issue.change_system"],
      revoked: [],
    });
    expect(excecao.status).toBe(200);
    const chamado = await createChamadoSimples(origemId, "Membro com concessão");
    const res = await membro.api.post(rota(origemId, chamado.id), { project_id_destino: destinoId });
    expect(res.status).toBe(201);
  });

  it("TI has the action, but must belong to the destination project", async () => {
    const chamado = await createChamadoSimples(origemId, "Do TI");
    const fora = await ti.api.post(rota(origemId, chamado.id), { project_id_destino: destinoId });
    expect(fora.status).toBe(403);

    await prisma.projectMember.create({
      data: { projectId: destinoId, workspaceId: wsId, memberId: ti.id, role: 12, isActive: true },
    });
    const dentro = await ti.api.post(rota(origemId, chamado.id), { project_id_destino: destinoId });
    expect(dentro.status).toBe(201);
  });
});
