/**
 * Image or file (video, PDF) pasted, dropped or chosen in the request modal: uploaded as a file of the chosen
 * system, same as the ticket modal; the link to the ticket comes after it is
 * created.
 *
 * The system is read AT UPLOAD TIME (`readProjectId`), never captured: the
 * editor keeps the functions from the first render, when the system was still
 * empty, and the upload failed silently even with a system chosen.
 */
import { EFileAssetType } from "@plane/types";
import type { IEditorAssetStore } from "@/store/editor/asset.store";

export const ESCOLHA_O_SISTEMA_ANTES = "Choose the system before attaching an image or file.";

type TDependencias = {
  workspaceSlug: string;
  readProjectId: () => string;
  upload: IEditorAssetStore["uploadEditorAsset"];
  duplicate: IEditorAssetStore["duplicateEditorAsset"];
  keepAsset: (assetId: string) => void;
  /** Shows the notice on screen: the editor swallows the upload error. */
  onSemSistema: (mensagem: string) => void;
};

export const buildImagensDaSolicitacao = (deps: TDependencias) => {
  const requireSistema = (): string => {
    const projectId = deps.readProjectId();
    if (projectId) return projectId;
    deps.onSemSistema(ESCOLHA_O_SISTEMA_ANTES);
    throw new Error(ESCOLHA_O_SISTEMA_ANTES);
  };

  const uploadImagem = async (blockId: string, file: File): Promise<string> => {
    const projectId = requireSistema();
    const { asset_id } = await deps.upload({
      blockId,
      data: { entity_identifier: "", entity_type: EFileAssetType.ISSUE_DESCRIPTION },
      file,
      projectId,
      workspaceSlug: deps.workspaceSlug,
    });
    deps.keepAsset(asset_id);
    return asset_id;
  };

  const duplicateImagem = async (assetId: string): Promise<string> => {
    const projectId = requireSistema();
    const duplicado = await deps.duplicate({
      assetId,
      entityId: undefined,
      entityType: EFileAssetType.ISSUE_DESCRIPTION,
      projectId,
      workspaceSlug: deps.workspaceSlug,
    });
    deps.keepAsset(duplicado.asset_id);
    return duplicado.asset_id;
  };

  return { uploadImagem, duplicateImagem };
};
