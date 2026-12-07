/**
 * Empty comment: the attached database (`<banco-anexo>`, from "/banco") is content,
 * like an image and a mention. Without this the Comment button stayed disabled on a
 * comment that only had the database.
 */
import { describe, expect, it } from "bun:test";
import { isCommentEmpty } from "../src/string";

describe("isCommentEmpty", () => {
  it("an empty paragraph is empty", () => {
    expect(isCommentEmpty("<p></p>")).toBe(true);
  });

  it("only the attached database is not empty", () => {
    expect(isCommentEmpty('<banco-anexo data-envio="1"></banco-anexo><p></p>')).toBe(false);
  });

  it("text remains non-empty", () => {
    expect(isCommentEmpty("<p>oi</p>")).toBe(false);
  });
});
