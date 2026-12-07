/**
 * The comment toolbar fires the items by key: without the "attachment" item
 * the attach-file button would do nothing.
 */
import { describe, expect, it } from "bun:test";
import type { Editor } from "@tiptap/react";
import { getEditorMenuItems } from "@/components/menus/menu-items";

describe("getEditorMenuItems", () => {
  it("has the attach-file item", () => {
    const itens = getEditorMenuItems({} as Editor);
    expect(itens.map((item) => item.key)).toContain("attachment");
  });
});
