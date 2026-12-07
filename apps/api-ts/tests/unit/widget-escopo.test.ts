/**
 * Pure rules for a widget's scope: global (owner_user_id null) or the
 * person who uploaded it. They decide what each listing returns and who sees what.
 */
import { describe, expect, it } from "bun:test";
import {
  buildStorageKey,
  buildWhereDoEscopo,
  isEscopoSoDeAdmin,
  isWidgetVisivel,
  readEscopoDaListagem,
  serializeWidget,
} from "@modules/widget/widget.rules";

const EU = "u-1";

describe("readEscopoDaListagem", () => {
  it("without scope the listing is the home one", () => {
    expect(readEscopoDaListagem(undefined)).toBe("home");
  });

  it("accepts global and users", () => {
    expect(readEscopoDaListagem("global")).toBe("global");
    expect(readEscopoDaListagem("users")).toBe("users");
  });

  it("an unknown value falls back to the home listing", () => {
    expect(readEscopoDaListagem("tudo")).toBe("home");
  });
});

describe("buildWhereDoEscopo", () => {
  it("home: the global ones plus mine", () => {
    expect(buildWhereDoEscopo("home", EU)).toEqual({ OR: [{ ownerUserId: null }, { ownerUserId: EU }] });
  });

  it("global: only the ownerless ones", () => {
    expect(buildWhereDoEscopo("global", EU)).toEqual({ ownerUserId: null });
  });

  it("users: all the ones that have an owner", () => {
    expect(buildWhereDoEscopo("users", EU)).toEqual({ ownerUserId: { not: null } });
  });

  it("mine: only mine", () => {
    expect(buildWhereDoEscopo("mine", EU)).toEqual({ ownerUserId: EU });
  });
});

describe("isEscopoSoDeAdmin", () => {
  it("only the By users tab requires admin", () => {
    expect(isEscopoSoDeAdmin("users")).toBe(true);
    expect(isEscopoSoDeAdmin("home")).toBe(false);
    expect(isEscopoSoDeAdmin("global")).toBe(false);
    expect(isEscopoSoDeAdmin("mine")).toBe(false);
  });
});

describe("isWidgetVisivel", () => {
  it("global is visible to anyone", () => {
    expect(isWidgetVisivel({ ownerUserId: null }, EU, false)).toBe(true);
  });

  it("private is visible to the person who uploaded it", () => {
    expect(isWidgetVisivel({ ownerUserId: EU }, EU, false)).toBe(true);
  });

  it("someone else's private one only for admins", () => {
    expect(isWidgetVisivel({ ownerUserId: "u-2" }, EU, false)).toBe(false);
    expect(isWidgetVisivel({ ownerUserId: "u-2" }, EU, true)).toBe(true);
  });
});

describe("buildStorageKey", () => {
  it("global stays at the root, by name and version", () => {
    expect(buildStorageKey({ name: "Fila do Suporte", version: "1.2.0" }, "widget.js", null)).toBe(
      "fila-do-suporte/1.2.0/widget.js"
    );
  });

  it("the user one stays in the person's folder: two users can have the same name and version", () => {
    expect(buildStorageKey({ name: "Fila do Suporte", version: "1.2.0" }, "widget.js", EU)).toBe(
      "usuarios/u-1/fila-do-suporte/1.2.0/widget.js"
    );
  });
});

describe("serializeWidget", () => {
  const base = {
    id: "w-1",
    name: "Fila",
    description: null,
    version: "1.0.0",
    author: "Ana",
    entryFile: "widget.js",
    manifest: {},
    permissions: [],
    status: "ACTIVE",
    storageKey: "fila/1.0.0/widget.js",
    createdById: EU,
    createdAt: new Date("2026-10-09T10:00:00Z"),
    updatedAt: new Date("2026-10-09T10:00:00Z"),
  };

  it("global comes out with global scope and no owner", () => {
    expect(serializeWidget({ ...base, ownerUserId: null })).toMatchObject({
      scope: "global",
      owner_user_id: null,
      owner: null,
    });
  });

  it("the user one comes out with a readable owner", () => {
    const ownerUser = { id: EU, displayName: "ana", email: "ana@x", firstName: "Ana", lastName: "Silva" };
    expect(serializeWidget({ ...base, ownerUserId: EU, ownerUser })).toMatchObject({
      scope: "user",
      owner_user_id: EU,
      owner: { id: EU, display_name: "ana", email: "ana@x", first_name: "Ana", last_name: "Silva" },
    });
  });
});
