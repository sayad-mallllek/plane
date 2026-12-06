/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "next/navigation";
// plane imports
import { cn, getEditorAssetSrc, isEmptyHtmlString, sanitizeHTMLForPrint } from "@plane/utils";
// local imports
import { resolveEditorImages } from "./editor-images";

type Props = {
  html?: string | null;
  fallback?: string;
  className?: string;
};

/**
 * Renders editor HTML inside a print document, keeping only
 * the formatting that makes sense on paper. The editor's images go along with it.
 */
export const PrintHtml = function PrintHtml(props: Props) {
  const { html, fallback = "—", className } = props;
  const { workspaceSlug } = useParams();

  if (!html || isEmptyHtmlString(html)) return <p className={className}>{fallback}</p>;

  return (
    <div
      className={cn("print-rich-text", className)}
      dangerouslySetInnerHTML={{
        __html: sanitizeHTMLForPrint(
          // The asset route at the workspace level also serves project assets.
          resolveEditorImages(html, (assetId) =>
            getEditorAssetSrc({ assetId, workspaceSlug: workspaceSlug?.toString() ?? "" })
          )
        ),
      }}
    />
  );
};
