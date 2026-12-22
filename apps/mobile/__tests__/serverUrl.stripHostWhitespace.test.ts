import { stripHostWhitespace } from "@/utils/serverUrl";

describe("stripHostWhitespace", () => {
  it("removes the spaces a keyboard inserts around the dots of a host", () => {
    expect(stripHostWhitespace("music. example. com")).toBe(
      "music.example.com",
    );
  });

  it("removes spaces from the host and port but not from the path", () => {
    expect(stripHostWhitespace("nas :445/My Music")).toBe("nas:445/My Music");
  });

  it("leaves a host without whitespace untouched, so the field is not rewritten", () => {
    const host = "music.example.com";
    expect(stripHostWhitespace(host)).toBe(host);
  });

  it("handles an empty value and a trailing space", () => {
    expect(stripHostWhitespace("")).toBe("");
    expect(stripHostWhitespace("host ")).toBe("host");
  });
});
