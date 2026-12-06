/**
 * Translation key for the name of a sidebar item. Most use the one from the
 * catalog (`labelTranslationKey`); the items in this table change name based on the
 * action matrix of whoever is viewing. It applies in the sidebar, the More menu and the
 * navigation customization screen.
 */
import type { IWorkspaceSidebarNavigationItem } from "@plane/constants";
import { readRotuloDaTriagem } from "@/components/inbox/global/rotulo-da-triagem";

type TCan = (action: string) => boolean;

const ROTULO_POR_ITEM: Record<string, (can: TCan) => string> = {
  "global-intake": readRotuloDaTriagem,
};

export const readRotuloDoItemDaBarra = (
  item: Pick<IWorkspaceSidebarNavigationItem, "key" | "labelTranslationKey">,
  can: TCan
): string => ROTULO_POR_ITEM[item.key]?.(can) ?? item.labelTranslationKey;
