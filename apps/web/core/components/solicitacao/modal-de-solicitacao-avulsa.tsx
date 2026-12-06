"use client";

/**
 * Standalone request modal (no conversation), controlled by whoever mounts it:
 * `isOpen`/`onClose`. Submits through the default route (`POST .../inbox-issues/`) and
 * lists ALL the workspace systems (`GET /sistemas-para-solicitacao/`): the
 * service desk opens requests for any system, as from the chat conversation.
 */
import { useState } from "react";
// plane imports
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
// components
import { bindArquivosDaSolicitacao } from "@/components/solicitacao/arquivos-da-solicitacao";
import {
  buildConfirmacaoDaSolicitacao,
  type ConfirmacaoDaSolicitacao,
  type SolicitacaoAberta,
} from "@/components/solicitacao/confirmacao-da-solicitacao";
import type { ErroDoCampo, PedidoDeSolicitacao } from "@/components/solicitacao/formulario-da-solicitacao";
import { ModalDeSolicitacao } from "@/components/solicitacao/modal-de-solicitacao";
// hooks
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";
import { useSistemasParaSolicitacao } from "@/hooks/use-sistemas-para-solicitacao";
// services
import { InboxIssueService } from "@/services/inbox";

const inboxIssueService = new InboxIssueService();

type Recusa = { detail?: string; errors?: ErroDoCampo[] };

type Props = {
  workspaceSlug: string;
  isOpen: boolean;
  onClose: () => void;
  /** System already chosen by the screen it came from (a system triage, board). */
  projectIdInicial?: string | null;
};

export function ModalDeSolicitacaoAvulsa({ workspaceSlug, isOpen, onClose, projectIdInicial }: Props) {
  const [enviando, setEnviando] = useState(false);
  const [erros, setErros] = useState<ErroDoCampo[]>([]);
  const [confirmacao, setConfirmacao] = useState<ConfirmacaoDaSolicitacao | null>(null);
  const { can } = useMyWorkspaceActions(workspaceSlug);
  const { data: sistemas } = useSistemasParaSolicitacao(workspaceSlug, isOpen && can("intake.create"));

  const projetos = sistemas.map((sistema) => ({ value: sistema.id, label: sistema.name }));

  const close = () => {
    setErros([]);
    setConfirmacao(null);
    onClose();
  };

  const createSolicitacao = async ({ projectId, dados, assetIds }: PedidoDeSolicitacao) => {
    setEnviando(true);
    setErros([]);
    try {
      const criada = await inboxIssueService.create(workspaceSlug, projectId, dados);
      await bindArquivosDaSolicitacao(workspaceSlug, projectId, criada.issue.id, assetIds);
      // The modal stays open with the number: the agent copies it and gives it to the customer.
      const aberta = criada.issue as SolicitacaoAberta;
      setConfirmacao(buildConfirmacaoDaSolicitacao(aberta, dados.priority === "urgent"));
    } catch (e) {
      const recusa = e as Recusa;
      setErros(recusa?.errors ?? []);
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Request not opened",
        message: recusa?.detail ?? "Try again.",
      });
    } finally {
      setEnviando(false);
    }
  };

  if (!isOpen) return null;
  const projectId = projectIdInicial ?? (projetos.length === 1 ? projetos[0].value : "");
  return (
    <ModalDeSolicitacao
      workspaceSlug={workspaceSlug}
      titulo="New request"
      rotuloDoEnvio="Open request"
      projetos={projetos}
      inicial={{ projectId }}
      erros={erros}
      enviando={enviando}
      confirmacao={confirmacao}
      onConfirmar={(pedido) => void createSolicitacao(pedido)}
      onCancelar={close}
    />
  );
}
