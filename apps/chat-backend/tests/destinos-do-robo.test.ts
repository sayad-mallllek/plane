/**
 * Destinations of the "action" step: ombudsman, résumé and change of the
 * owner's email. The internal api-ts API client and the file reading are
 * doubles; no database and no server.
 */
import { describe, expect, it, mock } from "bun:test";
import { createApiTsClient } from "@/bot/acao/api-ts";
import { createDestinos, type DestinosDeps } from "@/bot/acao/destinos";
import type { ContextoDoDestino } from "@/bot/acao/tipos";

const sessao = {
  id: "11111111-1111-4111-8111-111111111111",
  workspaceId: "quality",
  protocol: "20260922-0001",
  clientName: "Maria",
  clientPhone: "5567999990000",
  entityContactId: null as string | null,
};

const ctx = (over: Partial<ContextoDoDestino> = {}): ContextoDoDestino => ({
  sessao,
  params: {},
  respostas: {},
  arquivos: {},
  ...over,
});

const makeDestinos = (resposta: { status: number; body: unknown } = { status: 201, body: {} }) => {
  const api = {
    postJson: mock(async () => resposta),
    postForm: mock(async () => resposta),
  };
  const readArquivo = mock(async () => new Blob(["%PDF-1.7"], { type: "application/pdf" }));
  const deps: DestinosDeps = { api, readArquivo };
  return { destinos: createDestinos(deps), api, readArquivo };
};

describe("ombudsman", () => {
  it("validates the CNPJ when answering and registers with the step type", async () => {
    const { destinos, api } = makeDestinos();
    const cnpj = destinos.ouvidoria.campos.find((c) => c.key === "cnpj")!;
    expect(cnpj.validate!({ texto: "123", arquivo: null })).toBe("Enter the CNPJ with 14 digits.");
    expect(cnpj.validate!({ texto: "12.345.678/0001-90", arquivo: null })).toBeNull();

    const r = await destinos.ouvidoria.run(
      ctx({ params: { tipo: "reclamacao" }, respostas: { cnpj: "12345678000190", nome: "Maria", mensagem: "Caiu." } })
    );
    expect(r).toEqual({ kind: "ok", message: "Your complaint has been registered. Thank you for contacting us." });
    expect((api.postJson as any).mock.calls[0]).toEqual([
      "quality",
      "/ouvidoria/",
      {
        kind: "reclamacao",
        cnpj: "12345678000190",
        name: "Maria",
        message: "Caiu.",
        phone: "5567999990000",
        chat_session_id: sessao.id,
        protocol: "20260922-0001",
      },
    ]);
  });

  it("without a type in the step, registers as a suggestion", async () => {
    const { destinos, api } = makeDestinos();
    await destinos.ouvidoria.run(ctx({ respostas: { cnpj: "1", nome: "a", mensagem: "b" } }));
    expect((api.postJson as any).mock.calls[0][2].kind).toBe("sugestao");
  });

  it("CNPJ rejected by the API returns to the cnpj field", async () => {
    const { destinos } = makeDestinos({
      status: 400,
      body: { errors: [{ path: "cnpj", message: "CNPJ não encontrado. Confira os números e envie de novo." }] },
    });
    expect(await destinos.ouvidoria.run(ctx({ respostas: { cnpj: "1", nome: "a", mensagem: "b" } }))).toEqual({
      kind: "campo",
      campo: "cnpj",
      message: "CNPJ não encontrado. Confira os números e envie de novo.",
    });
  });

  it("API down: fails with a short message", async () => {
    const { destinos } = makeDestinos({ status: 0, body: null });
    expect(await destinos.ouvidoria.run(ctx({ respostas: { cnpj: "1", nome: "a", mensagem: "b" } }))).toEqual({
      kind: "falha",
      message: "We could not register it right now. Please try again later.",
    });
  });
});

