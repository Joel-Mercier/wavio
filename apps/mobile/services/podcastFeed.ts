import { XMLParser } from "fast-xml-parser";
import { decode } from "html-entities";
import { USER_AGENT } from "@/utils/userAgent";

// Backend-agnostic RSS podcast-feed fetcher + parser. Deliberately free of any
// backend's concerns (no SQLite, no Subsonic envelope, no local id encoding): it
// returns a normalized `ParsedFeed` that each backend adapts to its own storage
// and response shape. Today the local backend consumes it (services/local/
// podcasts.ts) to self-host podcasts on-device; a future Jellyfin (or other)
// self-hosted implementation can reuse it unchanged.
//
// `parseFeed` is split out from `fetchAndParseFeed` so it can be unit-tested on a
// fixed XML string with no network.

export type ParsedFeedItem = {
  // Stable per-episode key. Falls back to the enclosure URL when the feed omits
  // a <guid>, so callers can dedupe episodes across feed refreshes.
  guid: string;
  title?: string;
  description?: string;
  // Epoch milliseconds, or undefined when <pubDate> is missing/unparseable.
  publishedAt?: number;
  durationSeconds?: number;
  enclosureUrl: string;
  enclosureType?: string;
  enclosureLength?: number;
  imageUrl?: string;
};

export type ParsedFeed = {
  title?: string;
  description?: string;
  author?: string;
  imageUrl?: string;
  items: ParsedFeedItem[];
};

// Thrown when a fetched document isn't a parseable RSS podcast feed — typically
// a user pasting an HTML page (a podcast's web landing page) instead of its feed
// URL. A correctable input mistake, not a bug, so errorReporting treats it as an
// expected failure (matched by name) and keeps it out of Sentry.
export class InvalidFeedError extends Error {
  constructor(message = "Not a valid RSS podcast feed") {
    super(message);
    this.name = "InvalidFeedError";
  }
}

// Upper bound on a feed body we'll read into memory. Real RSS feeds are well
// under this; a larger Content-Length means a malformed / non-feed response that
// would OOM the app if buffered as a string.
const MAX_FEED_BYTES = 10 * 1024 * 1024;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  // Tag/attribute namespaces (itunes:*, etc.) are preserved as part of the key,
  // which is what we key off below.
  trimValues: true,
  // Without this only the five named XML entities are decoded, and the numeric
  // ones WordPress and others write (`&#8217;`, `&#39;`) stay in the text.
  htmlEntities: true,
  parseTagValue: false,
});

