/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Talks to the Plane API for the chat plugin config, and to the chat backend
// (own service) for sessions/messages. Attendant auth rides the Plane cookie.

import { APIService } from "@/services/api.service";

export type ChatConfig = { enabled: boolean; api_url: string; ws_url: string };

export type ChatSession = {
  id: string;
  protocol: string;
  channel: string;
  client_name: string | null;
  client_phone: string | null;
  /** Provided by the customer in the site pre-chat. */
  client_email?: string | null;
  /** Chat history (chat_contacts) — not the customer record. */
  contact_id?: string | null;
  contact_email?: string | null;
  contact_entity_id?: string | null;
  /** Contact (entity_contacts) identified by phone or linked on close. */
  entity_contact_id?: string | null;
  status: string;
  assigned_attendant_id: string | null;
  project_id?: string | null;
  project_identifier?: string | null;
  project_name?: string | null;
  last_client_message_at: string | null;
  client_last_read_at?: string | null;
  rating_score?: number | null;
  rating_comment?: string | null;
  rating_state?: string | null;
  created_at: string;
  closed_at?: string | null;
  /** Lifecycle: closing classification, abandonment, pause and linked ticket. */
  entity_id?: string | null;
  close_reason?: string | null;
  close_module_id?: string | null;
  close_module_name?: string | null;
  close_note?: string | null;
  end_kind?: string | null;
  abandon_type?: number | null;
  abandon_label?: string | null;
  paused_at?: string | null;
  issue_id?: string | null;
  issue_project_id?: string | null;
  issue_label?: string | null;
  /** Agent tools: until when the no-reply customer alert is paused. */
  sla_alert_paused_until?: string | null;
  /** Technical data sent by the system that embeds the widget (version, computer, OS...). */
  client_info?: Record<string, string>;
  unread?: number;
  last_message?: string;
  last_message_at?: string;
};

export type ChatAttendant = { user_id: string; name: string; online: boolean };

export type ChatMessage = {
  id: string;
  session_id: string;
  sender: "client" | "bot" | "attendant" | "system";
  sender_user_id: string | null;
  sender_name: string | null;
  type: string;
  text: string | null;
  media_key: string | null;
  media_mime: string | null;
  media_name: string | null;
  edited_at: string | null;
  edit_history?: { text: string; edited_at: string }[];
  deleted_at: string | null;
  /** sent | delivered | read | failed. `failed` = did not reach WhatsApp; the agent resends. */
  status?: string;
  send_error?: string | null;
  /** Sent without the agent's name (the customer did not see who sent it). */
  without_sender_name?: boolean;
  created_at: string;
};

/** Destination of the bot flow's "action" step: fields the customer answers and the step's parameters. */
export type ChatDestino = {
  key: string;
  label: string;
  params: { key: string; label: string; options: { value: string; label: string }[] }[];
  campos: { key: string; label: string; prompt: string; kind: "text" | "file" }[];
};

/** Item of the closing-reason types catalog (configurable). */
export type ChatMotivo = { key: string; label: string };

/** What the agent provides when closing (`POST .../sessions/:id/close/`). */
export type DadosDoEncerramento = {
  project_id?: string;
  entity_id?: string;
  motivo?: string;
  module_id?: string;
  note?: string;
  contact?: { contact_id: string };
};

export type FiltroDeAtendimentos = {
  from?: string;
  to?: string;
  entity_id?: string;
  project_id?: string;
  motivo?: string;
};

type Contagem = { total: number; finalizados: number; abandonados: number };

export type RelatorioDeAtendimentos = {
  de: string;
  ate: string;
  finalizacao: Contagem;
  por_atendente: ({ user_id: string | null; name: string; duracao_media_min: number | null } & Contagem)[];
  por_tipo_abandono: { tipo: number | null; rotulo: string; total: number }[];
  por_sistema: ({ sistema: string } & Contagem)[];
  por_dia_da_semana: { dia: number; rotulo: string; total: number }[];
  por_motivo: { motivo: string; total: number }[];
};

export type RegistroDeAtendimento = {
  id: string;
  protocol: string;
  channel: string;
  client_name: string | null;
  entity_id: string | null;
  project_id: string | null;
  project_name: string | null;
  close_reason: string | null;
  close_module_name: string | null;
  close_note: string | null;
  abandonado: boolean;
  abandono: string | null;
  attendant_name: string | null;
  issue_id: string | null;
  issue_label: string | null;
  created_at: string;
  closed_at: string | null;
};

