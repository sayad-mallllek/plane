import type { ModalConfig, DrawerConfig, ConfirmConfig } from "../types";

type UiEventPayload =
  | { event: "modal:open"; config: ModalConfig }
  | { event: "modal:close" }
  | { event: "drawer:open"; config: DrawerConfig }
  | { event: "drawer:close" }
  | { event: "confirm:open"; config: ConfirmConfig };

function emit(payload: UiEventPayload) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("widget:ui", { detail: { source: "widget-sdk", ...payload } }));
  window.parent.postMessage({ source: "widget-sdk", ...payload }, "*");
}

/**
 * UI requests to the platform: modal, drawer and confirmation. Fires the
 * `widget:ui` event. No permission needed.
 */
export const uiApi = {
  /**
   * Opens a modal.
   * @param config Title, content and size.
   * @returns `{ close }` to close the modal from the widget.
   * @example
   * const modal = uiApi.modal({ title: "Details", content: "Ticket SUP-42" });
   * modal.close();
   */
  modal(config: ModalConfig): { close: () => void } {
    emit({ event: "modal:open", config });
    return { close: () => emit({ event: "modal:close" }) };
  },

  /**
   * Opens a side drawer.
   * @param config Title, content and side.
   * @returns `{ close }` to close the drawer from the widget.
   * @example
   * uiApi.drawer({ title: "Filters", content: "...", position: "right" });
   */
  drawer(config: DrawerConfig): { close: () => void } {
    emit({ event: "drawer:open", config });
    return { close: () => emit({ event: "drawer:close" }) };
  },

  /**
   * Asks the person for confirmation.
   * @param config Question, labels and what to do on each answer.
   * @example
   * uiApi.confirm({ title: "Clear filters?", message: "Saved filters will be deleted.", onConfirm: () => storageApi.clear() });
   */
  confirm(config: ConfirmConfig): void {
    emit({ event: "confirm:open", config });
  },
};
