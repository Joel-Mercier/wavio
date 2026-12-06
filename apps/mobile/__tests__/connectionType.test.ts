import { isUnmeteredConnection } from "@/utils/connectionType";

describe("isUnmeteredConnection", () => {
  it.each(["wifi", "ethernet"])("treats %s as unmetered", (type) => {
    expect(isUnmeteredConnection(type)).toBe(true);
  });

  it.each([
    "cellular",
    "vpn",
    "bluetooth",
    "wimax",
    "other",
    "none",
    "unknown",
  ])("treats %s as metered", (type) => {
    expect(isUnmeteredConnection(type)).toBe(false);
  });
});
