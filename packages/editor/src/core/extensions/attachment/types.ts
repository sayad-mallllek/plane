/**
 * Editor attachment block: any file (PDF, spreadsheet, video,
 * archive) uploaded to file storage and shown as a
 * card with the name as a link to the file and the size. A video the browser can
 * play appears in the player. Images stay in the image block.
 */
import type { Node } from "@tiptap/core";
import type { TFileHandler } from "@/types";

/** Atributos gravados no HTML (`<attachment-component ...>`). */
export const ATTACHMENT_ATTRIBUTES = {
  ID: "id",
  SOURCE: "src",
  NAME: "name",
  SIZE: "size",
  MIME_TYPE: "mimetype",
  /** Video width in px, adjusted by whoever edits; the height follows the proportion. */
  WIDTH: "width",
} as const;

export type TAttachmentAttributes = {
  id: string | null;
  /** File id in storage; null while the upload has not finished. */
  src: string | null;
  name: string | null;
  size: number | null;
  mimetype: string | null;
  width: number | null;
};

export type InsertAttachmentComponentProps = {
  file?: File;
  pos?: number;
  event: "insert" | "drop";
};

export type AttachmentExtensionOptions = {
  getDownloadSource: TFileHandler["getAssetDownloadSrc"];
  /** Address to display the file on the page (the video player). */
  getSource: TFileHandler["getAssetSrc"];
  upload?: TFileHandler["upload"];
};

export type AttachmentExtensionStorage = {
  /** File dropped into the editor, awaiting upload, by block id. */
  pendingFiles: Map<string, File>;
  /** Blocks inserted by the "/" menu in this tab: they open the file picker once. */
  openPicker: Set<string>;
  maxFileSize: number;
  markdown?: unknown;
};

export type AttachmentExtensionType = Node<AttachmentExtensionOptions, AttachmentExtensionStorage>;
