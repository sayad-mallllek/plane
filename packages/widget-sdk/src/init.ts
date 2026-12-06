import { configureHttp } from "./http";
import { configureStorage } from "./api/storage";
import { workerItemsApi } from "./api/worker-items";
import { intakesApi } from "./api/intakes";
import { actionsApi } from "./api/actions";
import { statsApi } from "./api/stats";
import { usersApi } from "./api/users";
import { entitiesApi } from "./api/entities";
import { storageApi } from "./api/storage";
import { notificationsApi } from "./api/notifications";
import { uiApi } from "./api/ui";
import type { SDKInitOptions } from "./types";

/** The initialized SDK, also available at `window.WidgetSDK`. */
export interface WidgetSDKInstance {
  /** Id of the widget the SDK was initialized with. */
  __widgetId: string;
  /** Same as `workerItemsApi`. */
  workerItems: typeof workerItemsApi;
  /** Same as `intakesApi`. */
  intakes: typeof intakesApi;
  /** Same as `actionsApi`. */
  actions: typeof actionsApi;
  /** Same as `statsApi`. */
  stats: typeof statsApi;
  /** Same as `usersApi`. */
  users: typeof usersApi;
  /** Same as `entitiesApi`. */
  entities: typeof entitiesApi;
  /** Same as `storageApi`. */
  storage: typeof storageApi;
  /** Same as `notificationsApi`. */
  notifications: typeof notificationsApi;
  /** Same as `uiApi`. */
  ui: typeof uiApi;
}

declare global {
  interface Window {
    WidgetSDK: WidgetSDKInstance;
  }
}

/**
 * Configures the SDK: platform origin, widget id (X-Widget-Id header)
 * and open space (`workspace_slug` of every call). On the home page the platform
 * calls it for you before mounting the widget; call it only in development and in
 * tests, or outside the home page.
 * @param options Origin, widget id and space.
 * @returns The initialized SDK, also stored at `window.WidgetSDK`.
 * @example
 * initializeSDK({ baseUrl: window.location.origin, widgetId: "dev", workspaceSlug: "quality" });
 */
export function initializeSDK(options: SDKInitOptions): WidgetSDKInstance {
  configureHttp(options.baseUrl, options.widgetId, options.workspaceSlug);
  configureStorage(options.widgetId);

  const sdk: WidgetSDKInstance = {
    __widgetId: options.widgetId,
    workerItems: workerItemsApi,
    intakes: intakesApi,
    actions: actionsApi,
    stats: statsApi,
    users: usersApi,
    entities: entitiesApi,
    storage: storageApi,
    notifications: notificationsApi,
    ui: uiApi,
  };

  if (typeof window !== "undefined") {
    window.WidgetSDK = sdk;
  }

  return sdk;
}
