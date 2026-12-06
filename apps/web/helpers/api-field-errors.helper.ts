/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** API write error: `detail` for the notice and `errors` for the fields. */
export type TApiError = {
  detail?: string;
  errors?: { path: string; message: string }[];
};

export type TSetFieldError = (path: string, message: string) => void;

/**
 * Puts each API error on the field of the same name and returns the general message
 * for the notice. The rejected field may be out of view; the notice says what
 * happened and the field says where.
 */
export function applyApiFieldErrors(
  error: unknown,
  setFieldError: TSetFieldError | undefined,
  fallback: string
): string {
  const apiError = (error ?? {}) as TApiError;
  for (const item of apiError.errors ?? []) setFieldError?.(item.path, item.message);
  return apiError.detail || fallback;
}
