/**
 * Generic "action" step of the bot flow: collects the fields the destination asks for
 * (skipping what is already known), validates each answer, calls the destination and handles the
 * result (success, field rejected by the API, failure). Destinations, sending and
 * state persistence are test doubles; no database and no server.
 */
import { describe, expect, it, mock } from "bun:test";
import { createAcaoRunner, type AcaoDeps } from "@/bot/acao/executar";
import type { Destino, ResultadoDoDestino } from "@/bot/acao/tipos";

const sessao = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  workspaceId: "quality",
  protocol: "20260922-0001",
  clientName: "Maria",
  clientPhone: "5567999990000",
  entityContactId: null,
  ...over,
});

const destinoDeTeste = (run: Destino["run"], over: Partial<Destino> = {}): Destino => ({
  key: "teste",
  label: "Teste",
  params: [],
  campos: [
    { key: "nome", label: "Name", prompt: "What is your name?", kind: "text", prefill: (s) => s.clientName ?? null },
    {
      key: "cnpj",
      label: "CNPJ",
      prompt: "Enter the CNPJ.",
      kind: "text",
      validate: ({ texto }) => (texto.replace(/\D/g, "").length === 14 ? null : "Enter the CNPJ with 14 digits."),
    },
    { key: "mensagem", label: "Message", prompt: "Write the message.", kind: "text" },
  ],
  run,
  ...over,
});

const makeRunner = (destino: Destino, over: Partial<AcaoDeps> = {}) => {
  const enviadas: string[] = [];
  const estados: Array<Record<string, unknown>> = [];
  const deps: AcaoDeps = {
    destinos: { [destino.key]: destino },
    send: mock(async (_s, texto: string) => {
      enviadas.push(texto);
    }),
    saveEstado: mock(async (_s, _flowId, estado) => {
      estados.push(estado);
    }),
    findArquivo: mock(async () => null),
    ...over,
  };
  return { runner: createAcaoRunner(deps), enviadas, estados, deps };
};

const flow = { id: "f1" };
const step = { type: "action" as const, destino: "teste", params: { tipo: "reclamacao" } };
const ok = (message: string): ResultadoDoDestino => ({ kind: "ok", message });

describe("start", () => {
  it("skips what is already known and asks the first missing field", async () => {
    const { runner, enviadas, estados } = makeRunner(destinoDeTeste(async () => ok("feito")));
    const r = await runner.start({ session: sessao(), flow, index: 2, state: {}, step });
    expect(r.status).toBe("esperando");
    expect(enviadas).toEqual(["Enter the CNPJ."]);
    expect(estados.at(-1)).toMatchObject({ nome: "Maria", __step: 2, __acao: "cnpj" });
  });

  it("uses the prompt configured on the step when present", async () => {
    const { runner, enviadas } = makeRunner(destinoDeTeste(async () => ok("feito")));
    await runner.start({
      session: sessao(),
      flow,
      index: 0,
      state: {},
      step: { ...step, prompts: { cnpj: "City hall CNPJ, numbers only:" } },
    });
    expect(enviadas).toEqual(["City hall CNPJ, numbers only:"]);
  });

  it("a destination that does not exist does not block the flow", async () => {
    const { runner, enviadas } = makeRunner(destinoDeTeste(async () => ok("x")));
    const r = await runner.start({ session: sessao(), flow, index: 0, state: {}, step: { ...step, destino: "sumiu" } });
    expect(r.status).toBe("concluida");
    expect(enviadas).toEqual([]);
  });

  it("destination blocker: warns and moves on without asking anything", async () => {
    const destino = destinoDeTeste(async () => ok("x"), {
      readImpedimento: () => "You do not have a registration with us yet.",
    });
    const { runner, enviadas } = makeRunner(destino);
    const r = await runner.start({ session: sessao(), flow, index: 0, state: {}, step });
    expect(r.status).toBe("concluida");
    expect(enviadas).toEqual(["You do not have a registration with us yet."]);
  });
});

