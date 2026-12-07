/**
 * Screen rules for bulk messaging: status labels, filters sent to the
 * API, message form, filter description and progress. Pure.
 * Run with `bun test core/components/chat/disparo`.
 */
import { describe, expect, it } from "bun:test";
import {
  ABAS_DO_DISPARO,
  buildFiltrosDoEnvio,
  buildFormDaMensagem,
  describeFiltros,
  getProgresso,
  isImagem,
  statusDoItemLabel,
  statusDoEnvioLabel,
} from "@/components/chat/disparo/disparo-helpers";

describe("tabs", () => {
  it("are the five of the screen, in order", () => {
    expect(ABAS_DO_DISPARO.map((a) => a.label)).toEqual([
      "Mensagens",
      "Send",
      "History",
      "Z-API queue",
      "Settings",
    ]);
  });
});

describe("labels", () => {
  it("phone and sending status in English", () => {
    expect(statusDoItemLabel("enviado")).toBe("Sent");
    expect(statusDoItemLabel("falhou")).toBe("Failed");
    expect(statusDoItemLabel("pendente")).toBe("Queued");
    expect(statusDoItemLabel("xyz")).toBe("xyz");
    expect(statusDoEnvioLabel("em_andamento")).toBe("Sending");
    expect(statusDoEnvioLabel("concluida")).toBe("Completed");
    expect(statusDoEnvioLabel("cancelada")).toBe("Canceled");
  });
});

describe("buildFiltrosDoEnvio", () => {
  it("only sends the chosen filter", () => {
    expect(buildFiltrosDoEnvio({ entityType: null, entityId: "", projectId: "", contactTypeIds: [] })).toEqual({});
    expect(
      buildFiltrosDoEnvio({ entityType: 0, entityId: "e1", projectId: "p1", contactTypeIds: ["t1", "t2"] })
    ).toEqual({
      entity_type: 0,
      entity_id: "e1",
      project_id: "p1",
      contact_type_ids: ["t1", "t2"],
    });
  });
});

describe("buildFormDaMensagem", () => {
  it("carries title, text and file", () => {
    const arquivo = new File(["x"], "a.png", { type: "image/png" });
    const form = buildFormDaMensagem({ titulo: "Aviso", texto: "Oi", arquivo, removerArquivo: false });
    expect(form.get("titulo")).toBe("Aviso");
    expect(form.get("texto")).toBe("Oi");
    expect((form.get("arquivo") as File).name).toBe("a.png");
    expect(form.get("remover_arquivo")).toBeNull();
  });

  it("asks to remove the file only when there is no other", () => {
    const form = buildFormDaMensagem({ titulo: "Aviso", texto: "", arquivo: null, removerArquivo: true });
    expect(form.get("remover_arquivo")).toBe("true");
    expect(form.get("arquivo")).toBeNull();
  });
});

describe("describeFiltros", () => {
  const nomes = {
    tipos: { 1: "Câmara" },
    entidades: { e1: "Prefeitura de Campo Grande" },
    sistemas: { p1: "SIART" },
    tiposDeContato: { t1: "Prefeito", t2: "Contador" },
  };

  it("without a filter, it is everyone", () => {
    expect(describeFiltros({}, nomes)).toBe("All responsible people");
  });

  it("joins type, entity and system", () => {
    expect(describeFiltros({ entity_type: 1, entity_id: "e1", project_id: "p1" }, nomes)).toBe(
      "Câmara · Prefeitura de Campo Grande · SIART"
    );
  });

  it("lists the chosen contact types", () => {
    expect(describeFiltros({ contact_type_ids: ["t1", "t2"] }, nomes)).toBe("Prefeito, Contador");
  });
});

describe("progress and file", () => {
  it("percentage of what has been attempted", () => {
    expect(getProgresso({ total: 4, pendente: 1, processando: 0, enviado: 2, falhou: 1, cancelado: 0 })).toBe(75);
    expect(getProgresso({ total: 0, pendente: 0, processando: 0, enviado: 0, falhou: 0, cancelado: 0 })).toBe(100);
  });

  it("recognizes an image by its type", () => {
    expect(isImagem("image/png")).toBe(true);
    expect(isImagem("application/pdf")).toBe(false);
    expect(isImagem(null)).toBe(false);
  });
});
