/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// plane imports
import { useTranslation } from "@plane/i18n";
import type { TIssue } from "@plane/types";
// components
import { ModalDeMotivo } from "@/components/inbox/modals/modal-de-motivo";
import { REGRAS_DA_RECUSA } from "@/components/inbox/modals/regras-do-motivo";
// hooks
import { useProject } from "@/hooks/store/use-project";

type Props = {
  data: Partial<TIssue>;
  isOpen: boolean;
  onClose: () => void;
  /** Decline with the reason; the server's refusal comes back as an error and shows on the field. */
  onSubmit: (motivoHtml: string) => Promise<void>;
};

/**
 * Declining requires the reason: it becomes a comment on the request and goes to the bell
 * of whoever opened it, who passes it on to the customer.
 */
export function DeclineIssueModal(props: Props) {
  const { isOpen, onClose, data, onSubmit } = props;
  const { getProjectById } = useProject();
  const { t } = useTranslation();
  const projectDetails = data.project_id ? getProjectById(data.project_id) : undefined;

  return (
    <ModalDeMotivo
      editorId={`recusa-${data.id ?? ""}`}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={onSubmit}
      regras={REGRAS_DA_RECUSA}
      titulo={t("inbox_issue.modals.decline.title")}
      descricao={
        <>
          Request{" "}
          <span className="font-medium break-words text-primary">
            {projectDetails?.identifier}-{data?.sequence_id}
          </span>
          . Quem abriu recebe o motivo.
        </>
      }
      rotulo="Reason and guidance"
      placeholder="What support should tell the customer"
      botao={{ texto: t("decline"), enviando: t("declining"), variante: "error-fill" }}
    />
  );
}
