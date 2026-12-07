/**
 * Video width in the editor: starts at a reading-friendly size (does not fill
 * the whole modal) and the person editing drags to adjust, without going past
 * the editor or becoming too small to use the controls.
 */
import { describe, expect, it } from "bun:test";
import { LARGURA_DO_VIDEO, clampLarguraDoVideo, parseLarguraDoVideo } from "./largura-do-video";

describe("clampLarguraDoVideo", () => {
  it("respects the dragged width within the limits", () => {
    expect(clampLarguraDoVideo(360, 800)).toBe(360);
  });

  it("does not exceed the editor width", () => {
    expect(clampLarguraDoVideo(1200, 640)).toBe(640);
  });

  it("does not go below the minimum that shows the controls", () => {
    expect(clampLarguraDoVideo(50, 800)).toBe(LARGURA_DO_VIDEO.MINIMA);
  });

  it("rounds to a whole pixel", () => {
    expect(clampLarguraDoVideo(333.7, 800)).toBe(334);
  });
});

describe("parseLarguraDoVideo", () => {
  it("reads the width stored in the HTML", () => {
    expect(parseLarguraDoVideo("420")).toBe(420);
  });

  it("a missing or invalid value returns null", () => {
    expect(parseLarguraDoVideo(null)).toBeNull();
    expect(parseLarguraDoVideo("abc")).toBeNull();
    expect(parseLarguraDoVideo("0")).toBeNull();
  });
});
