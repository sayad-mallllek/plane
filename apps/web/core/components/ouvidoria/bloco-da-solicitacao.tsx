import { useState } from "react";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import { SelectPesquisavel } from "@/components/common/select-pesquisavel";
import type { SolicitacaoAberta } from "@/components/inbox/global/modo-da-gaveta";
import { botaoSecundario } from "@/components/ouvidoria/comum";
import { formatDataHora } from "@/components/ouvidoria/helpers";
import { readBlocoDaSolicitacao, type TSolicitacaoDaOuvidoria } from "@/components/ouvidoria/solicitacao-da-ouvidoria";
import { useAtendentes } from "@/hooks/use-ouvidoria";
import { useSistemasParaSolicitacao } from "@/hooks/use-sistemas-para-solicitacao";
import type { TNovaSolicitacaoDaOuvidoria, TOuvidoria } from "@/services/ouvidoria.service";

type RecusaDoServidor = { detail?: string; errors?: { path: string; message: string }[] } | undefined;

type TPropsDoModal = {
  slug: string;
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (dados: TNovaSolicitacaoDaOuvidoria) => Promise<void>;
};

/** Chooses the system and the agent; the report and the entity come from the ombudsman. */
function ModalDeCriarSolicitacao({ slug, isOpen, onClose, onSubmit }: TPropsDoModal) {
  const { data: sistemas } = useSistemasParaSolicitacao(slug, isOpen);
  const { data: atendentes } = useAtendentes(slug, isOpen);
  const [projectId, setProjectId] = useState("");
  const [atendenteId, setAtendenteId] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [isEnviando, setIsEnviando] = useState(false);

  const handleSubmit = async () => {
    setIsEnviando(true);
    setErros({});
    try {
      await onSubmit({ project_id: projectId, atendente_id: atendenteId });
    } catch (e) {
      const recusa = e as RecusaDoServidor;
      setErros(Object.fromEntries((recusa?.errors ?? []).map((erro) => [erro.path, erro.message])));
      if (!recusa?.errors?.length)
        setToast({
          type: TOAST_TYPE.ERROR,
          title: "Request not created",
          message: recusa?.detail ?? "Try again.",
        });
    } finally {
      setIsEnviando(false);
    }
  };

  return (
    <ModalCore isOpen={isOpen} handleClose={onClose} position={EModalPosition.CENTER} width={EModalWidth.XL}>
      <div className="space-y-3 p-5">
        <h3 className="text-16 font-medium">Create request</h3>
        <p className="text-13 text-secondary">The report and the entity come from the ombudsman. The agent is notified in the bell.</p>
        <div>
          <SelectPesquisavel
            label="System"
            value={projectId}
            onChange={setProjectId}
            opcoes={sistemas.map((s) => ({ value: s.id, label: s.name }))}
            placeholder="Select the system"
          />
          {erros.project_id && <span className="mt-1 block text-11 text-danger-primary">{erros.project_id}</span>}
        </div>
        <div>
          <SelectPesquisavel
            label="Agent"
            value={atendenteId}
            onChange={setAtendenteId}
            opcoes={atendentes.map((a) => ({ value: a.id, label: a.display_name }))}
            placeholder="Select who will handle it"
          />
          {erros.atendente_id && <span className="mt-1 block text-11 text-danger-primary">{erros.atendente_id}</span>}
        </div>
      </div>
      <div className="flex flex-col-reverse gap-2 border-t-[0.5px] border-subtle px-5 py-4 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          onClick={() => void handleSubmit()}
          loading={isEnviando}
          disabled={isEnviando || !projectId || !atendenteId}
        >
          {isEnviando ? "Creating" : "Create request"}
        </Button>
      </div>
    </ModalCore>
  );
}

type TPropsDoProcesso = {
  solicitacao: TSolicitacaoDaOuvidoria;
  onAbrir: (solicitacao: SolicitacaoAberta) => void;
};

function ProcessoDaSolicitacao({ solicitacao, onAbrir }: TPropsDoProcesso) {
  return (
    <div className="mt-3 rounded-md border border-subtle bg-surface-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onAbrir({ projectId: solicitacao.project_id, issueId: solicitacao.issue_id })}
          className="text-13 font-medium text-accent-primary hover:underline"
        >
          {solicitacao.numero}
        </button>
        <span className="text-12 font-medium text-secondary">
          {solicitacao.situacao}
          {solicitacao.etapa ? ` · ${solicitacao.etapa}` : ""}
        </span>
      </div>
      <ol className="mt-2 space-y-1">
        {solicitacao.processo.map((passo, i) => (
          <li key={`${passo.em}-${i}`} className="text-12 text-secondary">
            {formatDataHora(passo.em)} · {passo.evento}
          </li>
        ))}
      </ol>
    </div>
  );
}

type TProps = {
  slug: string;
  item: TOuvidoria;
  canCriar: boolean;
  onCriar: (id: string, dados: TNovaSolicitacaoDaOuvidoria) => Promise<unknown>;
  onAbrir: (solicitacao: SolicitacaoAberta) => void;
};

/** The ombudsman request: the process, or the create button for those who can. */
export function BlocoDaSolicitacao({ slug, item, canCriar, onCriar, onAbrir }: TProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const bloco = readBlocoDaSolicitacao({ solicitacao: item.solicitacao, canCriar });
  if (bloco === "nada") return null;
  if (bloco === "processo" && item.solicitacao)
    return <ProcessoDaSolicitacao solicitacao={item.solicitacao} onAbrir={onAbrir} />;

  return (
    <div className="mt-3">
      <button type="button" className={botaoSecundario} onClick={() => setIsModalOpen(true)}>
        Create request
      </button>
      <ModalDeCriarSolicitacao
        slug={slug}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSubmit={async (dados) => {
          await onCriar(item.id, dados);
          setIsModalOpen(false);
          setToast({ type: TOAST_TYPE.SUCCESS, title: "Request created", message: "The agent has been notified." });
        }}
      />
    </div>
  );
}
