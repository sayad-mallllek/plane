/**
 * Pure functions of the SAC file migration (scripts/migrate-sac-files.ts).
 * They decide the name, mime, and storage key of each migrated attachment — an error
 * here means a file served with the wrong type or overwritten by another.
 */

import { describe, expect, test } from "bun:test";
import { assetKeyFor, fileNameFor, mimeFor } from "../../scripts/migrate-sac-files";

describe("fileNameFor", () => {
  test("extracts the file name from the legacy path", () => {
    expect(fileNameFor("arquivos_usuarios/2026/05/458325/Relatorio_(4).pdf")).toBe("Relatorio_(4).pdf");
    expect(fileNameFor("arquivos_disco/2025/12/LGPD.pdf")).toBe("LGPD.pdf");
  });

  test("tolerates extra slashes and an empty path", () => {
    expect(fileNameFor("/pasta//sub/foto.png")).toBe("foto.png");
    expect(fileNameFor("")).toBe("arquivo");
  });
});

describe("mimeFor", () => {
  test("resolves the common types of the legacy collection", () => {
    expect(mimeFor("captura.png")).toBe("image/png");
    expect(mimeFor("planilha.xlsx")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(mimeFor("relatorio.PDF")).toBe("application/pdf");
    expect(mimeFor("gravacao.mkv")).toBe("video/x-matroska");
  });

  test("falls back to the generic type when the extension is unknown or missing", () => {
    expect(mimeFor("dump.bkp")).toBe("application/octet-stream");
    expect(mimeFor("arquivo_sem_extensao")).toBe("application/octet-stream");
  });
});

describe("assetKeyFor", () => {
  test("generates a deterministic key by scope, owner, and legacy id", () => {
    const key = assetKeyFor("issues", "11111111-1111-1111-1111-111111111111", 458325, "arquivos_usuarios/2026/05/x/nota.pdf");
    expect(key).toBe("issues/11111111-1111-1111-1111-111111111111/legacy/458325-nota.pdf");
    // Reprocessing produces the same key (does not duplicate the object in storage).
    expect(assetKeyFor("issues", "11111111-1111-1111-1111-111111111111", 458325, "arquivos_usuarios/2026/05/x/nota.pdf")).toBe(key);
  });

  test("neutralizes problematic characters in the file name", () => {
    const key = assetKeyFor("disco", "ws-1", 7, "arquivos_disco/2025/Política de Privacidade (LGPD).pdf");
    expect(key).toBe("disco/ws-1/legacy/7-Pol_tica_de_Privacidade__LGPD_.pdf");
    expect(key).not.toContain(" ");
  });

  test("the same origin in different scopes does not collide", () => {
    expect(assetKeyFor("issues", "a", 1, "x/y.pdf")).not.toBe(assetKeyFor("visits", "a", 1, "x/y.pdf"));
  });
});
