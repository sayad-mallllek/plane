/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** Stage field in the API error contract (`errors: [{ path, message }]`). */
export const STATE_FIELD = "state_id";

/**
 * Passes to the stage selector only the refusal for its own field. The API requires a
 * comment before changing the stage and returns the reason in this field.
 */
export const buildStateFieldErrorHandler =
  (setMensagem: (mensagem: string) => void) =>
  (path: string, mensagem: string): void => {
    if (path !== STATE_FIELD) return;
    setMensagem(mensagem);
  };
