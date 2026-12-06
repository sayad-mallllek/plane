/**
 * After-service follow-up queue. Whoever records or verifies sees it; the API checks again.
 */
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { PageHead } from "@/components/core/page-title";
import { PosFila } from "@/components/pos-atendimento/pos-fila";
import { useWorkspace } from "@/hooks/store/use-workspace";

function PosAtendimentoPage() {
  const { workspaceSlug } = useParams();
  const { currentWorkspace } = useWorkspace();
  const titulo = currentWorkspace?.name ? `${currentWorkspace.name} - After-service follow-up` : "After-service follow-up";

  return (
    <>
      <PageHead title={titulo} />
      <PosFila workspaceSlug={workspaceSlug?.toString() ?? ""} />
    </>
  );
}

export default observer(PosAtendimentoPage);
