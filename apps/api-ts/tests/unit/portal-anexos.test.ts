/**
 * The check of the file arriving from the portal.
 *
 * Upload from outsiders, without a Plane account: what the browser says about the
 * file is a guess, not proof. That is why the extension, the informed type and the
 * first bytes must tell the SAME story — and only the three together
 * release the file.
 */
import { describe, expect, it } from "bun:test";
import { conferirArquivo, LIMITES_DE_ANEXO, nomeSeguro } from "@modules/portal/anexos";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MP4 = Uint8Array.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const EXE = Uint8Array.from([0x4d, 0x5a, 0x90, 0x00]);

const arquivo = (extra: Partial<Parameters<typeof conferirArquivo>[0]>) =>
  conferirArquivo({ nome: "tela.png", tipoInformado: "image/png", tamanho: 1024, inicio: PNG, ...extra });

describe("conferirArquivo", () => {
  it("accepts image, video and PDF — what the client actually sends", () => {
    expect(arquivo({})).toMatchObject({ aceito: true, tipo: "image/png", familia: "imagem" });
    expect(arquivo({ nome: "gravacao.mp4", tipoInformado: "video/mp4", inicio: MP4 })).toMatchObject({
      aceito: true,
      tipo: "video/mp4",
      familia: "video",
    });
    expect(arquivo({ nome: "oficio.pdf", tipoInformado: "application/pdf", inicio: PDF })).toMatchObject({
      aceito: true,
      tipo: "application/pdf",
    });
  });

  it("rejects executable, SVG and HTML", () => {
    expect(arquivo({ nome: "virus.exe", tipoInformado: "application/x-msdownload", inicio: EXE })).toMatchObject({
      aceito: false,
      situacao: 415,
    });
    expect(arquivo({ nome: "desenho.svg", tipoInformado: "image/svg+xml", inicio: PNG })).toMatchObject({
      aceito: false,
      situacao: 415,
    });
    expect(arquivo({ nome: "pagina.html", tipoInformado: "text/html", inicio: PNG })).toMatchObject({
      aceito: false,
      situacao: 415,
    });
  });

  it("rejects when the bytes contradict the extension", () => {
    expect(arquivo({ nome: "disfarcado.png", tipoInformado: "image/png", inicio: EXE })).toMatchObject({
      aceito: false,
      situacao: 415,
    });
  });

  it("ignores the informed type when it conflicts with the extension", () => {
    // The browser sends `application/octet-stream` whenever it does not recognize the
    // file; the extension and the bytes decide, and the stored type is ours.
    expect(arquivo({ tipoInformado: "application/octet-stream" })).toMatchObject({ aceito: true, tipo: "image/png" });
    expect(arquivo({ tipoInformado: "text/html" })).toMatchObject({ aceito: false, situacao: 415 });
  });

  it("rejects an empty file", () => {
    expect(arquivo({ tamanho: 0 })).toMatchObject({ aceito: false, situacao: 400 });
  });

  it("enforces the 25 MB cap for image and document", () => {
    expect(arquivo({ tamanho: LIMITES_DE_ANEXO.tamanho.padrao })).toMatchObject({ aceito: true });
    expect(arquivo({ tamanho: LIMITES_DE_ANEXO.tamanho.padrao + 1 })).toMatchObject({ aceito: false, situacao: 413 });
  });

  it("enforces the 100 MB cap for video", () => {
    const video = { nome: "gravacao.mp4", tipoInformado: "video/mp4", inicio: MP4 };
    expect(arquivo({ ...video, tamanho: LIMITES_DE_ANEXO.tamanho.video })).toMatchObject({ aceito: true });
    expect(arquivo({ ...video, tamanho: LIMITES_DE_ANEXO.tamanho.video + 1 })).toMatchObject({
      aceito: false,
      situacao: 413,
    });
  });
});

describe("nomeSeguro", () => {
  it("discards the path and keeps only the file name", () => {
    expect(nomeSeguro("C:\\Users\\ana\\Desktop\\tela.png")).toBe("tela.png");
    expect(nomeSeguro("../../etc/passwd.txt")).toBe("passwd.txt");
  });

  it("preserves accents, which are normal in Brazilian file names", () => {
    expect(nomeSeguro("ofício nº 12.pdf")).toBe("ofício nº 12.pdf");
  });

  it("strips control characters and line breaks", () => {
    expect(nomeSeguro("tela\n\r\u0000.png")).toBe("tela.png");
  });

  it("gives a name when nothing is left", () => {
    expect(nomeSeguro("")).toBe("arquivo");
    expect(nomeSeguro("   ")).toBe("arquivo");
  });
});