describe("résumé", () => {
  it("accepts only PDF and sends the file with name and position", async () => {
    const { destinos, api, readArquivo } = makeDestinos();
    const arquivo = destinos.curriculo.campos.find((c) => c.kind === "file")!;
    expect(arquivo.validate!({ texto: "", arquivo: null })).toBe(
      "The file sent is not a PDF. Please send the résumé as a PDF."
    );
    expect(
      arquivo.validate!({ texto: "", arquivo: { messageId: "m", mime: "image/png", name: "a.png" } })
    ).not.toBeNull();

    const r = await destinos.curriculo.run(
      ctx({
        respostas: { nome: "Ana", vaga: "Programador" },
        arquivos: { arquivo: { messageId: "m1", mime: "application/pdf", name: "cv.pdf" } },
      })
    );
    expect(r.kind).toBe("ok");
    expect((readArquivo as any).mock.calls[0][0]).toBe("m1");
    const [slug, caminho, form] = (api.postForm as any).mock.calls[0];
    expect([slug, caminho]).toEqual(["quality", "/curriculos/"]);
    expect(form.get("name")).toBe("Ana");
    expect(form.get("position")).toBe("Programador");
    expect(form.get("phone")).toBe("5567999990000");
    expect((form.get("file") as File).name).toBe("cv.pdf");
  });

  it("file that cannot be downloaded: asks again", async () => {
    const { destinos, readArquivo } = makeDestinos();
    readArquivo.mockImplementation(async () => null as any);
    const r = await destinos.curriculo.run(
      ctx({
        respostas: { nome: "Ana", vaga: "X" },
        arquivos: { arquivo: { messageId: "m1", mime: "application/pdf", name: "cv.pdf" } },
      })
    );
    expect(r).toEqual({
      kind: "campo",
      campo: "arquivo",
      message: "We could not open the file. Please send the PDF again.",
    });
  });
});

describe("owner email", () => {
  it("without an identified owner: warns and does not ask", () => {
    const { destinos } = makeDestinos();
    expect(destinos.responsavel_email.readImpedimento!(sessao)).toBe(
      "You do not have a registration with us yet. Ask the agent to register your name, email and entity."
    );
    expect(destinos.responsavel_email.readImpedimento!({ ...sessao, entityContactId: "c1" })).toBeNull();
  });

  it("validates the email and saves via api-ts", async () => {
    const { destinos, api } = makeDestinos({ status: 200, body: { email: "novo@pref.gov.br" } });
    const email = destinos.responsavel_email.campos[0]!;
    expect(email.validate!({ texto: "fulano@", arquivo: null })).toBe("Invalid email. Please check and send again.");
    const r = await destinos.responsavel_email.run(
      ctx({ sessao: { ...sessao, entityContactId: "c1" }, respostas: { email: "Novo@Pref.gov.br" } })
    );
    expect(r).toEqual({ kind: "ok", message: "Email updated to novo@pref.gov.br." });
    expect((api.postJson as any).mock.calls[0]).toEqual([
      "quality",
      "/responsavel-email/",
      { contact_id: "c1", email: "Novo@Pref.gov.br", session_id: sessao.id },
    ]);
  });
});

describe("createApiTsClient", () => {
  it("sends the service token and returns status and body; network down becomes status 0", async () => {
    const chamadas: Request[] = [];
    const cliente = createApiTsClient({
      baseUrl: "http://api-ts:8001",
      token: "segredo",
      fetch: (async (url: string, init: RequestInit) => {
        chamadas.push(new Request(url, init));
        return Response.json({ ok: true }, { status: 201 });
      }) as unknown as typeof fetch,
    });
    expect(await cliente.postJson("quality", "/ouvidoria/", { a: 1 })).toEqual({ status: 201, body: { ok: true } });
    expect(chamadas[0]!.url).toBe("http://api-ts:8001/api/internal/chat/workspaces/quality/ouvidoria/");
    expect(chamadas[0]!.headers.get("X-Service-Token")).toBe("segredo");

    const fora = createApiTsClient({
      baseUrl: "http://x",
      token: "t",
      fetch: (async () => {
        throw new Error("ECONNREFUSED");
      }) as unknown as typeof fetch,
    });
    expect(await fora.postJson("quality", "/ouvidoria/", {})).toEqual({ status: 0, body: null });
  });
});
