/**
 * "Request" row of the ticket properties: only appears when the ticket
 * originated from a request. Clicking opens right below the data of when it
 * was requested, with the original text.
 */
import { useState } from "react";
import { observer } from "mobx-react";
import { ChevronDown, ChevronRight, Inbox } from "lucide-react";
import type { TSolicitacaoDoChamado } from "@plane/types";
import { renderFormattedDateTime } from "@plane/utils";
import { SidebarPropertyListItem } from "@/components/common/layout/sidebar/property-list-item";
import { RichTextEditor } from "@/components/editor/rich-text";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useVistoDaSolicitacao } from "@/hooks/use-resumo-da-triagem";
import {
  ROTULO_DA_ORIGEM,
  getAvisoDoTextoOriginal,
  getRotuloDaPrioridade,
} from "@/components/issues/issue-detail/solicitacao-de-origem/solicitacao-de-origem.rules";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  solicitacao: TSolicitacaoDoChamado;
};

function DadoDaSolicitacao({ rotulo, valor }: { rotulo: string; valor: string | null | undefined }) {
  if (!valor) return null;
  return (
    <div className="flex gap-2">
      <dt className="w-28 shrink-0 text-tertiary">{rotulo}</dt>
      <dd className="min-w-0 break-words text-primary">{valor}</dd>
    </div>
  );
}

export const SolicitacaoDeOrigem = observer(function SolicitacaoDeOrigem(props: Props) {
  const { workspaceSlug, projectId, issueId, solicitacao } = props;
  const [isAberta, setIsAberta] = useState(false);
  const { currentWorkspace } = useWorkspace();
  const { markVisto } = useVistoDaSolicitacao(workspaceSlug);
  const aviso = getAvisoDoTextoOriginal(solicitacao);
  const Seta = isAberta ? ChevronDown : ChevronRight;

  return (
    <div className="space-y-2">
      <SidebarPropertyListItem icon={Inbox} label="Request">
        <button
          type="button"
          className="flex h-7.5 items-center gap-1 rounded-sm px-2 text-body-xs-regular hover:bg-layer-1"
          onClick={() => {
            setIsAberta((aberta) => !aberta);
            // Whoever opened the resolved request and looks at the ask: the menu badge count drops.
            void markVisto({
              issueId,
              autorId: solicitacao.aberta_por_id,
              isResolvida: solicitacao.is_resolvida_nao_vista,
            });
          }}
          aria-expanded={isAberta}
        >
          <Seta className="size-3.5 shrink-0" />
          {isAberta ? "Hide the original request" : "View the original request"}
        </button>
      </SidebarPropertyListItem>

      {isAberta && (
        <div className="space-y-3 rounded-md border border-subtle-1 bg-layer-1 p-3 text-body-xs-regular whitespace-normal">
          <dl className="space-y-1.5">
            <DadoDaSolicitacao rotulo="Opened by" valor={solicitacao.aberta_por} />
            <DadoDaSolicitacao rotulo="Opened on" valor={renderFormattedDateTime(solicitacao.aberta_em)} />
            <DadoDaSolicitacao rotulo="Origem" valor={ROTULO_DA_ORIGEM[solicitacao.origem]} />
            <DadoDaSolicitacao rotulo="Entity" valor={solicitacao.entidade} />
            <DadoDaSolicitacao rotulo="Module" valor={solicitacao.modulo} />
            <DadoDaSolicitacao rotulo="Requested priority" valor={getRotuloDaPrioridade(solicitacao.prioridade)} />
          </dl>
          <div className="space-y-1">
            <p className="font-medium text-primary">{solicitacao.titulo}</p>
            {aviso && <p className="text-tertiary">{aviso}</p>}
            <RichTextEditor
              key={`solicitacao-${solicitacao.id}`}
              editable={false}
              containerClassName="p-0 !pl-0 border-none"
              editorClassName="pl-0"
              id={`solicitacao-${solicitacao.id}`}
              initialValue={solicitacao.descricao_html}
              projectId={projectId}
              workspaceId={currentWorkspace?.id ?? ""}
              workspaceSlug={workspaceSlug}
            />
          </div>
        </div>
      )}
    </div>
  );
});
