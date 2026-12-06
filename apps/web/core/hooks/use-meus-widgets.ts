/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
// hooks
import { useWidgetsInstalados } from "@/hooks/use-widgets-instalados";
// services
import { widgetService } from "@/services/widget.service";

/**
 * "My widgets": upload and remove the widget that only shows on the person's own
 * home. After each change, the grid list is reloaded.
 */
export function useMeusWidgets() {
  const instalados = useWidgetsInstalados();
  const [isUploading, setIsUploading] = useState(false);

  const uploadMeuWidget = async (file: File) => {
    setIsUploading(true);
    try {
      const widget = await widgetService.uploadMine(file);
      await instalados.refetch();
      return widget;
    } finally {
      setIsUploading(false);
    }
  };

  const removeMeuWidget = async (id: string) => {
    await widgetService.removeMine(id);
    await instalados.refetch();
  };

  return { isUploading, uploadMeuWidget, removeMeuWidget };
}
