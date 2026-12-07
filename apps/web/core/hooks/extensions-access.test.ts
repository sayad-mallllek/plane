import { describe, expect, it } from "bun:test";
import { isExtensionManager } from "@/hooks/extensions-access";

const withPermissions = (permissions: string[]) => ({ permissions });

describe("isExtensionManager", () => {
  it("allows the instance admin even without a workspace", () => {
    expect(isExtensionManager(true, [])).toBe(true);
  });

  it("allows whoever uploads extensions in any workspace", () => {
    expect(isExtensionManager(false, [withPermissions(["issue.view"]), withPermissions(["extension.upload"])])).toBe(
      true
    );
  });

  it("allows whoever manages plugins in any workspace", () => {
    expect(isExtensionManager(false, [withPermissions(["plugin.manage"])])).toBe(true);
  });

  it("denies whoever does not have any of the actions in any workspace", () => {
    expect(isExtensionManager(false, [withPermissions(["issue.view", "report.view"]), undefined])).toBe(false);
  });

  it("denies while the matrix has not arrived", () => {
    expect(isExtensionManager(false, [undefined])).toBe(false);
  });
});
