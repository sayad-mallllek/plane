/**
 * What block each file becomes in the editor and how the attachment appears.
 * Run with `bun test src/core/helpers` inside packages/editor.
 */
import { describe, expect, it } from "bun:test";
import {
  ATTACHMENT_VIEW,
  EDITOR_FILE_KIND,
  splitFilesByKind,
  resolveAttachmentView,
  resolveEditorFileKind,
  getFileSizeLimit,
} from "@/helpers/file-kind";

const arquivo = (type: string) => ({ type });

describe("resolveEditorFileKind", () => {
  it("an accepted image becomes an image block", () => {
    expect(resolveEditorFileKind(arquivo("image/png"), { isImageEnabled: true })).toBe(EDITOR_FILE_KIND.IMAGE);
  });

  it("a video becomes an attachment", () => {
    expect(resolveEditorFileKind(arquivo("video/mp4"), { isImageEnabled: true })).toBe(EDITOR_FILE_KIND.ATTACHMENT);
  });

  it("any other file becomes an attachment, even without a known type", () => {
    for (const tipo of ["application/pdf", "application/x-7z-compressed", "application/x-msdownload", ""]) {
      expect(resolveEditorFileKind(arquivo(tipo), { isImageEnabled: true })).toBe(EDITOR_FILE_KIND.ATTACHMENT);
    }
  });

  it("an image the image block does not display becomes an attachment", () => {
    expect(resolveEditorFileKind(arquivo("image/svg+xml"), { isImageEnabled: true })).toBe(EDITOR_FILE_KIND.ATTACHMENT);
  });

  it("without the image block, the image becomes an attachment", () => {
    expect(resolveEditorFileKind(arquivo("image/png"), { isImageEnabled: false })).toBe(EDITOR_FILE_KIND.ATTACHMENT);
  });
});

describe("resolveAttachmentView", () => {
  it("a video the browser can play opens in the player", () => {
    for (const tipo of ["video/mp4", "video/webm", "video/ogg", "video/quicktime"]) {
      expect(resolveAttachmentView(tipo)).toBe(ATTACHMENT_VIEW.VIDEO);
    }
  });

  it("the rest is a link to the file", () => {
    for (const tipo of ["application/pdf", "video/x-msvideo", "", null]) {
      expect(resolveAttachmentView(tipo)).toBe(ATTACHMENT_VIEW.FILE);
    }
  });
});

describe("splitFilesByKind", () => {
  it("separates what the block receives from what becomes another block, in order", () => {
    const foto = arquivo("image/png");
    const video = arquivo("video/mp4");
    const outraFoto = arquivo("image/jpeg");
    expect(splitFilesByKind([video, foto, outraFoto], EDITOR_FILE_KIND.IMAGE)).toEqual({
      sameKind: [foto, outraFoto],
      otherKind: [video],
    });
  });
});

describe("getFileSizeLimit", () => {
  const MB = 1024 * 1024;

  it("video goes up to 100 MB, even with the instance limit lower", () => {
    expect(getFileSizeLimit({ type: "video/mp4" }, 5 * MB)).toBe(100 * MB);
    expect(getFileSizeLimit({ type: "video/x-matroska" }, 5 * MB)).toBe(100 * MB);
  });

  it("an instance limit above 100 MB also applies to video", () => {
    expect(getFileSizeLimit({ type: "video/mp4" }, 200 * MB)).toBe(200 * MB);
  });

  it("the remaining files follow the instance limit", () => {
    expect(getFileSizeLimit({ type: "application/pdf" }, 5 * MB)).toBe(5 * MB);
    expect(getFileSizeLimit({ type: "" }, 5 * MB)).toBe(5 * MB);
  });
});
