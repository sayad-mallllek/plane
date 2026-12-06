/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { checkEmailValidity } from "@plane/utils";

// Same rule as api-ts (modules/auth): with @ it is an email; without @, a username.
const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,60}$/;

export function isLoginIdentifierValid(value: string): boolean {
  const identifier = value.trim();
  return identifier.includes("@") ? checkEmailValidity(identifier) : USERNAME_RE.test(identifier);
}
