import type { TIssue } from "@plane/types";
import { ModalDeMotivo } from "@/components/inbox/modals/modal-de-motivo";
import { REGRAS_DA_REABERTURA } from "@/components/inbox/modals/regras-do-motivo";
import { formatNumeroNoSistema } from "@/helpers/numero-no-sistema.helper";
import { useProject } from "@/hooks/store/use-project";

type Props = {
  data: Partial<TIssue>;
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (motivoHtml: string) => Promise<void>;
};

/** Reopen the refused request: the reason goes to Quality and it goes back to triage. */
export function ReabrirModal(props: Props) {
  const { isOpen, onClose, data, onSubmit } = props;
  const { getProjectById } = useProject();
  const sistema = data.project_id ? getProjectById(data.project_id) : undefined;

  return (
    <ModalDeMotivo
      editorId={`reabrir-${data.id ?? ""}`}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={onSubmit}
      regras={REGRAS_DA_REABERTURA}
      titulo="Reopen request"
      descricao={
        <>
          <span className="font-medium text-primary">{formatNumeroNoSistema(sistema, data.sequence_id)}</span> goes
          back to triage. Quality receives the reason.
        </>
      }
      rotulo="Why reopen"
      placeholder="What the client replied about the refusal"
      botao={{ texto: "Reopen", enviando: "Reopening", variante: "primary" }}
    />
  );
}
