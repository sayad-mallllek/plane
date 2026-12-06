/**
 * Attachment block schema, without a view. It is what the `live` server uses to
 * convert HTML into a Yjs document: without the node here, the attachment would vanish from the page.
 */
import { Node, mergeAttributes } from "@tiptap/core";
import type { MarkdownSerializerState } from "@tiptap/pm/markdown";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { CORE_EXTENSIONS } from "@/constants/extension";
import { parseLarguraDoVideo } from "@/helpers/largura-do-video";
import { ATTACHMENT_ATTRIBUTES } from "./types";
import type {
  AttachmentExtensionOptions,
  AttachmentExtensionStorage,
  AttachmentExtensionType,
  InsertAttachmentComponentProps,
  TAttachmentAttributes,
} from "./types";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    [CORE_EXTENSIONS.ATTACHMENT]: {
      insertAttachmentComponent: (props: InsertAttachmentComponentProps) => ReturnType;
    };
  }
}

const NOVO_ANEXO: TAttachmentAttributes = { id: null, src: null, name: null, size: null, mimetype: null, width: null };

/** The size comes back from HTML as text; the block works with a number. */
const parseSize = (element: HTMLElement) => {
  const valor = Number(element.getAttribute(ATTACHMENT_ATTRIBUTES.SIZE));
  return Number.isFinite(valor) && valor > 0 ? valor : null;
};

export const AttachmentExtensionConfig: AttachmentExtensionType = Node.create<
  AttachmentExtensionOptions,
  AttachmentExtensionStorage
>({
  name: CORE_EXTENSIONS.ATTACHMENT,
  group: "block",
  atom: true,

  addAttributes() {
    return {
      [ATTACHMENT_ATTRIBUTES.ID]: { default: NOVO_ANEXO.id },
      [ATTACHMENT_ATTRIBUTES.SOURCE]: { default: NOVO_ANEXO.src },
      [ATTACHMENT_ATTRIBUTES.NAME]: { default: NOVO_ANEXO.name },
      [ATTACHMENT_ATTRIBUTES.SIZE]: { default: NOVO_ANEXO.size, parseHTML: parseSize },
      [ATTACHMENT_ATTRIBUTES.MIME_TYPE]: { default: NOVO_ANEXO.mimetype },
      [ATTACHMENT_ATTRIBUTES.WIDTH]: {
        default: NOVO_ANEXO.width,
        parseHTML: (element: HTMLElement) => parseLarguraDoVideo(element.getAttribute(ATTACHMENT_ATTRIBUTES.WIDTH)),
      },
    };
  },

  addStorage() {
    return {
      pendingFiles: new Map(),
      openPicker: new Set(),
      maxFileSize: 0,
      // Copied Markdown carries only the file name.
      markdown: {
        serialize(state: MarkdownSerializerState, node: ProseMirrorNode) {
          state.write(`Attachment: ${(node.attrs as TAttachmentAttributes).name ?? "file"}`);
          state.closeBlock(node);
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: "attachment-component" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["attachment-component", mergeAttributes(HTMLAttributes)];
  },
});
