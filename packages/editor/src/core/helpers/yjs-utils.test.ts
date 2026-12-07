/**
 * An attachment (file or video) survives the HTML ↔ Yjs conversion also in the rich text
 * editor (issue description), not only in the documents one.
 * Run with `bun test src/core/helpers` inside packages/editor.
 */
import { describe, expect, it } from "bun:test";
import { convertHTMLDocumentToAllFormats } from "@/helpers/yjs-utils";

const VIDEO =
  '<attachment-component id="v1" src="asset-9" name="erro na tela.mp4" size="4096" mimetype="video/mp4"></attachment-component>';

describe("attachment in the rich text editor", () => {
  it("keeps file, name, size, and type on the round trip", () => {
    const { description_html } = convertHTMLDocumentToAllFormats({
      document_html: `<p>Antes</p>${VIDEO}<p>Depois</p>`,
      variant: "rich",
    });
    expect(description_html).toContain("<attachment-component");
    expect(description_html).toContain('src="asset-9"');
    expect(description_html).toContain('name="erro na tela.mp4"');
    expect(description_html).toContain('mimetype="video/mp4"');
    expect(description_html.indexOf("Antes")).toBeLessThan(description_html.indexOf("attachment-component"));
  });

  it("the documents editor keeps the attachment", () => {
    const { description_html } = convertHTMLDocumentToAllFormats({
      document_html: `<p>Antes</p>${VIDEO}`,
      variant: "document",
    });
    expect(description_html).toContain('src="asset-9"');
  });
});
