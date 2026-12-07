/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// services
import type { ChatMessage, ChatSession } from "@/services/chat.service";
// local imports
import { PrintDocument } from "../print-document";
import { PrintFields, PrintSection } from "../print-section";
import { buildCamposDaAvaliacao } from "./campos-da-avaliacao";

type Props = {
  session: ChatSession;
  messages: ChatMessage[];
  /** `chat.ver_avaliacao`: without it, the customer's score stays out of the printout. */
  canVerAvaliacao: boolean;
};

const SENDER_LABELS: Record<ChatMessage["sender"], string> = {
  client: "Customer",
  bot: "Automated service",
  attendant: "Agent",
  system: "System",
};

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  web: "Chat",
};

const formatDateTime = (value?: string | null) => (value ? new Date(value).toLocaleString("en-US") : "—");

const messageBody = (message: ChatMessage) => {
  if (message.deleted_at) return "(message deleted)";
  if (message.text) return message.text;
  if (message.media_name) return `[attachment] ${message.media_name}`;
  if (message.media_key) return `[${message.type}]`;
  return "—";
};

/** Full transcript of a conversation, ready to print. */
export const ChatTranscriptPrintDocument = function ChatTranscriptPrintDocument(props: Props) {
  const { session, messages, canVerAvaliacao } = props;

  const clientName = session.client_name || session.client_phone || "Conversation";

  return (
    <PrintDocument
      title={`Conversation #${session.protocol}`}
      subtitle={clientName}
      meta={[
        { label: "Channel", value: CHANNEL_LABELS[session.channel] ?? session.channel },
        { label: "Status", value: session.status },
        { label: "Messages", value: String(messages.length) },
        ...(session.issue_label ? [{ label: "Ticket", value: session.issue_label }] : []),
      ]}
    >
      <PrintSection title="Conversation details">
        <PrintFields
          items={[
            { label: "Protocol", value: session.protocol },
            { label: "Customer", value: clientName },
            { label: "Phone", value: session.client_phone ?? "—" },
            { label: "Channel", value: CHANNEL_LABELS[session.channel] ?? session.channel },
            { label: "Status", value: session.status },
            { label: "System", value: session.project_name ?? "—" },
            { label: "Opened on", value: formatDateTime(session.created_at) },
            { label: "Closed on", value: formatDateTime(session.closed_at) },
            { label: "Ticket", value: session.issue_label ?? "—" },
            { label: "Reason", value: session.close_reason ?? "—" },
            { label: "Module", value: session.close_module_name ?? "—" },
            { label: "Abandonment", value: session.abandon_label ?? "—" },
            { label: "Note", value: session.close_note ?? "—" },
            ...buildCamposDaAvaliacao(session, canVerAvaliacao),
          ]}
        />
      </PrintSection>

      <PrintSection title="Transcript">
        {messages.length === 0 ? (
          <p>No messages recorded.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {messages.map((message) => (
              <article key={message.id} className="print-avoid-break border-neutral-200 border-b pb-1 last:border-0">
                <p className="text-neutral-500 text-[9px] font-semibold tracking-wide uppercase">
                  {message.sender_name || SENDER_LABELS[message.sender] || message.sender}
                  <span className="font-normal tracking-normal ml-2 normal-case">
                    {formatDateTime(message.created_at)}
                  </span>
                  {message.edited_at && <span className="font-normal ml-2 normal-case">(edited)</span>}
                </p>
                <p className="whitespace-pre-wrap">{messageBody(message)}</p>
              </article>
            ))}
          </div>
        )}
      </PrintSection>
    </PrintDocument>
  );
};
