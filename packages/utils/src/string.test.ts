/**
 * A comment with only an attachment (video, PDF) is content: the send button must not
 * be disabled as if the box were empty.
 */
import { describe, expect, it } from "bun:test";
import { isCommentEmpty } from "./string";

describe("isCommentEmpty", () => {
  it("an empty box is empty", () => {
    expect(isCommentEmpty("<p></p>")).toBe(true);
    expect(isCommentEmpty("")).toBe(true);
  });

  it("a comment with only an attachment is not empty", () => {
    expect(isCommentEmpty('<attachment-component id="a" src="asset" name="video.mp4"></attachment-component>')).toBe(
      false
    );
  });

  it("editor content with only the attachment block is not empty", () => {
    expect(isCommentEmpty({ type: "doc", content: [{ type: "attachmentComponent", attrs: { src: "asset" } }] })).toBe(
      false
    );
  });

  it("a comment with only an image remains non-empty", () => {
    expect(isCommentEmpty('<image-component src="asset"></image-component>')).toBe(false);
  });
});
