import { playlistEditing } from "@/utils/playlistEditing";

describe("playlistEditing", () => {
  it("lets the owner edit a regular playlist's tracks", () => {
    expect(playlistEditing({ readonly: false }, false)).toEqual({
      smart: false,
      editRules: false,
      editTracks: true,
    });
  });

  // Navidrome's Subsonic answer for a smart playlist, as an API-key session
  // sees it: no native rules, but `readonly` and `validUntil`.
  it("spots a smart playlist without its native rules", () => {
    expect(
      playlistEditing(
        { readonly: true, validUntil: "2026-12-01T18:35:57Z" },
        false,
      ),
    ).toEqual({ smart: true, editRules: false, editTracks: false });
  });

  it("offers the rules when the native API returned them", () => {
    expect(playlistEditing({ readonly: true }, true)).toEqual({
      smart: true,
      editRules: true,
      editTracks: false,
    });
  });

  it("keeps someone else's playlist read-only", () => {
    expect(playlistEditing({ readonly: true }, false).editTracks).toBe(false);
  });

  it("keeps the old behaviour when the server says nothing", () => {
    expect(playlistEditing(undefined, false).editTracks).toBe(true);
    expect(playlistEditing({}, false).smart).toBe(false);
  });
});
