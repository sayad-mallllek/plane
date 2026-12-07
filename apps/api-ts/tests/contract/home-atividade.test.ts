/**
 * The person's activity on the home page: what they opened, moved between
 * stages, completed, commented on and the requests they handled, newest first.
 * Reuses the ticket trail (issue_activities) and the comments. Real API + test
 * database.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  apiClient,
  createApiToken,
  createIntakeIssue,
  createProject,
  createUser,
  createWorkspace,
  addMember,
  projectStates,
} from "@tests/helpers/factory";
import { cleanDb } from "@tests/helpers/setup";

describe("the person's activity on the home page", () => {
  let ana: ReturnType<typeof apiClient>;
  let bia: ReturnType<typeof apiClient>;
  let slug: string;
  let projetoId: string;
  let emAndamento: string;
  let concluido: string;

  const issues = (path = "") => `/workspaces/${slug}/projects/${projetoId}/issues/${path}`;

  const openChamado = async (client: ReturnType<typeof apiClient>, name: string) => {
    const res = await client.post(issues(), { name });
    expect(res.status).toBe(201);
    return ((await res.json()) as any).id as string;
  };

  beforeAll(async () => {
    await cleanDb();
    const dona = await createUser({ firstName: "Ana" });
    ana = apiClient((await createApiToken(dona.id)).token);
    const ws = await createWorkspace(dona.id);
    slug = ws.slug;
    const projeto = await createProject(ws.id, dona.id, { name: "Tributos", identifier: "TRIB" });
    projetoId = projeto.id;
    const estados = await projectStates(projeto.id);
    emAndamento = (estados.byName.get("In Progress") as { id: string }).id;
    concluido = (estados.byName.get("Done") as { id: string }).id;

    const outra = await createUser({ firstName: "Bia" });
    bia = apiClient((await createApiToken(outra.id)).token);
    await addMember(ws.id, outra.id, 20, projeto.id, 20);

    // In series on purpose: the order of the events is what the test checks.
    const primeiro = await openChamado(ana, "Guia do ISS");
    expect((await ana.patch(issues(`${primeiro}/`), { state_id: emAndamento })).status).toBe(200);
    expect((await ana.patch(issues(`${primeiro}/`), { state_id: concluido })).status).toBe(200);
    const comentario = await ana.post(issues(`${primeiro}/comments/`), {
      comment_html: "<p>Guia emitida e enviada ao contribuinte.</p>",
    });
    expect(comentario.status).toBe(201);

    const { issue: daSolicitacao } = await createIntakeIssue(projeto.id, ws.id, { name: "Solicitação do portal" });
    expect((await ana.patch(issues(`${daSolicitacao.id}/`), { state_id: concluido })).status).toBe(200);

    // What Bia does does not show up in Ana's activity.
    const daBia = await openChamado(bia, "Chamado da Bia");
    await bia.post(issues(`${daBia}/comments/`), { comment_html: "<p>Comentário da Bia.</p>" });
  });

  afterAll(() => cleanDb());

  const readAtividade = async (query = "") => {
    const res = await ana.get(`/workspaces/${slug}/home/atividade/${query}`);
    expect(res.status).toBe(200);
    return (await res.json()) as any[];
  };

  it("brings the person's events, newest first, with the type of each", async () => {
    const eventos = await readAtividade();
    // Completing no longer marks the request as handled: support confirms that.
    expect(eventos.map((e) => e.tipo)).toEqual(["conclusao", "comentario", "conclusao", "etapa", "abertura"]);
    const datas = eventos.map((e) => e.criado_em);
    expect(datas).toEqual(datas.toSorted().toReversed());
  });

  it("each event names the ticket (number and system); the stage comes in the stage event", async () => {
    const eventos = await readAtividade();
    const etapa = eventos.find((e) => e.tipo === "etapa");
    expect(etapa.etapa).toBe("In Progress");
    expect(etapa.chamado).toMatchObject({ name: "Guia do ISS", project_id: projetoId, project_identifier: "TRIB" });
    expect(etapa.chamado.numero).toMatch(/^\d+-\d{4}$/);
    expect(eventos.every((e) => typeof e.id === "string" && e.chamado?.id)).toBe(true);
  });

  it("the comment comes with the quoted text, without the HTML markup", async () => {
    const comentario = (await readAtividade()).find((e) => e.tipo === "comentario");
    expect(comentario.comentario).toBe("Guia emitida e enviada ao contribuinte.");
  });

  it("nothing another person did gets in, and the limit cuts the list", async () => {
    const eventos = await readAtividade();
    expect(eventos.some((e) => e.chamado.name === "Chamado da Bia")).toBe(false);
    expect(await readAtividade("?limit=2")).toHaveLength(2);
  });
});
