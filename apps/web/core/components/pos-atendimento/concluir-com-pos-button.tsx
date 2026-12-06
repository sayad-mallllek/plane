/**
 * "Complete and do after-service follow-up" in the ticket detail: moves the ticket to the
 * system's completion stage and then opens the form. The transition goes through
 * the API's stage matrix; if it refuses, the form does not open.
 */
import { useState } from "react";
import { observer } from "mobx-react";
import { PhoneCall } from "lucide-react";
import { IconButton } from "@plane/propel/icon-button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Tooltip } from "@plane/propel/tooltip";
import { findCompletedStateId, isConcluirComPosVisivel } from "@/components/pos-atendimento/helpers";
import { PosAtendimentoModal } from "@/components/pos-atendimento/pos-atendimento-modal";
import type { TPosApiError } from "@/components/pos-atendimento/types";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useProjectState } from "@/hooks/store/use-project-state";
import { usePlatformOS } from "@/hooks/use-platform-os";
import { usePosPermissions } from "@/hooks/use-pos-atendimento";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  /** Ex.: "Chamado SIARH-7: Folha travada". */
  titulo: string;
};

const ROTULO = "Complete and do after-service follow-up";

export const ConcluirComPosButton = observer(function ConcluirComPosButton(props: Props) {
  const { workspaceSlug, projectId, issueId, titulo } = props;
  const { isMobile } = usePlatformOS();
  const { canRecord } = usePosPermissions(workspaceSlug);
  const {
    issue: { getIssueById },
    updateIssue,
  } = useIssueDetail();
  const { getStateById, getProjectStates } = useProjectState();
  const [isFormAberto, setFormAberto] = useState(false);
  const [saving, setSaving] = useState(false);

  const issue = getIssueById(issueId);
  const stateGroup = getStateById(issue?.state_id)?.group;
  const isVisivel = isConcluirComPosVisivel({ stateGroup, canRecord });

  const onConcluir = async () => {
    const stateId = findCompletedStateId(getProjectStates(projectId) ?? []);
    if (!stateId) {
      setToast({ type: TOAST_TYPE.ERROR, title: "This system has no completion stage." });
      return;
    }
    setSaving(true);
    try {
      await updateIssue(workspaceSlug, projectId, issueId, { state_id: stateId });
      setFormAberto(true);
    } catch (erro) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not complete the ticket.",
        message: (erro as TPosApiError)?.detail,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {isVisivel && (
        <Tooltip tooltipContent={ROTULO} isMobile={isMobile}>
          <IconButton
            variant="secondary"
            size="lg"
            icon={PhoneCall}
            onClick={onConcluir}
            disabled={saving}
            aria-label={ROTULO}
          />
        </Tooltip>
      )}
      {isFormAberto && (
        <PosAtendimentoModal
          workspaceSlug={workspaceSlug}
          origem="issue"
          alvoId={issueId}
          titulo={titulo}
          onClose={() => setFormAberto(false)}
        />
      )}
    </>
  );
});
