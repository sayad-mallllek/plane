/**
 * Which block a file becomes when it enters the editor (dropped, pasted or chosen)
 * and how the attachment block shows it.
 *
 * An image the image block can display becomes an image. Everything else becomes an attachment, with no
 * list of allowed types: the attachment is a link to the file, so there is no
 * format it cannot show. A video the browser can play gets the player.
 */
import { ACCEPTED_IMAGE_MIME_TYPES } from "@/constants/config";

export const EDITOR_FILE_KIND = { IMAGE: "image", ATTACHMENT: "attachment" } as const;
export type EditorFileKind = (typeof EDITOR_FILE_KIND)[keyof typeof EDITOR_FILE_KIND];

export const ATTACHMENT_VIEW = { VIDEO: "video", FILE: "file" } as const;
export type AttachmentView = (typeof ATTACHMENT_VIEW)[keyof typeof ATTACHMENT_VIEW];

/** Videos browsers play directly in a `<video>`. */
export const PLAYABLE_VIDEO_MIME_TYPES = ["video/mp4", "video/webm", "video/ogg", "video/quicktime"];

type FileKindOptions = { isImageEnabled: boolean };

export const resolveEditorFileKind = (file: Pick<File, "type">, { isImageEnabled }: FileKindOptions): EditorFileKind =>
  isImageEnabled && ACCEPTED_IMAGE_MIME_TYPES.includes(file.type)
    ? EDITOR_FILE_KIND.IMAGE
    : EDITOR_FILE_KIND.ATTACHMENT;

export const resolveAttachmentView = (mimeType: string | null): AttachmentView =>
  PLAYABLE_VIDEO_MIME_TYPES.includes(mimeType ?? "") ? ATTACHMENT_VIEW.VIDEO : ATTACHMENT_VIEW.FILE;

/**
 * Files dropped onto a block (an image block, for example): those of the same type as the
 * block go into it; the others become the right block for them, instead of being
 * rejected as an "invalid type".
 */
export const splitFilesByKind = <T extends Pick<File, "type">>(files: T[], kind: EditorFileKind) => {
  const isSameKind = (file: T) => resolveEditorFileKind(file, { isImageEnabled: true }) === kind;
  return { sameKind: files.filter(isSameKind), otherKind: files.filter((file) => !isSameKind(file)) };
};

/**
 * Video has its own lane: a screen recording of the problem easily exceeds the instance
 * limit (5 MB by default). The same cap as the customer portal.
 */
export const VIDEO_SIZE_LIMIT = 100 * 1024 * 1024;

const isVideo = (file: Pick<File, "type">) => file.type.startsWith("video/");

/** Maximum file size: the instance limit, or the video limit when it is larger. */
export const getFileSizeLimit = (file: Pick<File, "type">, instanceLimit: number): number =>
  isVideo(file) ? Math.max(VIDEO_SIZE_LIMIT, instanceLimit) : instanceLimit;
