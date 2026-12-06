/**
 * Desktop notice when one of your tickets moves.
 *
 * It must stay mounted ALL THE TIME. The first version lived inside the sidebar
 * "Notifications" item: with the menu collapsed the component was not even
 * rendered, the code never ran and the notice simply did not show up — the
 * notification was saved in the database and nobody saw it.
 *
 * The content does NOT travel in the event. The realtime bus covers the whole
 * workspace, so the ticket title would reach the browser of someone who
 * does not even take part in the project. When notified, the browser fetches its own
 * notification — the server already filters by recipient.
 */
import { useEffect, useRef } from "react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { buildAvisoNaTela, type AvisoNaTela } from "@/components/workspace-notifications/aviso-na-tela";
import { useRealtimeRefetch } from "@/hooks/use-realtime";
import { useUser } from "@/hooks/store/user";
import { useWorkspaceNotifications } from "@/hooks/store/notifications";
import { WorkspaceNotificationService } from "@/services/workspace-notification.service";

const servico = new WorkspaceNotificationService();

type NotificacaoNova = { id: string; title?: string; message_html?: string; data?: { urgente?: boolean } | null };

const TIPO_DO_TOAST: Record<AvisoNaTela["tipo"], TOAST_TYPE> = {
  alerta: TOAST_TYPE.ERROR,
  informacao: TOAST_TYPE.INFO,
};

/** On screen always: the operating system notice depends on permission and HTTPS. */
const showNaTela = (aviso: AvisoNaTela) =>
  setToast({ type: TIPO_DO_TOAST[aviso.tipo], title: aviso.titulo, message: aviso.mensagem });

const showNoSistema = (nova: NotificacaoNova, aviso: AvisoNaTela) => {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const noSistema = new Notification(aviso.titulo, {
    body: aviso.mensagem,
    icon: "/favicon.ico",
    tag: `plane-chamado-${nova.id}`,
  });
  noSistema.addEventListener("click", () => {
    window.focus();
    noSistema.close();
  });
};

export function useAvisoDeChamado(workspaceSlug: string | undefined) {
  const { data: currentUser } = useUser();
  const { getUnreadNotificationsCount } = useWorkspaceNotifications();
  const ultimaAvisada = useRef<string | null>(null);

  // Asks for permission once. Outside HTTPS the browser refuses outright — there
  // is nothing to do in code, only serve over HTTPS.
  useEffect(() => {
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "default") {
        void Notification.requestPermission();
      }
    } catch {
      /* ignora */
    }
  }, []);

  useRealtimeRefetch(
    (evento) => evento.entity === "notification" && !!currentUser?.id && evento.receiver === currentUser.id,
    () => {
      if (!workspaceSlug) return;
      void getUnreadNotificationsCount(workspaceSlug);
      void (async () => {
        try {
          const dados = await servico.fetchNotifications(workspaceSlug, {
            type: "all",
            read: false,
            per_page: 1,
          } as never);
          const nova = (dados?.results ?? [])[0] as NotificacaoNova | undefined;
          if (!nova || nova.id === ultimaAvisada.current) return;
          ultimaAvisada.current = nova.id;
          const aviso = buildAvisoNaTela(nova);
          showNaTela(aviso);
          showNoSistema(nova, aviso);
        } catch {
          // the notice is a convenience: failing here must not get in the way of the screen
        }
      })();
    }
  );
}
