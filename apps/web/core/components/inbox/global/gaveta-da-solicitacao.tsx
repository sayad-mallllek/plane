import { useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { Maximize2, Minimize2 } from "lucide-react";
import { cn } from "@plane/utils";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { InboxContentRoot } from "@/components/inbox/content";
import {
  CLASSE_DO_MODO,
  readProximoModo,
  type ModoDaGaveta,
  type SolicitacaoAberta,
} from "@/components/inbox/global/modo-da-gaveta";
import { useUserPermissions } from "@/hooks/store/user";

type Props = {
  workspaceSlug: string;
  solicitacao: SolicitacaoAberta;
  onClose: () => void;
};

const ROTULO_DO_MODO: Record<ModoDaGaveta, string> = {
  lateral: "Open full screen",
  "tela-cheia": "Back to the side panel",
};

const ICONE_DO_MODO: Record<ModoDaGaveta, typeof Maximize2> = {
  lateral: Maximize2,
  "tela-cheia": Minimize2,
};

/**
 * The request opened on top of the global list, without switching screens. Reuses
 * the embedded mode of notifications (`isNotificationEmbed`): accept, decline and
 * the other buttons do not redirect, and the header arrow closes the drawer.
 */
export const GavetaDaSolicitacao = observer(function GavetaDaSolicitacao(props: Props) {
  const { workspaceSlug, solicitacao, onClose } = props;
  const [modo, setModo] = useState<ModoDaGaveta>("lateral");
  const { fetchUserProjectInfo } = useUserPermissions();

  // The header actions depend on the person's role in the request's system.
  const { isLoading } = useSWR(`PROJECT_MEMBER_PERMISSION_INFO_${workspaceSlug}_${solicitacao.projectId}`, () =>
    fetchUserProjectInfo(workspaceSlug, solicitacao.projectId)
  );

  const IconeDoModo = ICONE_DO_MODO[modo];

  return (
    <div
      className={cn(
        "fixed top-0 right-0 z-[25] flex h-full flex-col border-l border-subtle bg-surface-1 shadow-raised-200",
        CLASSE_DO_MODO[modo]
      )}
    >
      <div className="flex flex-shrink-0 justify-end border-b border-subtle px-3 py-1">
        <button
          type="button"
          onClick={() => setModo(readProximoModo(modo))}
          aria-label={ROTULO_DO_MODO[modo]}
          title={ROTULO_DO_MODO[modo]}
          className="rounded p-1 text-tertiary hover:bg-layer-1 hover:text-secondary"
        >
          <IconeDoModo className="size-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {isLoading ? (
          <div className="flex h-full w-full items-center justify-center">
            <LogoSpinner />
          </div>
        ) : (
          <InboxContentRoot
            setIsMobileSidebar={() => {}}
            isMobileSidebar={false}
            workspaceSlug={workspaceSlug}
            projectId={solicitacao.projectId}
            inboxIssueId={solicitacao.issueId}
            isNotificationEmbed
            embedRemoveCurrentNotification={onClose}
          />
        )}
      </div>
    </div>
  );
});