describe("answer", () => {
  const esperandoCnpj = { nome: "Maria", __step: 2, __acao: "cnpj" };

  it("invalid answer: explains and asks again", async () => {
    const { runner, enviadas } = makeRunner(destinoDeTeste(async () => ok("x")));
    const r = await runner.answer({ session: sessao(), flow, state: esperandoCnpj, step }, "123");
    expect(r.status).toBe("esperando");
    expect(enviadas).toEqual(["Enter the CNPJ with 14 digits.", "Enter the CNPJ."]);
  });

  it("with everything answered, calls the destination with the answers and the step params", async () => {
    const run = mock(async () => ok("Your complaint has been registered."));
    const { runner, enviadas, estados } = makeRunner(destinoDeTeste(run));
    await runner.answer({ session: sessao(), flow, state: esperandoCnpj, step }, "12.345.678/0001-90");
    const r = await runner.answer({ session: sessao(), flow, state: estados.at(-1)!, step }, "O sistema caiu.");
    expect(r.status).toBe("concluida");
    expect((run as any).mock.calls[0][0]).toMatchObject({
      params: { tipo: "reclamacao" },
      respostas: { nome: "Maria", cnpj: "12.345.678/0001-90", mensagem: "O sistema caiu." },
    });
    expect(enviadas.at(-1)).toBe("Your complaint has been registered.");
    expect(r.state.__acao).toBeUndefined();
  });

  it("field rejected by the destination: clears the answer and asks again", async () => {
    const run = mock(
      async (): Promise<ResultadoDoDestino> => ({
        kind: "campo",
        campo: "cnpj",
        message: "CNPJ not found. Check the numbers and send again.",
      })
    );
    const { runner, enviadas } = makeRunner(destinoDeTeste(run));
    const r = await runner.answer(
      {
        session: sessao(),
        flow,
        state: { nome: "Maria", cnpj: "12345678000190", __step: 2, __acao: "mensagem" },
        step,
      },
      "Texto"
    );
    expect(r.status).toBe("esperando");
    expect(r.state.cnpj).toBeUndefined();
    expect(r.state.__acao).toBe("cnpj");
    expect(enviadas).toEqual(["CNPJ not found. Check the numbers and send again.", "Enter the CNPJ."]);
  });

  it("destination failure (API down): warns and continues the flow", async () => {
    const { runner, enviadas } = makeRunner(
      destinoDeTeste(async () => ({
        kind: "falha",
        message: "We could not register it right now. Please try again later.",
      }))
    );
    const r = await runner.answer(
      {
        session: sessao(),
        flow,
        state: { nome: "Maria", cnpj: "12345678000190", __step: 2, __acao: "mensagem" },
        step,
      },
      "Texto"
    );
    expect(r.status).toBe("concluida");
    expect(enviadas).toEqual(["We could not register it right now. Please try again later."]);
  });

  it("file field keeps the message with the file; without a file, explains", async () => {
    const destino = destinoDeTeste(async () => ok("Résumé received."), {
      campos: [
        {
          key: "arquivo",
          label: "Résumé",
          prompt: "Send the résumé as a PDF.",
          kind: "file",
          validate: ({ arquivo }) =>
            arquivo?.mime === "application/pdf" ? null : "The file sent is not a PDF. Please send the résumé as a PDF.",
        },
      ],
    });
    const semArquivo = makeRunner(destino);
    const r1 = await semArquivo.runner.answer(
      { session: sessao(), flow, state: { __step: 0, __acao: "arquivo" }, step },
      ""
    );
    expect(r1.status).toBe("esperando");
    expect(semArquivo.enviadas[0]).toBe("The file sent is not a PDF. Please send the résumé as a PDF.");

    const run = mock(async () => ok("Résumé received."));
    const comArquivo = makeRunner(
      { ...destino, run },
      { findArquivo: mock(async () => ({ messageId: "m9", mime: "application/pdf", name: "cv.pdf" })) }
    );
    const r2 = await comArquivo.runner.answer(
      { session: sessao(), flow, state: { __step: 0, __acao: "arquivo" }, step },
      ""
    );
    expect(r2.status).toBe("concluida");
    expect((run as any).mock.calls[0][0].arquivos).toEqual({
      arquivo: { messageId: "m9", mime: "application/pdf", name: "cv.pdf" },
    });
  });
});
