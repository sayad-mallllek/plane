/**
 * The developers page shows permissions and limits from the SDK's
 * `referencia.json` (generated from packages/widget-sdk/src/contrato.ts).
 * This test fails when server validation changes and the documentation does not.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ENVIOS_POR_MINUTO } from "@modules/widget/widget.rules";
import { PAGINA_DO_GATEWAY } from "@utils/sdk-gateway-data";
import { validateManifest, VALID_PERMISSIONS } from "@utils/widget-manifest";
import { LIMITES_DO_PACOTE } from "@utils/widget-zip";

const REFERENCIA = path.resolve(import.meta.dir, "../../../../packages/widget-sdk/referencia.json");
const referencia = JSON.parse(readFileSync(REFERENCIA, "utf8")) as {
  permissoes: Array<{ chave: string }>;
  limites: Array<{ nome: string; valor: number | string }>;
};
const limite = (nome: string) => referencia.limites.find((l) => l.nome === nome)?.valor;

describe("widget SDK contract x server validation", () => {
  it("the documented permissions are the ones accepted in the manifest", () => {
    expect(referencia.permissoes.map((p) => p.chave).toSorted()).toEqual([...VALID_PERMISSIONS].toSorted());
  });

  it("the maximum zip and bundle sizes are the server's", () => {
    expect(limite("zipMaxBytes")).toBe(LIMITES_DO_PACOTE.zipMaxBytes);
    expect(limite("bundleMaxBytes")).toBe(LIMITES_DO_PACOTE.bundleMaxBytes);
  });

  it("the title is cut at the documented size", () => {
    const manifesto = validateManifest({
      name: "x",
      version: "1.0.0",
      author: "y",
      entry: "widget.js",
      title: "t".repeat(500),
    });
    expect(manifesto.title?.length).toBe(Number(limite("titleMaxLength")));
  });

  it("the documented version format is the one validated", () => {
    expect(() => validateManifest({ name: "x", version: "1.0", author: "y", entry: "w.js" })).toThrow();
    expect(new RegExp(String(limite("versionPattern"))).test("1.0")).toBe(false);
    expect(new RegExp(String(limite("versionPattern"))).test("10.2.33")).toBe(true);
  });

  it("uploads per minute and gateway pagination match the reference", () => {
    expect(limite("uploadsPerMinute")).toBe(ENVIOS_POR_MINUTO);
    expect(limite("pageSizeDefault")).toBe(PAGINA_DO_GATEWAY.padrao);
    expect(limite("pageSizeMax")).toBe(PAGINA_DO_GATEWAY.maximo);
  });
});
