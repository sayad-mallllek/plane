/**
 * Public résumé application (`/trabalhe-conosco`) through the real API: the
 * page, the workspace switch, the record with source "site", the rejection of
 * files that are not PDF, the honeypot field against bots and the per-IP limit.
 *
 * Requires an API running against the test database (API_BASE_URL).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import {
  TEST_API_BASE_URL,
  apiClient,
  createApiToken,
  createMemberWithToken,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

type Client = ReturnType<typeof apiClient>;

const pdf = (conteudo = "%PDF-1.7\ncurriculo") => new Blob([conteudo], { type: "application/pdf" });

const inscrever = (slug: string, campos: Record<string, string>, arquivo: Blob | null = pdf(), ip = "203.0.113.10") => {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.append(k, v);
  if (arquivo) form.append("file", arquivo, "curriculo da ana.pdf");
  return fetch(`${TEST_API_BASE_URL}/trabalhe-conosco/api/inscricao?workspace=${slug}`, {
    method: "POST",
    body: form,
    headers: { "X-Forwarded-For": ip },
  });
};

const dadosDaAna = {
  name: "Ana Souza",
  email: "ana@exemplo.com",
  phone: "(67) 99999-1234",
  position: "Programadora",
  city: "Campo Grande",
  message: "Tenho experiência com suporte.",
  aceite_lgpd: "true",
};

describe("résumé through the site", () => {
  let slug: string;
  let wsId: string;
  let gestor: Client;
  let membro: Client;

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser();
    const ws = await createWorkspace(owner.id);
    slug = ws.slug;
    wsId = ws.id;
    await seedWorkflowRoles(prisma, ws.id);
    gestor = apiClient((await createApiToken(owner.id)).token);
    membro = apiClient((await createMemberWithToken(ws.id, 15)).token);
  });

  afterAll(() => cleanDb());

  const ligar = (aberto: boolean) => gestor.patch(`/workspaces/${slug}/curriculos/config/`, { site_enabled: aberto });

  it("the public page opens without login", async () => {
    const res = await fetch(`${TEST_API_BASE_URL}/trabalhe-conosco?workspace=${slug}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain("Work with us");
  });

  it("off by default: the page says it is closed and the application is refused", async () => {
    const config = await (await fetch(`${TEST_API_BASE_URL}/trabalhe-conosco/api/config?workspace=${slug}`)).json();
    expect(config).toMatchObject({ aberto: false });

    const res = await inscrever(slug, dadosDaAna);
    expect(res.status).toBe(403);
    expect(((await res.json()) as any).detail).toBe("Applications are closed at the moment.");
    expect(await prisma.curriculo.count({ where: { workspaceId: wsId } })).toBe(0);
  });

  it("whoever lacks the action cannot turn the switch on", async () => {
    expect((await membro.patch(`/workspaces/${slug}/curriculos/config/`, { site_enabled: true })).status).toBe(403);
  });

  it("when on, the application stores the résumé with source site and the LGPD consent", async () => {
    expect(await (await ligar(true)).json()).toMatchObject({ site_enabled: true, retention_days: 365 });

    const res = await inscrever(slug, dadosDaAna);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ detail: "Résumé received. Thank you for your interest." });

    const salvo = await prisma.curriculo.findFirstOrThrow({ where: { workspaceId: wsId } });
    expect(salvo).toMatchObject({
      name: "Ana Souza",
      email: "ana@exemplo.com",
      city: "Campo Grande",
      position: "Programadora",
      source: "site",
      fileName: "curriculo da ana.pdf",
    });
    expect(salvo.consentAt).not.toBeNull();
  });

  it("the internal screen shows the résumé source", async () => {
    const lista = (await (await gestor.get(`/workspaces/${slug}/curriculos/`)).json()) as any;
    expect(lista.results[0]).toMatchObject({ name: "Ana Souza", source: "site", email: "ana@exemplo.com" });
  });

  it("a required field comes back on the field itself", async () => {
    const res = await inscrever(slug, { ...dadosDaAna, email: "" }, pdf(), "203.0.113.11");
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).errors).toEqual([{ path: "email", message: "Enter a valid email." }]);
  });

  it("a file that is not a PDF is refused", async () => {
    const res = await inscrever(slug, dadosDaAna, pdf("MZ isto é um executável"), "203.0.113.12");
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).errors).toEqual([
      { path: "file", message: "The uploaded file is not a PDF. Send the résumé as a PDF." },
    ]);
  });

  it("a bot that fills the honeypot field gets the same response, and nothing is stored", async () => {
    const antes = await prisma.curriculo.count({ where: { workspaceId: wsId } });
    const res = await inscrever(slug, { ...dadosDaAna, sobrenome: "spam" }, pdf(), "203.0.113.13");
    expect(res.status).toBe(201);
    expect(await prisma.curriculo.count({ where: { workspaceId: wsId } })).toBe(antes);
  });

  it("the same IP cannot send in a burst", async () => {
    const ip = "203.0.113.99";
    const respostas: number[] = [];
    for (const _ of Array.from({ length: 7 })) {
      // In a burst on purpose: the limiter is per IP, and the order matters.
      // oxlint-disable-next-line no-await-in-loop
      respostas.push((await inscrever(slug, dadosDaAna, pdf(), ip)).status);
    }
    expect(respostas).toContain(429);
  });
});
