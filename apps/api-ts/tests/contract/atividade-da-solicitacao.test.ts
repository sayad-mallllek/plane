/**
 * The request's activity is the ticket's activity: the request IS the ticket
 * (same issue_id). Opening it through triage and the triage decision (accept,
 * decline) had to leave a trace just like the ticket leaves on the board: who
 * opened it and each stage change. Before, accepting moved the ticket from
 * Triagem to Em Análise without recording anything, and an opened request was
 * born without "created".
 */
import { beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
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

let admin: ReturnType<typeof apiClient>;
let base: string;
let issueId: string;
let wsId: string;

type Atividade = { field: string | null; verb: string; old_value: string | null; new_value: string | null };

const readEtapa = async (id: string) =>
  (await prisma.issue.findUniqueOrThrow({ where: { id }, include: { state: true } })).state?.name ?? null;

const readAtividades = async (rota: "issues" | "intake-work-items") =>
  ((await (await admin.get(`${base}/${rota}/${issueId}/history/`)).json()) as Atividade[]).map((a) => ({
    field: a.field,
    verb: a.verb,
    old_value: a.old_value,
    new_value: a.new_value,
  }));

beforeAll(async () => {
  await cleanDb();
  const dono = await createUser();
  admin = apiClient((await createApiToken(dono.id)).token);
  const ws = await createWorkspace(dono.id);
  wsId = ws.id;
  const projeto = await createProject(ws.id, dono.id);
  base = `/workspaces/${ws.slug}/projects/${projeto.id}`;
  // Declining leads to the "Cancelado" stage (the one real systems use).
  await createState(projeto.id, ws.id, { name: "Cancelado", group: "cancelled" });
  const res = await admin.post(
    `${base}/inbox-issues/`,
    await buildPedidoDeSolicitacao(wsId, { name: "Guia não emite" })
  );
  issueId = ((await res.json()) as any).id;
});

describe("request activity", () => {
  it("opening the request records the creation, as in the ticket", async () => {
    expect(await readAtividades("issues")).toEqual([
      { field: "issue", verb: "created", old_value: null, new_value: null },
    ]);
  });

  it("accepting in triage records the stage change", async () => {
    expect((await admin.patch(`${base}/inbox-issues/${issueId}/`, { status: 1 })).status).toBe(200);
    const aceita = await readEtapa(issueId);
    expect(aceita).not.toBe("Triagem");
    const atividades = await readAtividades("issues");
    expect(atividades).toContainEqual({ field: "state", verb: "updated", old_value: "Triagem", new_value: aceita });
  });

  it("the trail read by triage is the same as the ticket's, with stages and comments", async () => {
    const aceita = await readEtapa(issueId);
    const concluido = await prisma.state.findFirstOrThrow({
      where: { projectId: base.split("/").at(-1), group: "completed" },
    });
    await admin.post(`${base}/issues/${issueId}/comments/`, { comment_html: "<p>Corrigido.</p>" });
    await admin.patch(`${base}/issues/${issueId}/`, { state: concluido.id });

    const doChamado = await readAtividades("issues");
    expect(await readAtividades("intake-work-items")).toEqual(doChamado);
    expect(doChamado).toContainEqual({
      field: "state",
      verb: "updated",
      old_value: aceita,
      new_value: concluido.name,
    });

    const comentarios = async (rota: string) =>
      (
        (await (await admin.get(`${base}/${rota}/${issueId}/history/?activity_type=issue-comment`)).json()) as any[]
      ).map((c) => c.comment_html);
    expect(await comentarios("intake-work-items")).toEqual(await comentarios("issues"));
    expect(await comentarios("issues")).toEqual(["<p>Corrigido.</p>"]);
  });

  it("declining in triage also records the stage change", async () => {
    const res = await admin.post(
      `${base}/inbox-issues/`,
      await buildPedidoDeSolicitacao(wsId, { name: "Pedido recusado" })
    );
    const recusada = ((await res.json()) as any).id;
    await admin.patch(`${base}/inbox-issues/${recusada}/`, { status: -1, motivo: "Pedido fora do escopo do sistema." });
    const cancelada = await readEtapa(recusada);
    expect(cancelada).toBe("Cancelado");
    const atividades = (await (await admin.get(`${base}/issues/${recusada}/history/`)).json()) as Atividade[];
    expect(atividades.some((a) => a.field === "state" && a.old_value === "Triagem" && a.new_value === cancelada)).toBe(
      true
    );
  });
});
