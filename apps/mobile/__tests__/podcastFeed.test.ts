import {
  fetchAndParseFeed,
  InvalidFeedError,
  parseFeed,
} from "@/services/podcastFeed";

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>My Show</title>
    <description>A show about things</description>
    <itunes:author>Jane Doe</itunes:author>
    <itunes:image href="https://example.com/cover.jpg"/>
    <item>
      <title>Episode 1</title>
      <description>First episode</description>
      <guid isPermaLink="false">guid-1</guid>
      <pubDate>Wed, 01 Jan 2025 10:00:00 GMT</pubDate>
      <itunes:duration>01:02:03</itunes:duration>
      <itunes:image href="https://example.com/ep1.jpg"/>
      <enclosure url="https://example.com/ep1.mp3" type="audio/mpeg" length="123456"/>
    </item>
    <item>
      <title>Episode 2</title>
      <pubDate>Thu, 02 Jan 2025 10:00:00 GMT</pubDate>
      <itunes:duration>90</itunes:duration>
      <enclosure url="https://example.com/ep2.m4a" type="audio/x-m4a"/>
    </item>
    <item>
      <title>No audio enclosure</title>
    </item>
  </channel>
</rss>`;

describe("podcastFeed parseFeed", () => {
  const feed = parseFeed(FEED);

  it("extracts channel metadata (itunes:image href)", () => {
    expect(feed.title).toBe("My Show");
    expect(feed.description).toBe("A show about things");
    expect(feed.author).toBe("Jane Doe");
    expect(feed.imageUrl).toBe("https://example.com/cover.jpg");
  });

  it("falls back to itunes:owner name when itunes:author is absent", () => {
    const rss = `<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>
      <title>Owned</title>
      <itunes:owner><itunes:name>Acme Media</itunes:name><itunes:email>a@b.c</itunes:email></itunes:owner>
      <item><title>E</title><enclosure url="https://x/e.mp3"/></item>
    </channel></rss>`;
    expect(parseFeed(rss).author).toBe("Acme Media");
  });

  it("skips items without an audio enclosure", () => {
    expect(feed.items).toHaveLength(2);
    expect(feed.items.map((i) => i.title)).toEqual(["Episode 1", "Episode 2"]);
  });

  it("parses an item with a guid and clock-format duration", () => {
    const ep = feed.items[0];
    expect(ep.guid).toBe("guid-1");
    expect(ep.title).toBe("Episode 1");
    expect(ep.description).toBe("First episode");
    expect(ep.enclosureUrl).toBe("https://example.com/ep1.mp3");
    expect(ep.enclosureType).toBe("audio/mpeg");
    expect(ep.enclosureLength).toBe(123456);
    expect(ep.imageUrl).toBe("https://example.com/ep1.jpg");
    expect(ep.durationSeconds).toBe(3723); // 1*3600 + 2*60 + 3
    expect(ep.publishedAt).toBe(Date.parse("Wed, 01 Jan 2025 10:00:00 GMT"));
  });

  it("falls back to the enclosure URL when guid is missing, and parses raw-seconds duration", () => {
    const ep = feed.items[1];
    expect(ep.guid).toBe("https://example.com/ep2.m4a");
    expect(ep.durationSeconds).toBe(90);
    expect(ep.enclosureType).toBe("audio/x-m4a");
    expect(ep.enclosureLength).toBeUndefined();
  });

  it("reads the RSS <image><url> form when itunes:image is absent", () => {
    const rss = `<rss version="2.0"><channel>
      <title>Plain</title>
      <image><url>https://example.com/plain.png</url></image>
      <item><title>E</title><enclosure url="https://x/e.mp3"/></item>
    </channel></rss>`;
    expect(parseFeed(rss).imageUrl).toBe("https://example.com/plain.png");
  });

  it("decodes numeric entities", () => {
    const rss = `<rss version="2.0"><channel>
      <title>Tech Won&#39;t Save Us</title>
      <description>Business, marketing, &#038; more</description>
      <item>
        <title>&#8220;Don&#x2019;t&#8221; &amp; more</title>
        <description><![CDATA[<p>It&#39;s HTML</p>]]></description>
        <guid isPermaLink="false">https://example.com/?post_type=podcast&#038;p=42</guid>
        <pubDate>Fri, 18 Dec 2026 22:59:43 &#43;0000</pubDate>
        <enclosure url="https://example.com/e.mp3?a=1&#038;b=2"/>
      </item>
    </channel></rss>`;
    const parsed = parseFeed(rss);
    expect(parsed.title).toBe("Tech Won't Save Us");
    expect(parsed.description).toBe("Business, marketing, & more");
    const ep = parsed.items[0];
    expect(ep.title).toBe("\u201cDon\u2019t\u201d & more");
    expect(ep.description).toBe("<p>It&#39;s HTML</p>");
    expect(ep.guid).toBe("https://example.com/?post_type=podcast&p=42");
    expect(ep.enclosureUrl).toBe("https://example.com/e.mp3?a=1&b=2");
    expect(ep.publishedAt).toBe(Date.parse("Fri, 18 Dec 2026 22:59:43 +0000"));
  });

  it("decodes names the publisher encoded twice or inside CDATA", () => {
    const rss = `<rss version="2.0"><channel>
      <title>Nuzzo &amp;amp; Di Biase</title>
      <itunes:author><![CDATA[Dell&#039;Atte]]></itunes:author>
      <item>
        <title><![CDATA[Their Names&mdash;but &quot;May&quot; Not]]></title>
        <guid isPermaLink="false">a&amp;#39;b&amp;amp;c</guid>
        <enclosure url="https://x/e.mp3?a=1&amp;amp;b=2"/>
      </item>
      <item>
        <title>Q&amp;A: R&amp;D &amp;copy AT&amp;T</title>
        <enclosure url="https://x/f.mp3"/>
      </item>
    </channel></rss>`;
    const parsed = parseFeed(rss);
    expect(parsed.title).toBe("Nuzzo & Di Biase");
    expect(parsed.author).toBe("Dell'Atte");
    const [ep, plain] = parsed.items;
    expect(ep.title).toBe('Their Names\u2014but "May" Not');
    expect(ep.guid).toBe("a&#39;b&amp;c");
    expect(ep.enclosureUrl).toBe("https://x/e.mp3?a=1&amp;b=2");
    expect(plain.title).toBe("Q&A: R&D &copy AT&T");
  });

  it("keeps numeric titles and guids as written", () => {
    const rss = `<rss version="2.0"><channel>
      <title>007</title>
      <item>
        <title>1.10</title>
        <guid isPermaLink="false">000581564761</guid>
        <enclosure url="https://x/e.mp3"/>
      </item>
    </channel></rss>`;
    const parsed = parseFeed(rss);
    expect(parsed.title).toBe("007");
    expect(parsed.items[0].title).toBe("1.10");
    expect(parsed.items[0].guid).toBe("000581564761");
  });

  it("throws InvalidFeedError on non-RSS input", () => {
    expect(() => parseFeed("<html><body>nope</body></html>")).toThrow(
      InvalidFeedError,
    );
  });
});

describe("podcastFeed fetchAndParseFeed", () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it("rejects an oversized body before reading it (WAVIO-F1)", async () => {
    const text = jest.fn();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: {
        get: (key: string) =>
          key === "content-length" ? String(20 * 1024 * 1024) : null,
      },
      text,
    }) as unknown as typeof fetch;

    await expect(fetchAndParseFeed("https://x/feed")).rejects.toBeInstanceOf(
      InvalidFeedError,
    );
    // The whole point: we must not allocate the giant body into a string.
    expect(text).not.toHaveBeenCalled();
  });

  it("parses a normally-sized feed", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => null },
      text: async () => FEED,
    }) as unknown as typeof fetch;

    const feed = await fetchAndParseFeed("https://x/feed");
    expect(feed.title).toBe("My Show");
  });

  it("identifies the app instead of sending okhttp's default agent (#215)", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => null },
      text: async () => FEED,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await fetchAndParseFeed("https://x/feed");
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["User-Agent"]).toMatch(/^Wavio\//);
  });
});
