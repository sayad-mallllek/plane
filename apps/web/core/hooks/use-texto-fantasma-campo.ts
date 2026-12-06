/**
 * State of a field with ghost text: whoever is focused asks the AI, whoever
 * refused with `Esc` does not see the same suggestion again.
 *
 * Only the focused field asks because the description context carries the title:
 * without this lock, typing the title would fire two requests per keystroke.
 *
 * `projectId` or `issueId` is required — the route checks permission against the
 * project. When opening a ticket we have the project; on a comment, the ticket.
 */
import { useState } from "react";
// hooks
import { useConfiguracaoDeIa } from "@/hooks/use-configuracao-de-ia";
import { useSugestaoDeRequisito } from "@/hooks/use-sugestao-de-requisito";
// services
import type { TCampoDeRequisito, TContextoDeRequisito } from "@/services/sugestao-de-requisito.service";

type TParametros = {
  workspaceSlug: string | undefined;
  campo: TCampoDeRequisito;
  /** What has already been typed, as plain text. */
  texto: string;
  projectId?: string | null;
  issueId?: string | null;
  entityId?: string | null;
  tipo?: string | null;
  /** A read-only field gets no writing help. */
  ativo?: boolean;
  contexto: TContextoDeRequisito;
};

export const useTextoFantasmaCampo = (params: TParametros) => {
  const { workspaceSlug, campo, texto, projectId, issueId, entityId, tipo, ativo = true, contexto } = params;
  const [emFoco, setEmFoco] = useState(false);
  const [recusada, setRecusada] = useState("");
  // `fantasma_ativo` turned off in the workspace: no request goes out and, without
  // a response, neither the ghost nor the checklist has anything to draw. The lock lives
  // here, not in each of the six fields that use the hook.
  const { configuracao } = useConfiguracaoDeIa(workspaceSlug);

  const { sugestao, faltando, isFetching } = useSugestaoDeRequisito({
    workspaceSlug,
    habilitado: ativo && emFoco && configuracao.fantasma_ativo,
    pedido: {
      campo,
      project_id: projectId ?? undefined,
      issue_id: issueId ?? undefined,
      texto_atual: texto,
      cursor: texto.length,
      tipo: tipo ?? undefined,
      entity_id: entityId ?? undefined,
      contexto,
    },
  });

  return {
    sugestao: sugestao === recusada ? "" : sugestao,
    faltando,
    /**
     * A query is in progress. It only becomes an on-screen indicator when the wait goes
     * past an instant — flashing a loader on every keystroke would trade one
     * annoyance for another.
     */
    consultando: isFetching,
    descartar: () => setRecusada(sugestao),
    /** Spread on the field (or on the editor container, since focus bubbles). */
    propsDeFoco: {
      onFocus: () => setEmFoco(true),
      onBlur: () => setEmFoco(false),
    },
  };
};
