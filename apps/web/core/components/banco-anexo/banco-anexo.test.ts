/**
 * Database attached in the text: what the block shows, what is saved and the wait
 * for the file to be prepared on the backup server (the link is created on each click).
 * Run with `bun test core/components/banco-anexo`.
 */
import { describe, expect, it, mock } from "bun:test";
import { buildAttrsDoBanco, readRotuloDoBanco, waitPreparacao } from "@/components/banco-anexo/banco-anexo";

describe("buildAttrsDoBanco", () => {
  it("stores the backup number and what identifies the file", () => {
    expect(
      buildAttrsDoBanco(
        { id: "123", file_name: "siart.zip", received_at: "2026-11-18T13:00:00Z" },
        { entidade: "CAMARA DE ANGELICA", sistema: "SIART" }
      )
    ).toEqual({
      envio: "123",
      nome: "siart.zip",
      entidade: "CAMARA DE ANGELICA",
      sistema: "SIART",
      recebidoEm: "2026-11-18T13:00:00Z",
    });
  });
});

describe("readRotuloDoBanco", () => {
  it("name, entity, system and the upload day", () => {
    expect(
      readRotuloDoBanco({
        envio: "1",
        nome: "siart.zip",
        entidade: "CAMARA",
        sistema: "SIART",
        recebidoEm: "2026-11-18T13:00:00Z",
      })
    ).toBe("siart.zip · CAMARA · SIART · 11/18/2026");
  });

  it("without the data, shows what there is", () => {
    expect(readRotuloDoBanco({ envio: "9", nome: null, entidade: null, sistema: null, recebidoEm: null })).toBe(
      "Database 9"
    );
  });
});

describe("waitPreparacao", () => {
  const semEspera = async () => undefined;

  it("polls until ready and returns the URL", async () => {
    const respostas = [
      { id: "p1", estado: "preparando", url: null, mensagem: null },
      { id: "p1", estado: "pronto", url: "https://bkp/x.zip", mensagem: null },
    ];
    const ler = mock(async () => respostas.shift()!);
    expect(await waitPreparacao({ id: "p1", estado: "preparando", url: null, mensagem: null }, ler, semEspera)).toBe(
      "https://bkp/x.zip"
    );
    expect(ler).toHaveBeenCalledTimes(2);
  });

  it("preparation error becomes the server message", async () => {
    const ler = async () => ({ id: "p1", estado: "erro", url: null, mensagem: "O arquivo não está mais no servidor." });
    await expect(
      waitPreparacao({ id: "p1", estado: "preparando", url: null, mensagem: null }, ler, semEspera)
    ).rejects.toThrow("O arquivo não está mais no servidor.");
  });

  it("already ready on the first response: does not poll again", async () => {
    const ler = mock(async () => ({ id: "p1", estado: "pronto", url: "u", mensagem: null }));
    expect(await waitPreparacao({ id: "p1", estado: "pronto", url: "u", mensagem: null }, ler, semEspera)).toBe("u");
    expect(ler).not.toHaveBeenCalled();
  });
});
