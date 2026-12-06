/**
 * Who writes in a conversation: only the agent who owns it.
 *
 * `chat.ver_todas` opens other people's conversations for READING (management, audit).
 * Before, whoever opened it could also reply, and the message went out to the customer as
 * if the conversation had changed hands without a transfer. To take over
 * someone else's conversation the way is the transfer, which leaves a trail.
 *
 * A conversation with no owner (queue, bot) keeps accepting replies from whoever can see it.
 */

type SessaoComDono = { assignedAttendantId: string | null };

export const SO_O_DONO_ESCREVE = "This conversation belongs to another agent. You can read it, but not reply.";

export const isConversaDeOutroAtendente = (sessao: SessaoComDono, userId: string): boolean =>
  sessao.assignedAttendantId !== null && sessao.assignedAttendantId !== userId;
