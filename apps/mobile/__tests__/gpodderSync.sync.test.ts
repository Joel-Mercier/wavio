jest.mock("@/config/storage", () => {
  const mem = new Map<string, string>();
  const make = () => ({
    setItem: (k: string, v: string) => mem.set(k, v),
    getItem: (k: string) => mem.get(k) ?? null,
    removeItem: (k: string) => mem.delete(k),
  });
  return {
    storage: {
      set: (k: string, v: string) => mem.set(k, v),
      getString: (k: string) => mem.get(k) ?? null,
      remove: (k: string) => mem.delete(k),
    },
    zustandStorage: make(),
    createScopedStorage: () => make(),
    createDynamicScopedStorage: () => make(),
    getAuthScope: () => "scope-a",
  };
});

jest.mock("@/stores/auth", () => ({
  currentAuthScope: () => "scope-a",
  useAuthBase: {
    getState: () => ({
      url: "https://server",
      serverId: "s1",
      serverType: "navidrome",
    }),
  },
}));

jest.mock("@/stores/servers", () => ({
  useServersBase: { getState: () => ({ getServerById: () => undefined }) },
}));

jest.mock("@/config/queryClient", () => ({
  queryClient: { invalidateQueries: jest.fn() },
}));

jest.mock("@/services/network", () => ({
  getIsOnline: () => true,
  subscribeIsOnline: () => () => {},
}));

jest.mock("@/services/features", () => ({
  isFeatureEnabled: () => true,
}));

jest.mock("@/services/errorReporting", () => ({
  isNetworkNoise: () => false,
  reportError: jest.fn(),
}));

let mockCurrentId: string | undefined;
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: {
    getState: () => ({
      getCurrent: () => (mockCurrentId ? { id: mockCurrentId } : null),
    }),
  },
}));

type Channel = {
  id: string;
  url: string;
  title: string | null;
  original_image_url: string | null;
};
type Episode = {
  id: string;
  channel_id: string;
  guid: string | null;
  title: string | null;
  duration: number | null;
  stream_url: string;
  original_image_url: string | null;
};

const mockDb = { channels: [] as Channel[], episodes: [] as Episode[] };

jest.mock("@/services/local/repository", () => ({
  queryPodcastChannels: async () => [...mockDb.channels],
  queryPodcastEpisodeIdentities: async () => [...mockDb.episodes],
  queryPodcastEpisodesByIds: async (ids: string[]) =>
    mockDb.episodes.filter((e) => ids.includes(e.id)),
  queryPodcastEpisodesByGuids: async (guids: string[]) =>
    mockDb.episodes.filter((e) => e.guid && guids.includes(e.guid)),
  updatePodcastChannelUrl: async (id: string, url: string) => {
    const channel = mockDb.channels.find((c) => c.id === id);
    if (channel) channel.url = url;
  },
  queryPodcastChannelById: async (id: string) =>
    mockDb.channels.find((c) => c.id === id) ?? null,
}));

const mockCreateChannel = jest.fn(async (url: string) => {
  mockDb.channels.push({
    id: `ch-${mockDb.channels.length + 1}`,
    url,
    title: null,
    original_image_url: null,
  });
  return {};
});
const mockDeleteChannel = jest.fn(async (id: string) => {
  mockDb.channels = mockDb.channels.filter((c) => c.id !== id);
  return {};
});
jest.mock("@/services/local/podcasts", () => ({
  createPodcastChannel: (url: string) => mockCreateChannel(url),
  deletePodcastChannel: (id: string) => mockDeleteChannel(id),
}));

const mockServer = {
  subscriptions: {
    add: [] as string[],
    remove: [] as string[],
    timestamp: 100,
  },
  actions: [] as unknown[],
  actionsTimestamp: 200,
  uploadedSubscriptions: [] as { add: string[]; remove: string[] }[],
  uploadedActions: [] as unknown[],
  fail: null as Error | null,
};

