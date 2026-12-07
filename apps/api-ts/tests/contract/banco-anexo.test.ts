/**
 * Database attached in the text (tests for the new intranet 3, 19/11/2026): whoever SEES the
 * request downloads the backup, each click with a new link, without needing the
 * backup plugin permission. So that this does not become "download any backup
 * by passing a number", Plane only asks the plugin for the link when that backup
 * is attached to a request or system comment.
 *
 * The suite runs without PLUGIN_BRIDGE_SECRET (another test checks the 503): here the 503
 * proves that the request went through the checks and reached the plugin call.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createIssue,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

let base: string;
let wsSlug: string;
let membro: ReturnType<typeof apiClient>;
let estranho: ReturnType<typeof apiClient>;

const preparar = (api: ReturnType<typeof apiClient>, envio: string) =>
  api.post(`${base}/bancos/${envio}/preparar/`, {});

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  membro = apiClient((await createApiToken(dono.id)).token);
  const ws = await createWorkspace(dono.id);
  wsSlug = ws.slug;
  const projeto = await createProject(ws.id, dono.id);
  base = `/workspaces/${ws.slug}/projects/${projeto.id}`;
  await prisma.plugin.create({
    data: {
      name: "Gerenciador de backups",
      slug: "backup-manager",
      version: "1.0.0",
      author: "Tester",
      entryFile: "plugin.js",
      manifest: { backend: { baseUrl: "http://127.0.0.1:9" } },
      permissions: [],
      status: "ACTIVE",
      storageKey: "backup-manager/1.0.0/plugin.js",
    },
  });
  const chamado = await createIssue(projeto.id, ws.id, { createdById: dono.id });
  await prisma.issue.update({
    where: { id: chamado.id },
    data: {
      descriptionHtml: '<p>Banco do cliente:</p><banco-anexo data-envio="123" data-nome="siart.zip"></banco-anexo>',
    },
  });
  await prisma.issueComment.create({
    data: {
      issueId: chamado.id,
      projectId: projeto.id,
      workspaceId: ws.id,
      actorId: dono.id,
      commentHtml: '<banco-anexo data-envio="456" data-nome="rh.zip"></banco-anexo>',
    },
  });
  const outro = await createUser();
  estranho = apiClient((await createApiToken(outro.id)).token);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Database attached in the text", () => {
  it("invalid backup number is rejected", async () => {
    expect((await preparar(membro, "abc")).status).toBe(400);
  });

  it("a backup that is not attached to any system text is not downloaded", async () => {
    const res = await preparar(membro, "999");
    expect(res.status).toBe(404);
    expect(((await res.json()) as { detail: string }).detail).toBe("This database is not attached to this system.");
  });

  it("whoever does not see the system cannot download it", async () => {
    expect([403, 404]).toContain((await preparar(estranho, "123")).status);
  });

  it("attached to the description: passes the checks and asks the plugin for the link", async () => {
    expect((await preparar(membro, "123")).status).toBe(503);
  });

  it("attached to a comment also counts", async () => {
    expect((await preparar(membro, "456")).status).toBe(503);
  });

  it("the search for backups to attach goes through Plane, for workspace members", async () => {
    expect((await membro.get(`/workspaces/${wsSlug}/bancos/meses/`)).status).toBe(503);
    const mesAtual = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Campo_Grande",
      year: "numeric",
      month: "2-digit",
    }).format(new Date());
    expect((await membro.get(`/workspaces/${wsSlug}/bancos/arquivos/?mes=${mesAtual}`)).status).toBe(503);
    // An old month does not reach the plugin: only this month's and last month's databases.
    expect((await membro.get(`/workspaces/${wsSlug}/bancos/arquivos/?mes=2020-01`)).status).toBe(400);
    expect([403, 404]).toContain((await estranho.get(`/workspaces/${wsSlug}/bancos/meses/`)).status);
    expect((await membro.get(`/workspaces/${wsSlug}/bancos/qualquer/`)).status).toBe(404);
  });
});
