/**
 * Context that goes with every request to the requirements-gathering AI:
 * project and entity (customer/agency) resolved by name, because the model reads
 * text and does not know UUIDs.
 *
 * Both come from caches the screen already maintains — no new call.
 */
import { useProject } from "@/hooks/store/use-project";
import { useEntities } from "@/hooks/use-entities";

type TParametros = {
  workspaceSlug: string | undefined;
  projectId: string | null | undefined;
  entityId?: string | null;
};

export const useContextoDeRequisito = (params: TParametros) => {
  const { workspaceSlug, projectId, entityId } = params;
  const { getProjectById } = useProject();
  const { entities } = useEntities(workspaceSlug);

  const projeto = projectId ? getProjectById(projectId)?.name : undefined;
  const entidade = entityId ? entities?.find((entidade) => entidade.id === entityId)?.name : undefined;

  return { projeto, entidade };
};
