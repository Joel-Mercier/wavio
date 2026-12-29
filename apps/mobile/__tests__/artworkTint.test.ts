import type { ImageColorsResult } from "react-native-image-colors";
import { playerTint } from "@/utils/artworkTint";
import { HEADER_TINT_COLOR } from "@/utils/headerGradient";

const android = (swatches: Record<string, string>) =>
  ({ platform: "android", ...swatches }) as unknown as ImageColorsResult;

describe("playerTint", () => {
  it("uses the muted swatch, or dark vibrant when the cover has none", () => {
    expect(
      playerTint(android({ muted: "#5A6FA8", darkVibrant: "#101010" })),
    ).toBe("#5A6FA8");
    expect(
      playerTint(android({ muted: "#000000", darkVibrant: "#402010" })),
    ).toBe("#402010");
  });

  it("uses the primary colour on iOS", () => {
    expect(
      playerTint({ platform: "ios", primary: "#123456" } as ImageColorsResult),
    ).toBe("#123456");
  });

  it("falls back to the app's green without colours", () => {
    expect(playerTint(null)).toBe(HEADER_TINT_COLOR);
  });
});
