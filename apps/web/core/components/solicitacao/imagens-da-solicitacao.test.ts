/**
 * Image pasted into the request modal. The editor keeps the `uploadFile` from the
 * FIRST render (it is only recreated when `editable` changes), when the system
 * is still empty: the upload failed silently forever, even after choosing the
 * system. The functions read the system at upload time.
 * Run with `bun test core/components/solicitacao`.
 */
import { describe, expect, it, mock } from "bun:test";
import { buildImagensDaSolicitacao } from "@/components/solicitacao/imagens-da-solicitacao";

const montar = (sistemaInicial: string) => {
  let sistema = sistemaInicial;
  const guardados: string[] = [];
  const upload = mock(async ({ projectId }: { projectId: string }) => ({ asset_id: `img-${projectId}` }));
  const duplicate = mock(async ({ projectId }: { projectId: string }) => ({ asset_id: `dup-${projectId}` }));
  const onSemSistema = mock(() => undefined);
  const imagens = buildImagensDaSolicitacao({
    workspaceSlug: "quality",
    readProjectId: () => sistema,
    upload,
    duplicate,
    keepAsset: (id) => guardados.push(id),
    onSemSistema,
  });
  return { imagens, guardados, upload, onSemSistema, escolher: (novo: string) => (sistema = novo) };
};

describe("buildImagensDaSolicitacao", () => {
  it("uses the system chosen AFTER the functions are created", async () => {
    const { imagens, guardados, escolher } = montar("");
    escolher("p1");
    expect(await imagens.uploadImagem("bloco", new File(["x"], "a.png"))).toBe("img-p1");
    expect(guardados).toEqual(["img-p1"]);
  });

  it("duplicating also reads the current system", async () => {
    const { imagens, escolher } = montar("");
    escolher("p2");
    expect(await imagens.duplicateImagem("a1")).toBe("dup-p2");
  });

  it("without a system, warns on screen and uploads nothing", async () => {
    const { imagens, upload, onSemSistema } = montar("");
    await expect(imagens.uploadImagem("bloco", new File(["x"], "a.png"))).rejects.toThrow(
      "Choose the system before attaching an image or file."
    );
    expect(onSemSistema).toHaveBeenCalledWith("Choose the system before attaching an image or file.");
    expect(upload).not.toHaveBeenCalled();
  });
});
