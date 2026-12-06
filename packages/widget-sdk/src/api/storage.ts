let _widgetId = "";

export function configureStorage(widgetId: string) {
  _widgetId = widgetId;
}

function key(k: string) {
  return `widget:${_widgetId}:${k}`;
}

/**
 * Local storage of the widget in the browser (localStorage), separated per
 * widget: one widget's keys do not collide with another's. It stays in this
 * browser only; it is not synced across devices. No permission needed.
 */
export const storageApi = {
  /**
   * Saves a value (serialized as JSON). A full quota is silently ignored.
   * @param k Key, without prefix.
   * @param value Any JSON-serializable value.
   * @example
   * storageApi.set("filtro", { status: "started" });
   */
  set(k: string, value: unknown): void {
    try {
      localStorage.setItem(key(k), JSON.stringify(value));
    } catch {
      // localStorage quota full: the widget carries on without saving.
    }
  },

  /**
   * Reads a saved value.
   * @param k Key, without prefix.
   * @returns The value, or null if it does not exist or is not valid JSON.
   * @example
   * const filtro = storageApi.get<{ status: string }>("filtro");
   */
  get<T = unknown>(k: string): T | null {
    try {
      const raw = localStorage.getItem(key(k));
      return raw !== null ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },

  /**
   * Deletes a key.
   * @param k Key, without prefix.
   * @example
   * storageApi.remove("filtro");
   */
  remove(k: string): void {
    localStorage.removeItem(key(k));
  },

  /**
   * Deletes all keys of this widget, without touching other widgets'.
   * @example
   * storageApi.clear();
   */
  clear(): void {
    const prefix = `widget:${_widgetId}:`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(prefix)) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  },
};
