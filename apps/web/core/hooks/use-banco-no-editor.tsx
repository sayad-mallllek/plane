/**
 * The "/banco" command and the attached bank block, for every web editor (rich and
 * comment). The block is always added (otherwise text that already has a bank would lose its
 * block); the "/" item only when the backup manager is active.
 */
import { useMemo, useState } from "react";
import { Database } from "lucide-react";
import { createBancoAnexoExtension, insertBancoAnexo } from "@plane/editor";
import type { TSlashCommandExtraOption } from "@plane/editor";
import { BancoAnexado } from "@/components/banco-anexo/banco-anexado";
import { useActivePlugins } from "@/hooks/use-plugins";
import { SeletorDeBancoModal } from "@/components/banco-anexo/seletor-de-banco-modal";
import { SeletorDeBanco } from "@/store/seletor-de-banco.store";

const SLUG_DO_PLUGIN_DE_BACKUPS = "backup-manager";

const buildItemDoBanco = (seletor: SeletorDeBanco): TSlashCommandExtraOption => ({
  commandKey: "banco-anexo",
  key: "banco-anexo",
  title: "Database",
  description: "Attach a customer database",
  searchTerms: ["banco", "backup", "bkp", "base"],
  icon: <Database className="size-3.5" />,
  section: "general",
  pushAfter: "image",
  command: ({ editor, range }) => seletor.open((attrs) => insertBancoAnexo(editor, range, attrs)),
});

export function useBancoNoEditor({ workspaceSlug, projectId }: { workspaceSlug: string; projectId?: string }) {
  const { activePlugins } = useActivePlugins();
  const isPluginAtivo = activePlugins.some((p) => p.slug === SLUG_DO_PLUGIN_DE_BACKUPS);
  const [seletor] = useState(() => new SeletorDeBanco());

  const extensions = useMemo(
    () => [
      createBancoAnexoExtension({
        render: (props) => <BancoAnexado {...props} workspaceSlug={workspaceSlug} projectId={projectId} />,
      }),
    ],
    [workspaceSlug, projectId]
  );
  const slashCommandAdditionalOptions = useMemo(
    () => (isPluginAtivo ? [buildItemDoBanco(seletor)] : []),
    [isPluginAtivo, seletor]
  );
  // Mounted together with the editor: it stays inside the window (modal, peek) that opened it.
  const seletorModal = isPluginAtivo ? <SeletorDeBancoModal seletor={seletor} /> : null;

  return { extensions, slashCommandAdditionalOptions, seletorModal };
}
