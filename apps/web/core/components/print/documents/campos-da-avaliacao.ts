/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ChatSession } from "@/services/chat.service";

type Avaliacao = Pick<ChatSession, "rating_score" | "rating_comment">;

/**
 * Customer rating fields in the printed transcript. Without
 * `chat.ver_avaliacao` there is no field at all: the server no longer sends the score, and
 * a "—" would imply that the customer did not rate.
 */
export function buildCamposDaAvaliacao(session: Avaliacao, canVerAvaliacao: boolean) {
  if (!canVerAvaliacao) return [];
  return [
    { label: "Rating", value: session.rating_score != null ? String(session.rating_score) : "—" },
    { label: "Rating comment", value: session.rating_comment ?? "—" },
  ];
}
