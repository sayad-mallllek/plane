/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TIssueActivity } from "@plane/types";

export const getRelationActivityContent = (activity: TIssueActivity | undefined): string | undefined => {
  if (!activity) return;

  switch (activity.field) {
    case "blocking":
      return activity.old_value === ""
        ? `marked this ticket as blocking ticket `
        : `removed blocked ticket `;
    case "blocked_by":
      return activity.old_value === ""
        ? `marked this ticket as blocked by `
        : `removed the block on this ticket by ticket `;
    case "duplicate":
      return activity.old_value === ""
        ? `marked this ticket as a duplicate of `
        : `removed this ticket as a duplicate of `;
    case "relates_to":
      return activity.old_value === "" ? `marked this ticket as related to ` : `removed the relation with `;
  }

  return;
};
