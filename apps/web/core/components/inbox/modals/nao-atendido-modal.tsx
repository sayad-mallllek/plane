import type { TIssue } from "@plane/types";
import { ModalDeMotivo } from "@/components/inbox/modals/modal-de-motivo";
import { REGRAS_DO_NAO_ATENDIDO } from "@/components/inbox/modals/regras-do-motivo";
import { formatNumeroNoSistema } from "@/helpers/numero-no-sistema.helper";
import { useProject } from "@/hooks/store/use-project";

type Props = {
  data: Partial<TIssue>;
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (motivoHtml: string) => Promise<void>;
};

/** "Not served": the reason goes to Quality and the ticket goes back to triage. */
export function NaoAtendidoModal(props: Props) {
  const { isOpen, onClose, data, onSubmit } = props;
  const { getProjectById } = useProject();
  const sistema = data.project_id ? getProjectById(data.project_id) : undefined;

  return (
    <ModalDeMotivo
      editorId={`nao-atendido-${data.id ?? ""}`}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={onSubmit}
      regras={REGRAS_DO_NAO_ATENDIDO}
      titulo="Not served"
      descricao={
        <>
          <span className="font-medium text-primary">{formatNumeroNoSistema(sistema, data.sequence_id)}</span> goes
          back to triage. Quality receives what was missing.
        </>
      }
      rotulo="What was missing"
      placeholder="What the client still cannot do"
      botao={{ texto: "Return to triage", enviando: "Returning", variante: "error-fill" }}
    />
  );
}
