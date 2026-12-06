type NotificationType = "success" | "error" | "warning" | "info";

function emit(type: NotificationType, message: string) {
  if (typeof window === "undefined") return;
  // The platform listens in the same window; postMessage covers a widget opened in an iframe.
  window.parent.postMessage({ source: "widget-sdk", event: "notification", type, message }, "*");
  window.dispatchEvent(new CustomEvent("widget:notification", { detail: { type, message } }));
}

/**
 * Notices (toasts) shown by the platform. Fires the
 * `widget:notification` event. No permission needed.
 */
export const notificationsApi = {
  /**
   * Success notice.
   * @param message Short text for the person.
   * @example
   * notificationsApi.success("Filter saved.");
   */
  success: (message: string) => emit("success", message),
  /**
   * Error notice.
   * @param message What happened and what to do.
   * @example
   * notificationsApi.error("Could not load the tickets. Try again.");
   */
  error: (message: string) => emit("error", message),
  /**
   * Warning notice.
   * @param message Short text for the person.
   * @example
   * notificationsApi.warning("There are tickets with no assignee.");
   */
  warning: (message: string) => emit("warning", message),
  /**
   * Info notice.
   * @param message Short text for the person.
   * @example
   * notificationsApi.info("List updated.");
   */
  info: (message: string) => emit("info", message),
};