/** Ticket opened from the conversation (`POST .../inbox-issues/from-chat/` of api-ts). */
export type NovoChamadoDoChat = {
  session_id: string;
  name?: string;
  priority: "urgent" | "none";
  module_id?: string;
  /** Absent: the conversation's entity. Null: no entity. */
  entity_id?: string | null;
  description_html?: string;
  chat_url?: string;
};

export type ChamadoDoChat = {
  id: string;
  issue: {
    id: string;
    name: string;
    project_id: string;
    sequence_id: number;
    label: string;
    ticket_number?: string | null;
  };
  anexos: number;
  anexos_falharam: number;
};

export type RatingsReport = {
  overall: { avg: number; count: number };
  ranking: { user_id: string; name: string; avg: number; count: number; distribution: number[] }[];
  comments: {
    protocol: string;
    client_name: string | null;
    channel: string;
    score: number | null;
    comment: string | null;
    attendant: string | null;
    closed_at: string | null;
  }[];
};

export type SlaReport = {
  days: number;
  threshold_sec: number;
  overall: SlaRow;
  ranking: ({ user_id: string; name: string } & SlaRow)[];
};

export type SlaRow = {
  count: number;
  avg_first_response_sec: number | null;
  avg_resolution_sec: number | null;
  breaches: number;
  breach_rate: number;
};

export class ChatService extends APIService {
  constructor() {
    super("");
  }

  /** Read the chat plugin config (enabled + backend URLs) from the Plane API. */
  async getConfig(workspaceSlug: string): Promise<ChatConfig> {
    return this.get(`/api/workspaces/${workspaceSlug}/chat-config/`)
      .then((r) => {
        const d = r?.data ?? {};
        // The chat always sits behind the SAME nginx proxy as the app (paths
        // /chat-api and /chat-ws). So we ALWAYS resolve against the current origin
        // and never trust a stored host — otherwise a config saved as
        // "http://localhost/chat-api" breaks the moment the app is opened from a
        // real domain (requests go to localhost → 401 / no cookie).
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        const host = typeof window !== "undefined" ? window.location.host : "localhost";
        const hostname = typeof window !== "undefined" ? window.location.hostname : "localhost";
        const isHttps = typeof window !== "undefined" && window.location.protocol === "https:";
        const isLocal = hostname === "localhost" || hostname === "127.0.0.1";

        // API: same-origin proxy. Honor only a custom PATH from the stored config.
        let apiPath = "/chat-api";
        try {
          if (d.api_url)
            apiPath =
              (new URL(d.api_url, origin || "http://localhost").pathname || "/chat-api").replace(/\/$/, "") ||
              "/chat-api";
        } catch {
          /* keep default */
        }
        const api_url = `${origin}${apiPath}`;

        // WS: on localhost dev go DIRECTLY to the backend (:8002) — nginx WS
        // proxying can loop on the HTTP Upgrade. Behind a real domain, :8002 isn't
        // exposed, so go through the proxy (/chat-ws). Always match the page scheme.
        const scheme = isHttps ? "wss" : "ws";
        let ws_url = isLocal ? `${scheme}://${hostname}:8002/ws` : `${scheme}://${host}/chat-ws`;
        if (isHttps && ws_url.startsWith("ws://")) ws_url = `wss://${ws_url.slice(5)}`;

        return {
          enabled: Boolean(d.enabled),
          api_url,
          ws_url,
        };
      })
      .catch((e) => {
        throw e?.response?.data;
      });
  }

  /** Opens the ticket from the conversation, with transcript and files (api-ts). */
  async createChamadoFromChat(
    workspaceSlug: string,
    projectId: string,
    data: NovoChamadoDoChat
  ): Promise<ChamadoDoChat> {
    return this.post(`/api/workspaces/${workspaceSlug}/projects/${projectId}/inbox-issues/from-chat/`, data)
      .then((r) => r?.data)
      .catch((e) => {
        throw e?.response?.data;
      });
  }

