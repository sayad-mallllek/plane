/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { AppError } from "@/lib/errors";
import type { HocusPocusServerContext, TDocumentTypes } from "@/types";
// services
import type { PageService } from "./extended.service";
import { ProjectPageService } from "./project-page.service";
import { WorkspacePageService } from "./workspace-page.service";

/** One service per document type: a new type is one line here. */
const PAGE_SERVICE_FACTORIES: Record<TDocumentTypes, (context: HocusPocusServerContext) => PageService> = {
  project_page: (context) =>
    new ProjectPageService({
      workspaceSlug: context.workspaceSlug,
      projectId: context.projectId,
      cookie: context.cookie,
    }),
  workspace_page: (context) =>
    new WorkspacePageService({
      workspaceSlug: context.workspaceSlug,
      cookie: context.cookie,
    }),
};

export const getPageService = (documentType: TDocumentTypes, context: HocusPocusServerContext) => {
  const factory = PAGE_SERVICE_FACTORIES[documentType];
  if (!factory) throw new AppError(`Invalid document type ${documentType} provided.`);
  return factory(context);
};

/** A page with a system speaks through the system tree; without a system, it belongs to the wiki. */
export const getDocumentTypeForProject = (projectId: string | null | undefined): TDocumentTypes =>
  projectId ? "project_page" : "workspace_page";
