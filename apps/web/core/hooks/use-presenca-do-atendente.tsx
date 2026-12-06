/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Agent presence in the chat, from login until exit.
 *
 * Before, a person only went online after opening the chat screen at least once,
 * and whoever never opened it simply did not exist for the queue: service
 * sat idle waiting for someone who was there all along. Now the connection
 * is born together with the workspace, for everyone who can serve.
 *
 * Being online has a price: the queue starts delivering conversations to someone who is not
 * looking at the chat. That is why the same channel that gives presence also brings the notice,
 * with sound, a browser alert and a shortcut to the screen.
 *
 * Whoever does not want to receive keeps the usual exits, which belong to the SERVER and
 * apply equally here: the agent's invisible status and the workspace
 * service hours. This connection only reports that the person is present.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
// plane imports
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
// hooks
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";
// components
import { notifyDesktop, playAlert } from "@/components/chat/avisos-do-chat";
import { abrirConexaoDoAtendente, type ConexaoDoAtendente } from "@/components/chat/conexao-do-atendente";
import { avisoDoEvento, isTelaDoChat, shouldConnectPresenca } from "@/components/chat/regras-de-presenca";
// services
import { ChatService } from "@/services/chat.service";

const chatService = new ChatService();

/** The notice stays on screen until dismissed: service cannot slip by unnoticed. */
const AVISO_NAO_SOME_SOZINHO = 0;

export function usePresencaDoAtendente(workspaceSlug: string | undefined) {
  const pathname = usePathname();
  const slug = workspaceSlug ?? "";

  // Same action the chat-backend requires to hand out the WebSocket ticket
  // (`CHAT_ACTION.ATENDER` in `src/permissoes.ts`). Asking by role
  // number here would ignore the configured role and the per-person exceptions.
  const { can } = useMyWorkspaceActions(slug || undefined);
  const podeAtender = can("chat.atender");
  const [config, setConfig] = useState<{ api_url: string; ws_url: string; enabled: boolean } | null>(null);

  // The route changes all the time; the connection must not drop on every navigation, so the
  // handler reads the current route by reference.
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  // Chat configuration of the workspace. A workspace without chat opens no connection at all.
  useEffect(() => {
    if (!slug || !podeAtender) {
      setConfig(null);
      return;
    }
    let valido = true;
    void (async () => {
      try {
        const cfg = await chatService.getConfig(slug);
        if (valido) setConfig(cfg);
      } catch {
        // Chat being down must not stop the rest of the system from opening.
        if (valido) setConfig(null);
      }
    })();
    return () => {
      valido = false;
    };
  }, [slug, podeAtender]);

  useEffect(() => {
    if (!shouldConnectPresenca({ slug, chatHabilitado: !!config?.enabled, podeAtender })) return;
    if (!config) return;

    const conexao: ConexaoDoAtendente = abrirConexaoDoAtendente({
      apiUrl: config.api_url,
      wsUrl: config.ws_url,
      workspaceSlug: slug,
      onEvento: (evento) => {
        const aviso = avisoDoEvento(evento, { naTelaDoChat: isTelaDoChat(pathnameRef.current, slug) });
        if (!aviso) return;
        playAlert();
        notifyDesktop(aviso.titulo, aviso.corpo, aviso.chave);
        setToast({
          id: aviso.chave,
          type: TOAST_TYPE.INFO,
          title: aviso.titulo,
          message: aviso.corpo,
          timeout: AVISO_NAO_SOME_SOZINHO,
          actionItems: (
            <Link href={`/${slug}/chat/`} className="text-body-xs-medium text-primary underline">
              Open the chat
            </Link>
          ),
        });
      },
    });

    return () => conexao.fechar();
  }, [slug, podeAtender, config]);
}
