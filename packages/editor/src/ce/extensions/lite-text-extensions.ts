/**
 * Extra blocks of the comment box. The attachment goes in here so that a file
 * dropped, pasted or chosen in the comment becomes an attachment (video with a player), as
 * already happens in the ticket description.
 */
import type { AnyExtension } from "@tiptap/core";
import { AttachmentExtension } from "@/extensions/attachment";
import type { IEditorProps, TExtensions } from "@/types";

type TLiteTextEditorAdditionalExtensionsProps = Pick<IEditorProps, "fileHandler"> & {
  disabledExtensions: TExtensions[];
  isEditable: boolean;
};

type TRegistro = {
  isEnabled: (disabledExtensions: TExtensions[]) => boolean;
  getExtension: (props: TLiteTextEditorAdditionalExtensionsProps) => AnyExtension;
};

const REGISTRO: TRegistro[] = [
  {
    isEnabled: (disabledExtensions) => !disabledExtensions.includes("attachment"),
    getExtension: ({ fileHandler, isEditable }) => AttachmentExtension({ fileHandler, isEditable }),
  },
];

export const LiteTextEditorAdditionalExtensions = (props: TLiteTextEditorAdditionalExtensionsProps): AnyExtension[] =>
  REGISTRO.filter((registro) => registro.isEnabled(props.disabledExtensions)).map((registro) =>
    registro.getExtension(props)
  );
