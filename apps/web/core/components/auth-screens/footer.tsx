/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Footer of the authentication screens.
 *
 * The original version carried Plane social proof (Zerodha, Sony, Dolby,
 * Accenture) and "more than 10,000 teams" - customers and numbers that are not ours.
 * Only the product signature remains.
 */
export function AuthFooter() {
  return (
    <div className="flex flex-col items-center gap-2">
      <span className="text-13 text-tertiary">Avião · Ticket and service management</span>
    </div>
  );
}