  async updateConfig(workspaceSlug: string, data: Partial<ChatConfig>): Promise<ChatConfig> {
    return this.patch(`/api/workspaces/${workspaceSlug}/chat-config/`, data)
      .then((r) => r?.data)
      .catch((e) => {
        throw e?.response?.data;
      });
  }
}

// ── Direct chat-backend helpers (use the configured api_url) ──────────────────

/** Call to the chat-backend with the Plane cookie; the error comes as the response JSON. */
export function chatRequest(apiUrl: string) {
  const base = apiUrl.replace(/\/$/, "");
  return async (path: string, init?: RequestInit) => {
    const res = await fetch(base + path, { credentials: "include", ...init });
    if (!res.ok) throw await res.json().catch(() => ({ detail: res.statusText }));
    return res.json();
  };
}

export function chatApi(apiUrl: string) {
  const base = apiUrl.replace(/\/$/, "");
  const req = chatRequest(apiUrl);
  return {
    base,
    listSessions: (
      slug: string,
      status?: string,
      busca?: string,
      canal?: string
    ): Promise<{ results: ChatSession[] }> => {
      // `q` goes to the server because the closed tab started bringing only the current
      // day: without it, searching for yesterday's protocol would find nothing.
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (busca?.trim()) params.set("q", busca.trim());
      // `phone` (calls) or `whatsapp,native` (conversations).
      if (canal) params.set("channel", canal);
      const query = params.toString();
      return req(`/workspaces/${slug}/sessions/${query ? `?${query}` : ""}`);
    },
    history: (sessionId: string): Promise<{ session: ChatSession; results: ChatMessage[] }> =>
      req(`/sessions/${sessionId}/messages/`),
    upload: async (sessionId: string, file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return req(`/sessions/${sessionId}/upload/`, { method: "POST", body: fd });
    },
    startWhatsapp: (slug: string, contactId: string, message?: string) =>
      req(`/workspaces/${slug}/sessions/whatsapp/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact_id: contactId, message }),
      }),
    attendants: (slug: string): Promise<{ results: ChatAttendant[] }> => req(`/workspaces/${slug}/attendants/`),
    transfer: (slug: string, sessionId: string, toUserId: string): Promise<ChatSession> =>
      req(`/workspaces/${slug}/sessions/${sessionId}/transfer/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to_user_id: toUserId }),
      }),
    contacts: (slug: string, search = ""): Promise<any[]> =>
      req(`/workspaces/${slug}/config/contacts/${search ? `?search=${encodeURIComponent(search)}` : ""}`),
    createContact: (slug: string, data: { name?: string; phone?: string; email?: string }) =>
      req(`/workspaces/${slug}/config/contacts/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    mediaUrl: (key: string | null, mime?: string | null) =>
      key
        ? key.startsWith("ext:")
          ? key.slice(4)
          : `${base}/media/${key}${mime ? `?mime=${encodeURIComponent(mime)}` : ""}`
        : null,

    // ── config registries (EVERYTHING configurable) ──
    getBot: (slug: string) => req(`/workspaces/${slug}/config/bot/`),
    saveBot: (slug: string, data: any) => req(`/workspaces/${slug}/config/bot/`, jsonPatch(data)),
    listMenu: (slug: string) => req(`/workspaces/${slug}/config/menu/`),
    createMenu: (slug: string, data: any) => req(`/workspaces/${slug}/config/menu/`, jsonPost(data)),
    updateMenu: (slug: string, id: string, data: any) => req(`/workspaces/${slug}/config/menu/${id}/`, jsonPatch(data)),
    deleteMenu: (slug: string, id: string) => req(`/workspaces/${slug}/config/menu/${id}/`, { method: "DELETE" }),
    listFlows: (slug: string) => req(`/workspaces/${slug}/config/flows/`),
    createFlow: (slug: string, data: any) => req(`/workspaces/${slug}/config/flows/`, jsonPost(data)),
    updateFlow: (slug: string, id: string, data: any) =>
      req(`/workspaces/${slug}/config/flows/${id}/`, jsonPatch(data)),
    deleteFlow: (slug: string, id: string) => req(`/workspaces/${slug}/config/flows/${id}/`, { method: "DELETE" }),
    /** Destinations of the bot's "action" step (ombudsman, résumé, manager's email). */
    listDestinos: (slug: string): Promise<ChatDestino[]> => req(`/workspaces/${slug}/config/bot/destinos/`),
    listQueues: (slug: string) => req(`/workspaces/${slug}/config/queues/`),
    createQueue: (slug: string, name: string) => req(`/workspaces/${slug}/config/queues/`, jsonPost({ name })),
    deleteQueue: (slug: string, id: string) => req(`/workspaces/${slug}/config/queues/${id}/`, { method: "DELETE" }),
    setQueueMembers: (slug: string, id: string, userIds: string[]) =>
      req(`/workspaces/${slug}/config/queues/${id}/members/`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_ids: userIds }),
      }),
    getSchedules: (slug: string, userId: string) => req(`/workspaces/${slug}/config/schedules/${userId}/`),
    saveSchedules: (slug: string, userId: string, data: any) =>
      req(`/workspaces/${slug}/config/schedules/${userId}/`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    getProvider: (slug: string) => req(`/workspaces/${slug}/config/provider/`),
    saveProvider: (slug: string, data: any) => req(`/workspaces/${slug}/config/provider/`, jsonPatch(data)),
    listAttendantStatus: (slug: string): Promise<{ user_id: string; is_invisible: boolean }[]> =>
      req(`/workspaces/${slug}/config/attendants/status/`),
    setAttendantVisibility: (slug: string, userId: string, isInvisible: boolean) =>
      req(`/workspaces/${slug}/config/attendants/${userId}/visibility/`, jsonPatch({ is_invisible: isInvisible })),
    dashboard: (
      slug: string
    ): Promise<{
      totals: { active: number; queued: number; bot: number; closed_today: number };
      online: string[];
      attendants: { user_id: string; online: boolean; invisible: boolean; active_chats: number; today_chats: number }[];
    }> => req(`/workspaces/${slug}/dashboard/`),
    ratingsReport: (slug: string): Promise<RatingsReport> => req(`/workspaces/${slug}/reports/ratings/`),

    // ── lifecycle (src/ciclo-de-vida/rotas.ts of the chat-backend) ──
    closeSession: (slug: string, sessionId: string, dados: DadosDoEncerramento): Promise<ChatSession> =>
      req(`/workspaces/${slug}/sessions/${sessionId}/close/`, jsonPost(dados)),
    pauseSession: (slug: string, sessionId: string): Promise<ChatSession> =>
      req(`/workspaces/${slug}/sessions/${sessionId}/pause/`, { method: "POST" }),
    resumeSession: (slug: string, sessionId: string): Promise<ChatSession> =>
      req(`/workspaces/${slug}/sessions/${sessionId}/resume/`, { method: "POST" }),
    resendMessage: (slug: string, messageId: string): Promise<ChatMessage> =>
      req(`/workspaces/${slug}/messages/${messageId}/resend/`, { method: "POST" }),
    linkChamado: (slug: string, sessionId: string, issueId: string): Promise<ChatSession> =>
      req(`/workspaces/${slug}/sessions/${sessionId}/chamado/`, jsonPost({ issue_id: issueId })),
    closeReasons: (slug: string): Promise<{ results: ChatMotivo[] }> => req(`/workspaces/${slug}/close-reasons/`),

    // ── service reports (src/relatorios/rotas.ts of the chat-backend) ──
    relatorioDeAtendimentos: (slug: string, filtro: FiltroDeAtendimentos): Promise<RelatorioDeAtendimentos> =>
      req(`/workspaces/${slug}/reports/atendimentos/${buildQuery(filtro)}`),
    registros: (
      slug: string,
      filtro: FiltroDeAtendimentos
    ): Promise<{ de: string; ate: string; limite: number; results: RegistroDeAtendimento[] }> =>
      req(`/workspaces/${slug}/registros/${buildQuery(filtro)}`),
    slaReport: (slug: string, days = 30): Promise<SlaReport> => req(`/workspaces/${slug}/reports/sla/?days=${days}`),
  };
}

/** Only the filled-in filters go in the URL. */
export function buildQuery(filtro: Record<string, string | undefined>): string {
  const params = new URLSearchParams(
    Object.entries(filtro).filter((par): par is [string, string] => Boolean(par[1]))
  ).toString();
  return params ? `?${params}` : "";
}

function jsonPost(data: any): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}
function jsonPatch(data: any): RequestInit {
  return { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}