jest.mock("@/services/gpodderSync/gpodderNet", () => ({
  GPODDER_NET_URL: "https://gpodder.net",
  createGpodderNetClient: () => ({
    getSubscriptionChanges: async () => {
      if (mockServer.fail) throw mockServer.fail;
      return mockServer.subscriptions;
    },
    uploadSubscriptionChanges: async (add: string[], remove: string[]) => {
      mockServer.uploadedSubscriptions.push({ add, remove });
      return { timestamp: 150, updateUrls: [] };
    },
    getEpisodeActions: async () => ({
      actions: mockServer.actions,
      timestamp: mockServer.actionsTimestamp,
    }),
    uploadEpisodeActions: async (actions: unknown[]) => {
      mockServer.uploadedActions.push(...actions);
      return { timestamp: 250, updateUrls: [] };
    },
  }),
}));

jest.mock("@/services/gpodderSync/nextcloud", () => ({
  createNextcloudClient: () => {
    throw new Error("unused");
  },
}));

import { GpodderAuthError } from "@/services/gpodderSync/http";
import {
  noteEpisodeProgress,
  noteEpisodesPlayed,
  noteFeedSubscription,
} from "@/services/gpodderSync/recorder";
import { syncGpodderNow } from "@/services/gpodderSync/sync";
import { localPodcastEpisodeId } from "@/services/local/keys";
import { useGpodderSyncBase } from "@/stores/gpodderSync";
import { usePodcastPlayedBase } from "@/stores/podcastPlayed";
import { usePodcastsBase } from "@/stores/podcasts";

const FEED_A = "https://a.example.com/feed";
const FEED_B = "https://b.example.com/feed";
const EP_URL = "https://cdn.example.com/a1.mp3";
const EP_ID = localPodcastEpisodeId(EP_URL);

function seedLocal() {
  mockDb.channels = [
    {
      id: "ch-a",
      url: FEED_A,
      title: "Show A",
      original_image_url: "https://img/a.jpg",
    },
  ];
  mockDb.episodes = [
    {
      id: EP_ID,
      channel_id: "ch-a",
      guid: "guid-a1",
      title: "Episode A1",
      duration: 3600,
      stream_url: EP_URL,
      original_image_url: null,
    },
  ];
}

function connect(since = 0) {
  useGpodderSyncBase.getState().connect({
    provider: "gpodder",
    serverUrl: "https://gpodder.net",
    username: "me",
    password: "pw",
    deviceId: "wavio-test",
  });
  useGpodderSyncBase.getState().setSubscriptionsSince(since);
  useGpodderSyncBase.getState().setActionsSince(since);
}

const at = (iso: string) => Date.parse(`${iso}Z`);

beforeEach(() => {
  seedLocal();
  mockCurrentId = undefined;
  mockServer.subscriptions = { add: [], remove: [], timestamp: 100 };
  mockServer.actions = [];
  mockServer.uploadedSubscriptions = [];
  mockServer.uploadedActions = [];
  mockServer.fail = null;
  mockCreateChannel.mockClear();
  mockDeleteChannel.mockClear();
  useGpodderSyncBase.getState().__reset();
  usePodcastPlayedBase.getState().clearAll();
  usePodcastsBase.getState().clearAllPodcastProgress();
});

