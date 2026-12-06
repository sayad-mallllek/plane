/**
 * Pure rules for the closing done by the agent (`popChatAt_fimchatmot.php`
 * of the SAC): required entity and reason type coming from the configurable catalog.
 */

export type MotivoDoCatalogo = { key: string; label: string };

const toChave = (rotulo: string): string =>
  rotulo
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

/** Reads the catalog stored in `BotConfig.closeReasons`, tolerating garbage. */
export function parseCatalogoDeMotivos(valor: unknown): MotivoDoCatalogo[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((item) => {
    const rotulo = typeof item?.label === "string" ? item.label.trim() : "";
    if (!rotulo) return [];
    const chave = typeof item.key === "string" && item.key.trim() ? item.key.trim() : toChave(rotulo);
    return [{ key: chave, label: rotulo }];
  });
}

export type EntradaDoEncerramento = {
  entityId: string | null;
  motivo: string | null;
  catalogo: MotivoDoCatalogo[];
};

/** Null when it can close; otherwise, the message for the agent. */
export function validateEncerramento({ entityId, motivo, catalogo }: EntradaDoEncerramento): string | null {
  if (!entityId) return "Enter the entity to close.";
  if (motivo && !catalogo.some((m) => m.label === motivo)) return "Choose a reason from the list.";
  return null;
}
