/**
 * "Create technical visit" action in the ticket detail. The visit is born linked to the
 * ticket; entity, city and system come from it (the API fills them in).
 */
import { useState } from "react";
import { MapPin } from "lucide-react";
import { IconButton } from "@plane/propel/icon-button";
import { Tooltip } from "@plane/propel/tooltip";
import { useAppRouter } from "@/hooks/use-app-router";
import { usePlatformOS } from "@/hooks/use-platform-os";
import { useVisitPermissions } from "@/hooks/use-technical-visits";
import { CreateVisitModal, type TVisitSourceIssue } from "./create-visit-modal";

type Props = {
  workspaceSlug: string;
  issue: TVisitSourceIssue;
};

export function CreateVisitFromIssueButton({ workspaceSlug, issue }: Props) {
  const router = useAppRouter();
  const { isMobile } = usePlatformOS();
  const { canRegister } = useVisitPermissions(workspaceSlug);
  const [aberto, setAberto] = useState(false);

  if (!canRegister) return null;

  return (
    <>
      <Tooltip tooltipContent="Create technical visit" isMobile={isMobile}>
        <IconButton
          variant="secondary"
          size="lg"
          icon={MapPin}
          onClick={() => setAberto(true)}
          aria-label="Create technical visit"
        />
      </Tooltip>
      {aberto && (
        <CreateVisitModal
          workspaceSlug={workspaceSlug}
          sourceIssue={issue}
          onClose={() => setAberto(false)}
          onCreated={(visit) => router.push(`/${workspaceSlug}/visits/${visit.id}`)}
        />
      )}
    </>
  );
}
