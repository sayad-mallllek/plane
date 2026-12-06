/**
 * Images pasted into the details are uploaded before the ticket exists, as a file
 * of the chosen system. After creating it, the bulk route (the same one the ticket
 * modal uses) moves the files to the new ticket.
 */
import { FileService } from "@/services/file.service";

const fileService = new FileService();

export const bindArquivosDaSolicitacao = async (
  workspaceSlug: string,
  projectId: string,
  issueId: string,
  assetIds: string[]
): Promise<void> => {
  if (assetIds.length === 0) return;
  await fileService.updateBulkProjectAssetsUploadStatus(workspaceSlug, projectId, issueId, { asset_ids: assetIds });
};
