/**
 * Icon of each system (project) coming from the SAC TV panel: the migrated
 * project's `external_id` is the legacy `sistemas_id`, the same key as the icon
 * sprite. The icon chosen by hand in Plane is never changed.
 */
import { describe, expect, it } from "bun:test";
import { buildIconeDoSistema, planIconesDosSistemas } from "@utils/icones-dos-sistemas";

const ICONE_5 = "data:image/png;base64,AAAA";
const ICONES = { "5": ICONE_5, "13": "data:image/png;base64,BBBB" };

const projeto = (
  id: string,
  externalId: string | null,
  iconProp: unknown = null,
  externalSource = "sac_migration"
) => ({
  id,
  externalSource,
  externalId,
  iconProp,
});

describe("buildIconeDoSistema", () => {
  it("builds the logo in image mode", () => {
    expect(buildIconeDoSistema(ICONE_5)).toEqual({ in_use: "image", image: { url: ICONE_5 } });
  });
});

describe("planIconesDosSistemas", () => {
  it("gives the icon to the migrated system without a logo", () => {
    expect(planIconesDosSistemas([projeto("p1", "5")], ICONES)).toEqual([
      { projectId: "p1", iconProp: { in_use: "image", image: { url: ICONE_5 } } },
    ]);
  });

  it("does not change an emoji or icon chosen in Plane", () => {
    const emoji = { in_use: "emoji", emoji: { value: "128187" } };
    const icone = { in_use: "icon", icon: { name: "home" } };
    expect(planIconesDosSistemas([projeto("p1", "5", emoji), projeto("p2", "13", icone)], ICONES)).toEqual([]);
  });

  it("is idempotent: the same image generates no update", () => {
    const jaTem = { in_use: "image", image: { url: ICONE_5 } };
    expect(planIconesDosSistemas([projeto("p1", "5", jaTem)], ICONES)).toEqual([]);
  });

  it("updates the old image from the import itself", () => {
    const antiga = { in_use: "image", image: { url: "data:image/png;base64,VELHO" } };
    expect(planIconesDosSistemas([projeto("p1", "5", antiga)], ICONES)).toHaveLength(1);
  });

  it("ignores a system without an icon in the sprite and a project created in Plane", () => {
    const projetos = [projeto("p1", "999"), projeto("p2", "5", null, "plane"), projeto("p3", null)];
    expect(planIconesDosSistemas(projetos, ICONES)).toEqual([]);
  });
});
