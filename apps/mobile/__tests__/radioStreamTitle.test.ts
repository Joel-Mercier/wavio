import { parseRadioStreamTitle } from "@/utils/radioStreamTitle";

const parse = (raw: string, stationName = "Some Station") =>
  parseRadioStreamTitle(raw, { stationName });

describe("parseRadioStreamTitle", () => {
  it.each([
    ["Bob Dylan - Gotta Serve Somebody", "Bob Dylan", "Gotta Serve Somebody"],
    ["Fourplay - Fortune Teller ", "Fourplay", "Fortune Teller"],
    [
      "Gioachino Rossini - William Tell - Overture",
      "Gioachino Rossini",
      "William Tell - Overture",
    ],
    [
      "Kumar Sanu, Alka Yagnik -  Gaanalive.com - Saare Rango Se Hai -  Gaanalive.com",
      "Kumar Sanu, Alka Yagnik",
      "Saare Rango Se Hai",
    ],
    [" - Aaron Fuller - He That Dwelleth", "Aaron Fuller", "He That Dwelleth"],
    ["Portugal. The Man - Tanana", "Portugal. The Man", "Tanana"],
    ["XXXTENTACION - ???", "XXXTENTACION", "???"],
    ["!!! - Heart of Hearts", "!!!", "Heart of Hearts"],
    ["will.i.am - Scream & Shout", "will.i.am", "Scream & Shout"],
    ["Adele - Hello - www.myradio.com", "Adele", "Hello"],
    ["Adele - Hello - radio10.nl", "Adele", "Hello"],
    [
      "Adele - Hello (Live from Radio.com)",
      "Adele",
      "Hello (Live from Radio.com)",
    ],
    [
      "Lorens - Myth (02 2011 62min) (minimalmix.com)",
      "Lorens",
      "Myth (02 2011 62min)",
    ],
    [
      "Gilberto Santa Rosa [CoroUrbano.Com] - Perdóname",
      "Gilberto Santa Rosa",
      "Perdóname",
    ],
  ])("reads the song out of %p", (raw, artist, title) => {
    expect(parse(raw)).toEqual({ artist, title });
  });

  it.each([
    ["The Bradcast", "The Bradcast"],
    [
      "Autumn Leaves by Esquivel - Classic Vinyl on walmradio.com",
      "Autumn Leaves by Esquivel",
    ],
  ])("keeps %p as a title without an artist", (raw, title) => {
    expect(parse(raw)).toEqual({ title });
  });

  it("doesn't take the station's own name for an artist", () => {
    expect(parse("SKYROCK - Le 16/20", "Skyrock")).toEqual({
      title: "Le 16/20",
    });
    expect(
      parse("NPO Radio 1 - NOS Radio 1 Journaal - NOS,NTR", "NPO Radio 1"),
    ).toEqual({ title: "NOS Radio 1 Journaal - NOS,NTR" });
  });

  it.each([
    [""],
    [" - "],
    ["Radio Trelleborg"],
    ["Tracklist: https://dancewave.online/"],
    ["Listen.FM - Listen.FM "],
    ["Listen now - www.myradio.com"],
    ["radiovanya.ru"],
    ["??? - ???"],
    ["(minimalmix.com)"],
    ["114605 - 114090"],
    ["nrjaudio_314015 - nrjaudio_314015"],
  ])("says nothing for %p", (raw) => {
    expect(parse(raw, "Radio Trelleborg")).toBeNull();
  });

  it("reads iHeart's playout markup", () => {
    expect(
      parse(
        'title="Forgot About Dre",artist="DR. DRE / EMINEM",url="song_spot="F" MediaBaseId="0""',
      ),
    ).toEqual({ artist: "DR. DRE / EMINEM", title: "Forgot About Dre" });
    expect(
      parse('Lil\' Jon - text="Get Low" song_spot="M" length="00:04:28"'),
    ).toEqual({ artist: "Lil' Jon", title: "Get Low" });
    expect(parse('title="Get Low",artist="",url="song_spot="M""')).toEqual({
      title: "Get Low",
    });
  });

  it.each([
    [
      'NY\'s #1 Hit Music Station - text="Z100" song_spot="T" length="00:00:00"',
    ],
    [' - text="24-7 News - Politics  12-29  02:51" song_spot="T"'],
    [' - text="Spot Block End" amgTrackId="9876543" length="00:00:00"'],
  ])("drops iHeart's talk and adverts: %p", (raw) => {
    expect(parse(raw)).toBeNull();
  });

  it("trusts a separate artist tag over splitting the title", () => {
    expect(
      parseRadioStreamTitle("Lay, Lady, Lay - Live", { artist: "Bob Dylan" }),
    ).toEqual({ artist: "Bob Dylan", title: "Lay, Lady, Lay - Live" });
  });
});