describe("subscriptions", () => {
  it("merges both sides on the first sync", async () => {
    mockServer.subscriptions = { add: [FEED_B], remove: [], timestamp: 100 };
    connect();
    expect(await syncGpodderNow()).toBe("synced");
    expect(mockCreateChannel).toHaveBeenCalledWith(FEED_B);
    expect(mockServer.uploadedSubscriptions).toEqual([
      { add: [FEED_A], remove: [] },
    ]);
    expect(useGpodderSyncBase.getState().subscriptionsSince).toBe(150);
  });

  it("doesn't refetch a feed it already has under another spelling", async () => {
    mockServer.subscriptions = {
      add: ["http://A.example.com/feed/"],
      remove: [],
      timestamp: 100,
    };
    connect(90);
    await syncGpodderNow();
    expect(mockCreateChannel).not.toHaveBeenCalled();
  });

  it("keeps local feeds the account unsubscribed from long ago on the first sync", async () => {
    mockServer.subscriptions = { add: [], remove: [FEED_A], timestamp: 100 };
    connect();
    await syncGpodderNow();
    expect(mockDeleteChannel).not.toHaveBeenCalled();
    expect(mockServer.uploadedSubscriptions).toEqual([
      { add: [FEED_A], remove: [] },
    ]);
  });

  it("removes a feed another device unsubscribed from", async () => {
    mockServer.subscriptions = { add: [], remove: [FEED_A], timestamp: 100 };
    connect(90);
    await syncGpodderNow();
    expect(mockDeleteChannel).toHaveBeenCalledWith("ch-a");
    expect(mockServer.uploadedSubscriptions).toEqual([]);
    expect(useGpodderSyncBase.getState().subscriptionsSince).toBe(100);
  });

  it("keeps a feed re-added here since the last sync", async () => {
    connect(90);
    noteFeedSubscription(FEED_A, true);
    mockServer.subscriptions = { add: [], remove: [FEED_A], timestamp: 100 };
    await syncGpodderNow();
    expect(mockDeleteChannel).not.toHaveBeenCalled();
    expect(mockServer.uploadedSubscriptions).toEqual([
      { add: [FEED_A], remove: [] },
    ]);
  });

  it("uploads a local unsubscribe and clears the queue", async () => {
    connect(90);
    noteFeedSubscription(FEED_B, false);
    await syncGpodderNow();
    expect(mockServer.uploadedSubscriptions).toEqual([
      { add: [], remove: [FEED_B] },
    ]);
    expect(useGpodderSyncBase.getState().pendingRemoves).toEqual([]);
  });

  it("retries a feed whose first fetch failed", async () => {
    mockCreateChannel.mockRejectedValueOnce(new Error("timeout"));
    mockServer.subscriptions = { add: [FEED_B], remove: [], timestamp: 100 };
    connect(90);
    await syncGpodderNow();
    expect(useGpodderSyncBase.getState().retryAdds).toEqual([FEED_B]);
    mockServer.subscriptions = { add: [], remove: [], timestamp: 110 };
    await syncGpodderNow();
    expect(mockCreateChannel).toHaveBeenCalledTimes(2);
    expect(useGpodderSyncBase.getState().retryAdds).toEqual([]);
  });
});

