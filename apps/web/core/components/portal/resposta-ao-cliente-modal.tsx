/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * The window that asks for the customer reply when a portal ticket is completed.
 *
 * It is mounted across the whole workspace, not in one screen: completing happens
 * on the board, in the detail, in the peek, in the spreadsheet and in triage, and the window must
 * appear wherever the completion comes from. The server decides — see
 * `use-resposta-ao-cliente`.
 *
 * Replying is OPTIONAL. Blocking completion would make the card go back by itself to
 * the previous column and would stall the team over a text nobody has written yet.
 * Instead the completion goes through, the window nags, and "complete without replying" is
 * an explicit click that is recorded with name and time.
 */

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { EModalWidth, ModalCore } from "@plane/ui";
import { isCommentEmpty } from "@plane/utils";
import { EditorDeResposta } from "@/components/portal/editor-de-resposta";
import { useRespostaAoCliente } from "@/hooks/use-resposta-ao-cliente";

/**
 * What the window promises depends on where the request came from.
 *
 * Promising "shows up in My requests" for a request the service desk
 * opened by phone would be a lie: there is no portal on the other side. There the
 * reply arrives through the bell of whoever opened it, and that is what the sentence says.
 */
function ondeVaiAparecer(atual: { cliente?: string; origem?: string }): string {
  const quem = atual.cliente || "Whoever opened it";
  if (atual.origem === "portal")
    return `${quem} opened this request through the portal. What you write here shows up for them in “My requests”.`;
  return `${quem} opened this request. What you write here stays on the ticket and notifies that person.`;
}

export function RespostaAoClienteModal() {
  const { workspaceSlug } = useParams();
  const { atual, adiar, resolver } = useRespostaAoCliente(workspaceSlug?.toString());
  const [html, setHtml] = useState("<p></p>");
  const [enviando, setEnviando] = useState(false);

  // Each ticket starts with a blank box: text left over from the previous one would go
  // to the wrong customer (the editor is also recreated by the `key`).
  useEffect(() => setHtml("<p></p>"), [atual?.issue_id]);

  if (!atual) return null;

  const executar = async (conteudo: string | undefined, sucesso: string) => {
    setEnviando(true);
    try {
      await resolver(conteudo);
      setToast({ type: TOAST_TYPE.SUCCESS, title: sucesso });
    } catch (erro: unknown) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not record the reply",
        message: (erro as { detail?: string })?.detail ?? "Try again in a moment.",
      });
    } finally {
      setEnviando(false);
    }
  };

  const doPortal = atual.origem === "portal";

  return (
    <ModalCore isOpen handleClose={adiar} width={EModalWidth.XXL}>
      <div className="flex flex-col gap-4 p-5">
        <div>
          <h3 className="text-lg font-medium text-primary">
            {doPortal ? "Reply to the customer" : "Reply to the request"}
          </h3>
          <p className="mt-1 text-13 text-secondary">
            <span className="font-medium">{atual.codigo}</span> · {atual.titulo}
          </p>
          <p className="mt-2 text-13 text-secondary">{ondeVaiAparecer(atual)}</p>
        </div>

        <EditorDeResposta id={atual.issue_id} onChange={setHtml} />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="link"
            size="lg"
            disabled={enviando}
            onClick={() => void executar(undefined, "Ticket completed without a reply to the customer")}
          >
            Complete without replying
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="lg" disabled={enviando} onClick={adiar}>
              Not now
            </Button>
            <Button
              variant="primary"
              size="lg"
              loading={enviando}
              disabled={enviando || isCommentEmpty(html)}
              onClick={() => void executar(html, "Reply sent to the customer")}
            >
              Send reply
            </Button>
          </div>
        </div>
      </div>
    </ModalCore>
  );
}
