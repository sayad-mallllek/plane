/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Page hierarchy (workspace wiki and system pages): the parent, the position
 * among siblings and how many active children it has.
 */
export type TPageExtended = {
  parent_id?: string | null;
  sort_order?: number;
  sub_pages_count?: number;
};

/** A page found by the wiki search (`GET /workspaces/:slug/wiki/search/`). */
export type TWikiSearchResult = {
  id: string;
  name: string;
  parent_id: string | null;
  excerpt: string;
};