export async function fetchAndParseFeed(url: string): Promise<ParsedFeed> {
  // Hosts behind Cloudflare (Buzzsprout, issue #215) answer React Native's
  // default `okhttp/<version>` agent with a 403 block page.
  const res = await fetch(url, {
    headers: {
      Accept:
        "application/rss+xml, application/atom+xml, application/xml, text/xml",
      "User-Agent": USER_AGENT,
    },
  });
  if (!res.ok) {
    throw new Error(`Podcast feed request failed (${res.status})`);
  }
  // Reject an oversized body before reading it into a string — a malformed /
  // giant response would otherwise OOM the app (`res.text()` allocates the whole
  // body). A real RSS feed is comfortably under this cap.
  const contentLength = Number(res.headers?.get?.("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_FEED_BYTES) {
    throw new InvalidFeedError();
  }
  const xml = await res.text();
  return parseFeed(xml);
}

export function parseFeed(xml: string): ParsedFeed {
  const root = parser.parse(xml);
  const channel = root?.rss?.channel ?? root?.channel;
  if (!channel) {
    throw new InvalidFeedError();
  }

  const items = toArray(channel.item)
    .map(parseItem)
    .filter((item): item is ParsedFeedItem => item !== null);

  return {
    title: plainTextOf(channel.title),
    description:
      textOf(channel.description) ?? textOf(channel["itunes:summary"]),
    author: authorOf(channel),
    imageUrl: imageUrlOf(channel.image) ?? hrefOf(channel["itunes:image"]),
    items,
  };
}

// Author isn't required by RSS 2.0, so try the fields hosts actually populate,
// in order of usefulness: <itunes:author>, then the <itunes:owner>'s
// <itunes:name>, then the RSS <managingEditor> (often an email) as a last resort.
function authorOf(channel: Record<string, unknown>): string | undefined {
  return (
    plainTextOf(channel["itunes:author"]) ??
    ownerNameOf(channel["itunes:owner"]) ??
    plainTextOf(channel.managingEditor)
  );
}

function ownerNameOf(owner: unknown): string | undefined {
  const node = first(owner);
  if (node && typeof node === "object") {
    return plainTextOf((node as Record<string, unknown>)["itunes:name"]);
  }
  return undefined;
}

// --- helpers ---------------------------------------------------------------

function parseItem(item: unknown): ParsedFeedItem | null {
  if (!item || typeof item !== "object") return null;
  const it = item as Record<string, unknown>;

  const enclosure = first(it.enclosure) as Record<string, unknown> | undefined;
  const enclosureUrl = attr(enclosure, "@_url");
  // An episode with no audio enclosure isn't playable; skip it.
  if (!enclosureUrl) return null;

  const guid = textOf(it.guid) ?? enclosureUrl;
  const pubDate = textOf(it.pubDate);
  const published = pubDate ? Date.parse(pubDate) : Number.NaN;

  return {
    guid,
    title: plainTextOf(it.title),
    description: textOf(it.description) ?? textOf(it["itunes:summary"]),
    publishedAt: Number.isNaN(published) ? undefined : published,
    durationSeconds: parseDuration(textOf(it["itunes:duration"])),
    enclosureUrl,
    enclosureType: attr(enclosure, "@_type"),
    enclosureLength: parseIntOrUndefined(attr(enclosure, "@_length")),
    imageUrl: hrefOf(it["itunes:image"]),
  };
}

// fast-xml-parser collapses a single child to an object and repeated children to
// an array; normalize to an array either way.
function toArray<T>(value: T | T[] | undefined): T[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

// A text node is either a plain string/number or, when it also carries
// attributes, an object whose text lives under `#text`.
function textOf(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number") return String(value);
  if (typeof value === "object") {
    const text = (value as Record<string, unknown>)["#text"];
    if (typeof text === "string") return text.trim() || undefined;
    if (typeof text === "number") return String(text);
  }
  return undefined;
}

// For fields shown as is. Some publishers HTML-encode them a second time, or
// inside CDATA, where XML leaves the codes alone. Never for guids or URLs, which
// must stay exactly as written. "strict" ignores codes without a semicolon.
function plainTextOf(value: unknown): string | undefined {
  const text = textOf(value);
  return text && (decode(text, { scope: "strict" }).trim() || undefined);
}

function attr(
  node: Record<string, unknown> | undefined,
  name: string,
): string | undefined {
  const value = node?.[name];
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number") return String(value);
  return undefined;
}

// RSS <image><url>…</url></image>
function imageUrlOf(image: unknown): string | undefined {
  const node = first(image);
  if (typeof node === "string") return node.trim() || undefined;
  if (node && typeof node === "object") {
    return textOf((node as Record<string, unknown>).url);
  }
  return undefined;
}

// <itunes:image href="…"/>
function hrefOf(node: unknown): string | undefined {
  const value = first(node);
  if (value && typeof value === "object") {
    return attr(value as Record<string, unknown>, "@_href");
  }
  return undefined;
}

function parseIntOrUndefined(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const n = Number.parseInt(value, 10);
  return Number.isNaN(n) ? undefined : n;
}

// <itunes:duration> may be raw seconds ("3600") or a clock string
// ("HH:MM:SS" / "MM:SS"). Returns whole seconds, or undefined if unparseable.
function parseDuration(value: string | undefined): number | undefined {
  if (!value) return undefined;
  if (value.includes(":")) {
    const parts = value.split(":").map((p) => Number.parseInt(p, 10));
    if (parts.some((p) => Number.isNaN(p))) return undefined;
    return parts.reduce((acc, part) => acc * 60 + part, 0);
  }
  return parseIntOrUndefined(value);
}
