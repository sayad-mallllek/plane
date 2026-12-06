/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useMemo } from "react";
// plane imports
import type { IWorkItemFilterInstance } from "@plane/shared-state";
import { COLLECTION_OPERATOR, LOGICAL_OPERATOR } from "@plane/types";
import type { TPessoaFilterProperty } from "@plane/utils";
import { isCurrentUserSelected, resolvePessoaFilterAction, toPessoaList } from "@plane/utils";
// store hooks
import { useUser } from "@/hooks/store/user";

export type TPessoaFilter = {
  /** `false` when there is no filter set up or the user has not loaded yet. */
  isAvailable: boolean;
  isActive: boolean;
  toggle: () => void;
};

/**
 * Turns the current user on/off in a person condition **without erasing the rest of the
 * filter**. Serves the two shortcuts of the bar: "My tickets" (`assignee_id`) and
 * "Abertos por mim" (`created_by_id`).
 *
 * The difference from the menu templates is this: the template replaces everything
 * that is applied, while these buttons only add (or remove) you from the
 * condition. You can combine the department cut with "only mine", which is
 * exactly the case for whoever wants to stop looking at other people's work.
 *
 * The decision itself lives in `@plane/utils` (`resolvePessoaFilterAction`), where it is
 * tested; here we only apply the result to the store.
 */
export const usePessoaFilter = (
  filter: IWorkItemFilterInstance | undefined,
  property: TPessoaFilterProperty
): TPessoaFilter => {
  const { data: currentUser } = useUser();
  const currentUserId = currentUser?.id;

  const condition = useMemo(
    () => filter?.allConditions.find((c) => c.property === property),
    [filter?.allConditions, property]
  );

  const values = useMemo(() => toPessoaList(condition?.value), [condition?.value]);

  const toggle = useCallback(() => {
    if (!filter) return;
    const acao = resolvePessoaFilterAction(values, currentUserId, !!condition);

    if (acao.type === "add") {
      filter.addCondition(LOGICAL_OPERATOR.AND, { property, operator: COLLECTION_OPERATOR.IN, value: acao.values }, false);
      filter.toggleVisibility(true);
      return;
    }
    if (!condition) return;
    if (acao.type === "remove") filter.removeCondition(condition.id);
    if (acao.type === "update") filter.updateConditionValue(condition.id, acao.values);
  }, [filter, currentUserId, condition, values, property]);

  return {
    isAvailable: !!filter && !!currentUserId,
    isActive: isCurrentUserSelected(values, currentUserId),
    toggle,
  };
};
