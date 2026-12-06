/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Command } from "cmdk";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// plane imports
import type { IWorkspaceSearchResults } from "@plane/types";
// hooks
import { useAppRouter } from "@/hooks/use-app-router";
// helpers
import { PowerKModalCommandItem } from "./command-item";
import { POWER_K_SEARCH_RESULTS_GROUPS_MAP } from "./search-results-map";

type Props = {
  closePalette: () => void;
  results: IWorkspaceSearchResults;
};

export const PowerKModalSearchResults = observer(function PowerKModalSearchResults(props: Props) {
  const { closePalette, results } = props;
  // router
  const router = useAppRouter();
  const { projectId: routerProjectId } = useParams();
  // derived values
  const projectId = routerProjectId?.toString();

  return (
    <>
      {Object.keys(results.results).map((key) => {
        const section = results.results[key as keyof typeof results.results];
        const currentSection = POWER_K_SEARCH_RESULTS_GROUPS_MAP[key as keyof typeof POWER_K_SEARCH_RESULTS_GROUPS_MAP];

        if (!currentSection) return null;
        if (section.length <= 0) return null;

        return (
          // forceMount: these results already came filtered by the server. The
          // cmdk filter is a raw "contains" over `value`, so it discarded
          // everything that matched on a field that is not in the item's text — it was what
          // made the search by legacy number ("500-2026") vanish: the server found the
          // chamado e o navegador o escondia.
          <Command.Group key={key} heading={currentSection.title} forceMount>
            {section.map((item) => {
              let value = `${key}-${item?.id}-${item.name}`;

              if ("project__identifier" in item) {
                value = `${value}-${item.project__identifier}`;
              }

              if ("sequence_id" in item) {
                value = `${value}-${item.sequence_id}`;
              }

              // The key the person copies from the screen is composite ("ALMOXA-954"), and it is
              // what goes into the search box. It is made explicit in `value` so
              // that the cmdk filter agrees with the server instead of just being
              // bypassed by `forceMount`.
              if ("project__identifier" in item && "sequence_id" in item) {
                value = `${value}-${item.project__identifier}-${item.sequence_id}`;
              }

              if ("legacy_ticket_number" in item && item.legacy_ticket_number) {
                value = `${value}-${item.legacy_ticket_number}`;
              }

              // Annual number ("12-2026"): same reason as the composite key above.
              if ("ticket_number" in item && item.ticket_number) {
                value = `${value}-${item.ticket_number}`;
              }

              return (
                <PowerKModalCommandItem
                  key={item.id}
                  forceMount
                  label={currentSection.itemName(item)}
                  icon={currentSection.icon}
                  onSelect={() => {
                    closePalette();
                    router.push(currentSection.path(item, projectId));
                    // const itemProjectId =
                    //   item?.project_id ||
                    //   (Array.isArray(item?.project_ids) && item?.project_ids?.length > 0
                    //     ? item?.project_ids[0]
                    //     : undefined);
                    // if (itemProjectId) openProjectAndScrollToSidebar(itemProjectId);
                  }}
                  value={value}
                />
              );
            })}
          </Command.Group>
        );
      })}
    </>
  );
});
