/**
 * Contract of the two paths that lead a person to a ticket:
 *
 *  1. Search by the ticket number in the old system ("500-2026"), typed the
 *     way the person remembers it — with a hyphen, a slash, a space or nothing.
 *  2. Resolution of the readable identifier ("ESIC-150") to the ticket, which is
 *     the endpoint behind the frontend route /:space/browse/:identifier/ and,
 *     therefore, of every notification link.
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createIssue,
  createProject,
  createState,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

describe("SearchByLegacyNumberAndIdentifier", () => {
  let client: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let projectId: string;
  let projectIdentifier: string;
  let chamadoLegadoId: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    const token = await createApiToken(user.id);
    const ws = await createWorkspace(user.id);
    wsSlug = ws.slug;
    const project = await createProject(ws.id, user.id, { identifier: "ESIC" });
    projectId = project.id;
    projectIdentifier = project.identifier;
    client = apiClient(token.token);

    const chamado = await createIssue(projectId, ws.id, {
      name: "Projeção Cálculo",
      sequenceId: 150,
      legacyTicketNumber: "500-2026",
    });
    chamadoLegadoId = chamado.id;

    // Neighbor with a similar number: ensures the search does not return just anything.
    await createIssue(projectId, ws.id, {
      name: "Outro assunto",
      sequenceId: 151,
      legacyTicketNumber: "500-2025",
    });

    // Request in triage: the frontend diverts it from the ticket screen to the
    // intake screen, so the flag must come filled in.
    const triagem = await createState(projectId, ws.id, { name: "Triagem", group: "triage", isTriage: true });
    await createIssue(projectId, ws.id, {
      name: "Solicitação em triagem",
      sequenceId: 152,
      stateId: triagem.id,
    });
  });

  afterAll(() => cleanDb());

  // ── Global search by legacy number ───────────────────────────────────────

  const idsDaBusca = async (termo: string) => {
    const res = await client.get(`/workspaces/${wsSlug}/global-search/?q=${encodeURIComponent(termo)}`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    return [...data.results.issues, ...data.results.intakes].map((i: any) => i.id);
  };

  it("finds by the legacy number exactly as it is stored", async () => {
    expect(await idsDaBusca("500-2026")).toContain(chamadoLegadoId);
  });

  it("finds by the legacy number with the '#' the interface shows", async () => {
    expect(await idsDaBusca("#500-2026")).toContain(chamadoLegadoId);
  });

  it("finds by the legacy number written with a slash instead of a hyphen", async () => {
    expect(await idsDaBusca("500/2026")).toContain(chamadoLegadoId);
  });

  it("finds by the legacy number written with a space instead of a hyphen", async () => {
    expect(await idsDaBusca("500 2026")).toContain(chamadoLegadoId);
  });

  it("finds by the legacy number written with no separator at all", async () => {
    expect(await idsDaBusca("5002026")).toContain(chamadoLegadoId);
  });

  it("the ticket with the exact number comes before the similar neighbor", async () => {
    const ids = await idsDaBusca("500-2026");
    expect(ids[0]).toBe(chamadoLegadoId);
  });

  it("a legacy number that does not exist returns no ticket", async () => {
    expect(await idsDaBusca("999999-1998")).toHaveLength(0);
  });

  it("the old PowerK search also finds by the legacy number", async () => {
    const res = await client.get(`/workspaces/${wsSlug}/search/?search=500%2F2026`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.results.issue.map((i: any) => i.id)).toContain(chamadoLegadoId);
  });

  // ── Search by the composite key "ESIC-150", the one people copy ──────────
  //
  // The ⌘K palette queries `/search/`, which had its own shorter search —
  // only title and legacy number. Searching for "ESIC-150" there found nothing,
  // while `/global-search/` returned the ticket first. Both routes now perform
  // the same search.

  const idsDaPaleta = async (termo: string) => {
    const res = await client.get(`/workspaces/${wsSlug}/search/?search=${encodeURIComponent(termo)}`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    return data.results.issue.map((i: any) => i.id);
  };

  it("the palette finds by the ticket's composite key", async () => {
    expect(await idsDaPaleta(`${projectIdentifier}-150`)).toContain(chamadoLegadoId);
  });

  it("the palette finds the composite key in lowercase", async () => {
    expect(await idsDaPaleta(`${projectIdentifier.toLowerCase()}-150`)).toContain(chamadoLegadoId);
  });

  it("the palette finds the composite key written with a space", async () => {
    expect(await idsDaPaleta(`${projectIdentifier} 150`)).toContain(chamadoLegadoId);
  });

  it("the composite key comes first in the palette", async () => {
    expect((await idsDaPaleta(`${projectIdentifier}-150`))[0]).toBe(chamadoLegadoId);
  });

  it("global search and the palette agree on the composite key", async () => {
    const termo = `${projectIdentifier}-150`;
    expect(await idsDaPaleta(termo)).toEqual(await idsDaBusca(termo));
  });

  it("the palette brings the system name alongside the acronym", async () => {
    const res = await client.get(`/workspaces/${wsSlug}/search/?search=${projectIdentifier}-150`);
    const data = (await res.json()) as any;
    const achado = data.results.issue.find((i: any) => i.id === chamadoLegadoId);
    const projeto = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    expect(achado.project__name).toBe(projeto.name);
  });

  it("the result carries the legacy number so the interface can display it", async () => {
    const res = await client.get(`/workspaces/${wsSlug}/global-search/?q=500-2026`);
    const data = (await res.json()) as any;
    const achado = data.results.issues.find((i: any) => i.id === chamadoLegadoId);
    expect(achado.legacy_ticket_number).toBe("500-2026");
  });

  // ── Readable identifier → ticket (route /browse/) ────────────────────────

  it("resolves the readable identifier to the ticket", async () => {
    const res = await client.get(`/workspaces/${wsSlug}/work-items/${projectIdentifier}-150/`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.id).toBe(chamadoLegadoId);
    expect(data.project_id).toBe(projectId);
    expect(data.sequence_id).toBe(150);
    expect(data.name).toBe("Projeção Cálculo");
  });

  it("resolves the identifier typed in lowercase", async () => {
    const res = await client.get(`/workspaces/${wsSlug}/work-items/${projectIdentifier.toLowerCase()}-150/`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.id).toBe(chamadoLegadoId);
  });

  it("marks is_intake for the ticket in triage, which the frontend diverts to intake", async () => {
    const semTriagem = await client.get(`/workspaces/${wsSlug}/work-items/${projectIdentifier}-150/`);
    expect(((await semTriagem.json()) as any).is_intake).toBe(false);

    const emTriagem = await client.get(`/workspaces/${wsSlug}/work-items/${projectIdentifier}-152/`);
    expect(emTriagem.status).toBe(200);
    expect(((await emTriagem.json()) as any).is_intake).toBe(true);
  });

  it("a sequence that does not exist returns 404", async () => {
    const res = await client.get(`/workspaces/${wsSlug}/work-items/${projectIdentifier}-999999/`);
    expect(res.status).toBe(404);
  });

  it("a project that does not exist returns 404", async () => {
    const res = await client.get(`/workspaces/${wsSlug}/work-items/NAOEXISTE-1/`);
    expect(res.status).toBe(404);
  });

  it("an identifier without a numeric suffix returns 400", async () => {
    const res = await client.get(`/workspaces/${wsSlug}/work-items/ESIC/`);
    expect(res.status).toBe(400);
  });
});
