import { useParams } from "next/navigation";
import { RichTextEditor } from "@/components/editor/rich-text/editor";
import { useWorkspace } from "@/hooks/store/use-workspace";

/** Image and attachment are left out: the portal only shows formatted text. */
const EXTENSOES_SEM_MIDIA = ["image", "attachment"] as const;

const semMidia = async (): Promise<string> => {
  throw new Error("The customer reply cannot include an image or attachment.");
};

type Props = {
  /** Change the `key` to start blank: leftover text would go to the wrong customer. */
  id: string;
  onChange: (html: string) => void;
  placeholder?: string;
};

/**
 * The editor for the reply that goes to whoever asked (portal or bell). Rich text without
 * media; the server cleans the HTML using the portal allow list.
 */
export function EditorDeResposta({ id, onChange, placeholder }: Props) {
  const { workspaceSlug } = useParams();
  const { currentWorkspace } = useWorkspace();
  return (
    <RichTextEditor
      key={id}
      editable
      id={`resposta-${id}`}
      initialValue="<p></p>"
      workspaceSlug={workspaceSlug?.toString() ?? ""}
      workspaceId={currentWorkspace?.id ?? ""}
      dragDropEnabled={false}
      disabledExtensions={[...EXTENSOES_SEM_MIDIA]}
      onChange={(_json: object, html: string) => onChange(html)}
      placeholder={placeholder ?? "Describe what was done, in language the requester can understand."}
      searchMentionCallback={async () => ({})}
      uploadFile={semMidia}
      duplicateFile={semMidia}
      containerClassName="min-h-40 rounded-md border border-strong bg-layer-1"
    />
  );
}
