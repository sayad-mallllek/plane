/**
 * Comment box: a loose or chosen file becomes an attachment (video with
 * player), just like the issue description. Without the block here, the loose file
 * disappeared without warning.
 */
import { describe, expect, it } from "bun:test";
import { CORE_EXTENSIONS } from "@/constants/extension";
import type { TFileHandler } from "@/types";
import { LiteTextEditorAdditionalExtensions } from "@/plane-editor/extensions/lite-text-extensions";

const fileHandler = {
  getAssetSrc: async () => "",
  getAssetDownloadSrc: async () => "",
  upload: async () => "asset",
  validation: { maxFileSize: 5 * 1024 * 1024 },
} as unknown as TFileHandler;

const readNomes = (disabledExtensions: string[]) =>
  LiteTextEditorAdditionalExtensions({
    disabledExtensions: disabledExtensions as never,
    fileHandler,
    isEditable: true,
  }).map((extensao) => extensao.name);

describe("LiteTextEditorAdditionalExtensions", () => {
  it("the comment accepts an attachment", () => {
    expect(readNomes([])).toContain(CORE_EXTENSIONS.ATTACHMENT);
  });

  it("whoever disables the attachment is left without it", () => {
    expect(readNomes(["attachment"])).not.toContain(CORE_EXTENSIONS.ATTACHMENT);
  });
});
