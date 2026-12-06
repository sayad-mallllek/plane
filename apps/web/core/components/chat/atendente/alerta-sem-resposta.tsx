/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
// plane imports
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
// local imports
import { rotuloDoAlertaPausado } from "@/components/chat/atendente/atendente-helpers";
import { useAtendenteApi } from "@/components/chat/atendente/use-atendente";
import type { ChatSession } from "@/services/chat.service";

/**
 * Pause the unanswered-customer alert for this conversation (the customer said
 * they would check something). Comes back on its own after 40 minutes. Legacy:
 * `popChatAt_pausar_alerta_semresp.php`. The button belongs to `CabecalhoDaConversa`.
 */
export function useAlertaSemResposta({
  sessao,
  slug,
  apiUrl,
  onAtualizada,
}: {
  sessao: ChatSession;
  slug: string;
  apiUrl: string;
  onAtualizada: (sessao: ChatSession) => void;
}) {
  const api = useAtendenteApi(apiUrl);
  const [enviando, setEnviando] = useState(false);
  const pausado = rotuloDoAlertaPausado(sessao.sla_alert_paused_until);

  const change = async () => {
    setEnviando(true);
    try {
      onAtualizada(await (pausado ? api.resumeAlerta : api.pauseAlerta)(slug, sessao.id));
    } catch (e) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Not possible",
        message: (e as { detail?: string })?.detail ?? "Try again.",
      });
    } finally {
      setEnviando(false);
    }
  };

  return { pausado, enviando, changeAlerta: () => void change() };
}

/** Message of type `chave`: the highlighted code and a copy button. */
export function MensagemDaChave({ chave }: { chave: string }) {
  const copy = async () => {
    await navigator.clipboard.writeText(chave).catch(() => undefined);
    setToast({ type: TOAST_TYPE.SUCCESS, title: "Key copied", message: chave });
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="text-11 opacity-80">Remote access key</span>
      <span className="flex items-center gap-2">
        <span className="font-mono text-sm font-semibold break-all">{chave}</span>
        <button
          type="button"
          onClick={() => void copy()}
          title="Copiar"
          className="rounded p-0.5 opacity-80 hover:opacity-100"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      </span>
    </div>
  );
}