describe("episode actions", () => {
  const progress = () =>
    usePodcastsBase.getState().podcastProgress.find((e) => e.id === EP_ID);
  const isPlayed = () =>
    usePodcastPlayedBase.getState().isPlayed("scope-a", EP_ID);

  it("applies a remote position as resume progress", async () => {
    mockServer.actions = [
      {
        podcast: FEED_A,
        episode: EP_URL,
        action: "play",
        timestamp: "2026-01-01T10:00:00",
        started: 0,
        position: 600,
        total: 3600,
      },
    ];
    connect(90);
    await syncGpodderNow();
    expect(progress()).toMatchObject({
      position: 600,
      duration: 3600,
      title: "Episode A1",
      seriesName: "Show A",
      artwork: "https://img/a.jpg",
      channelId: "ch-a",
      streamId: EP_ID,
      updatedAt: at("2026-01-01T10:00:00"),
    });
  });

  it("matches on guid when the media URL differs", async () => {
    mockServer.actions = [
      {
        podcast: FEED_A,
        episode: "https://tracker.example.com/a1.mp3",
        guid: "guid-a1",
        action: "play",
        timestamp: "2026-01-01T10:00:00",
        position: 3590,
        total: 3600,
      },
    ];
    connect(90);
    await syncGpodderNow();
    expect(isPlayed()).toBe(true);
    expect(progress()).toBeUndefined();
  });

  it("ignores a remote action older than the local state", async () => {
    usePodcastsBase.getState().setPodcastProgress({
      id: EP_ID,
      source: "server",
      scope: "scope-a",
      streamId: EP_ID,
      position: 1200,
      updatedAt: at("2026-01-02T00:00:00"),
    });
    mockServer.actions = [
      {
        podcast: FEED_A,
        episode: EP_URL,
        action: "play",
        timestamp: "2026-01-01T10:00:00",
        position: 600,
        total: 3600,
      },
    ];
    connect(90);
    await syncGpodderNow();
    expect(progress()?.position).toBe(1200);
  });

  it("leaves the episode that is playing alone", async () => {
    mockCurrentId = EP_ID;
    mockServer.actions = [
      {
        podcast: FEED_A,
        episode: EP_URL,
        action: "play",
        timestamp: "2026-01-01T10:00:00",
        position: 600,
        total: 3600,
      },
    ];
    connect(90);
    await syncGpodderNow();
    expect(progress()).toBeUndefined();

    mockCurrentId = undefined;
    mockServer.actions = [];
    await syncGpodderNow();
    expect(progress()?.position).toBe(600);
    expect(useGpodderSyncBase.getState().deferredActions).toEqual([]);
  });

  it("matches a guid only within the action's feed", async () => {
    mockDb.channels.push({
      id: "ch-b",
      url: FEED_B,
      title: "Show B",
      original_image_url: null,
    });
    mockDb.episodes.push({
      id: localPodcastEpisodeId("https://cdn.example.com/b1.mp3"),
      channel_id: "ch-b",
      guid: "guid-a1",
      title: "Episode B1",
      duration: 3600,
      stream_url: "https://cdn.example.com/b1.mp3",
      original_image_url: null,
    });
    mockServer.actions = [
      {
        podcast: FEED_A,
        episode: "https://tracker.example.com/a1.mp3",
        guid: "guid-a1",
        action: "play",
        timestamp: "2026-01-01T10:00:00",
        position: 3600,
        total: 3600,
      },
    ];
    connect(90);
    await syncGpodderNow();
    expect(isPlayed()).toBe(true);
    expect(
      usePodcastPlayedBase
        .getState()
        .isPlayed(
          "scope-a",
          localPodcastEpisodeId("https://cdn.example.com/b1.mp3"),
        ),
    ).toBe(false);
  });

  it("never lets older remote progress evict newer entries", async () => {
    const now = at("2026-06-01T00:00:00");
    for (let i = 0; i < 50; i++) {
      usePodcastsBase.getState().setPodcastProgress({
        id: `taddy-${i}`,
        source: "taddy",
        audioUrl: `https://t/${i}.mp3`,
        position: 100,
        updatedAt: now - i,
      });
    }
    mockServer.actions = [
      {
        podcast: FEED_A,
        episode: EP_URL,
        action: "play",
        timestamp: "2026-01-01T10:00:00",
        position: 600,
        total: 3600,
      },
    ];
    connect(90);
    await syncGpodderNow();
    const ids = usePodcastsBase.getState().podcastProgress.map((e) => e.id);
    expect(ids).toHaveLength(50);
    expect(ids).not.toContain(EP_ID);
    expect(ids[0]).toBe("taddy-0");
  });

  it("marks unplayed on a remote new", async () => {
    usePodcastPlayedBase
      .getState()
      .markPlayed("scope-a", EP_ID, at("2026-01-01T00:00:00"));
    mockServer.actions = [
      {
        podcast: FEED_A,
        episode: EP_URL,
        action: "new",
        timestamp: "2026-01-01T10:00:00",
      },
    ];
    connect(90);
    await syncGpodderNow();
    expect(isPlayed()).toBe(false);
  });

  it("uploads queued progress with the position it resumed from", async () => {
    connect(90);
    noteEpisodeProgress(EP_ID, 900, 3600, 300, false);
    noteEpisodeProgress(EP_ID, 1500, 3600, 900, true);
    await syncGpodderNow();
    expect(mockServer.uploadedActions).toEqual([
      expect.objectContaining({
        podcast: FEED_A,
        episode: EP_URL,
        guid: "guid-a1",
        action: "play",
        started: 300,
        position: 1500,
        total: 3600,
      }),
    ]);
    expect(useGpodderSyncBase.getState().pendingActions).toEqual({});
    expect(useGpodderSyncBase.getState().actionsSince).toBe(250);
  });

  it("uploads played as position = total, using the feed's duration", async () => {
    connect(90);
    noteEpisodesPlayed([EP_ID]);
    await syncGpodderNow();
    expect(mockServer.uploadedActions).toEqual([
      expect.objectContaining({ started: 3600, position: 3600, total: 3600 }),
    ]);
  });

  it("holds a played mark until the episode's length is known", async () => {
    mockDb.episodes[0].duration = null;
    connect(90);
    noteEpisodesPlayed([EP_ID]);
    await syncGpodderNow();
    expect(mockServer.uploadedActions).toEqual([]);
    expect(useGpodderSyncBase.getState().pendingActions[EP_ID]).toBeDefined();
  });

  it("still uploads what was played before the feed was removed", async () => {
    connect(90);
    noteEpisodesPlayed([EP_ID], 3600);
    const { keepQueuedActionIdentities } = jest.requireActual(
      "@/services/gpodderSync/identity",
    ) as typeof import("@/services/gpodderSync/identity");
    await keepQueuedActionIdentities({ id: "ch-a", url: FEED_A });
    mockDb.channels = [];
    mockDb.episodes = [];
    await syncGpodderNow();
    expect(mockServer.uploadedActions).toEqual([
      expect.objectContaining({
        podcast: FEED_A,
        episode: EP_URL,
        guid: "guid-a1",
        position: 3600,
      }),
    ]);
  });

  it("doesn't record Taddy episodes or anything while disconnected", () => {
    noteEpisodeProgress(EP_ID, 900, 3600, 0, true);
    expect(useGpodderSyncBase.getState().pendingActions).toEqual({});
    connect(90);
    noteEpisodeProgress("taddy-uuid", 900, 3600, 0, true);
    expect(useGpodderSyncBase.getState().pendingActions).toEqual({});
  });

  it("uploads every played episode on the first sync", async () => {
    usePodcastPlayedBase
      .getState()
      .markPlayed("scope-a", EP_ID, at("2026-01-01T00:00:00"));
    connect();
    await syncGpodderNow();
    expect(mockServer.uploadedActions).toEqual([
      expect.objectContaining({
        episode: EP_URL,
        position: 3600,
        timestamp: "2026-01-01T00:00:00",
      }),
    ]);
  });

  it("doesn't send the account's own state back on the first sync", async () => {
    mockServer.actions = [
      {
        podcast: FEED_A,
        episode: EP_URL,
        action: "play",
        timestamp: "2026-01-01T10:00:00",
        position: 600,
        total: 3600,
      },
    ];
    connect();
    await syncGpodderNow();
    expect(progress()?.position).toBe(600);
    expect(mockServer.uploadedActions).toEqual([]);
  });
});

describe("failures", () => {
  it("disconnects on rejected credentials", async () => {
    mockServer.fail = new GpodderAuthError();
    connect(90);
    expect(await syncGpodderNow()).toBe("auth");
    expect(useGpodderSyncBase.getState().isConnected).toBe(false);
    expect(useGpodderSyncBase.getState().lastSyncError).toBe("auth");
  });

  it("keeps the queue when a sync fails", async () => {
    connect(90);
    noteFeedSubscription(FEED_B, false);
    mockServer.fail = new Error("500");
    expect(await syncGpodderNow()).toBe("error");
    expect(useGpodderSyncBase.getState().pendingRemoves).toEqual([FEED_B]);
  });
});
