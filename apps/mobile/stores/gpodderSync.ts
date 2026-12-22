import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createDynamicScopedStorage } from "@/config/storage";
import type { RemoteEpisodeAction } from "@/services/gpodderSync/protocol";
import { currentAuthScope } from "@/stores/auth";
import createSelectors from "@/utils/createSelectors";

// gPodder podcast sync (issue #300), persisted per (server, user) like the other
// integrations: it syncs the on-device podcast channels, which are themselves
// stored per scope.

export type GpodderProvider = "gpodder" | "nextcloud";

export type GpodderSyncError = "auth" | "network" | "server";

// The latest local change to one episode, waiting to be uploaded. Collapsed per
// episode: only the newest state is worth sending, and the gPodder servers keep
// a history of every action anyway.
// What the wire action needs about an episode whose row is gone (its feed was
// unsubscribed before the action went out).
export type EpisodeIdentity = {
  podcast: string;
  episode: string;
  guid?: string;
  duration?: number;
};

export type PendingEpisodeAction = {
  kind: "play" | "new";
  // When the change happened (ms). Becomes the action's timestamp, and is what
  // newer remote actions are compared against.
  at: number;
  started?: number;
  position?: number;
  total?: number;
  played?: boolean;
  identity?: EpisodeIdentity;
};

type ConnectConfig = {
  provider: GpodderProvider;
  serverUrl: string;
  username: string;
  password: string;
  deviceId: string;
};

interface GpodderSyncStore {
  provider: GpodderProvider | null;
  serverUrl: string;
  username: string;
  // The account password (gPodder) or the app password Nextcloud's login flow
  // issued.
  password: string;
  deviceId: string;
  isConnected: boolean;
  subscriptionsSince: number;
  actionsSince: number;
  pendingAdds: string[];
  pendingRemoves: string[];
  // Feeds another device subscribed to whose first fetch failed here, retried
  // on the next sync because the server will not list them again.
  retryAdds: string[];
  pendingActions: Record<string, PendingEpisodeAction>;
  // Remote actions for the episode that was loaded in the player at the time,
  // applied by a later sync once it isn't.
  deferredActions: RemoteEpisodeAction[];
  lastSyncAt: number | null;
  lastSyncError: GpodderSyncError | null;
  connect: (config: ConnectConfig) => void;
  disconnect: () => void;
  noteSubscription: (url: string, subscribed: boolean) => void;
  clearPendingSubscriptions: (adds: string[], removes: string[]) => void;
  setRetryAdds: (urls: string[]) => void;
  setEpisodeAction: (id: string, action: PendingEpisodeAction) => void;
  clearEpisodeActions: (sent: Record<string, number>) => void;
  attachIdentities: (identities: Record<string, EpisodeIdentity>) => void;
  setDeferredActions: (actions: RemoteEpisodeAction[]) => void;
  setSubscriptionsSince: (since: number) => void;
  setActionsSince: (since: number) => void;
  setSyncResult: (error: GpodderSyncError | null) => void;
  __reset: () => void;
}

const MAX_PENDING_ACTIONS = 2000;

const initialState = {
  provider: null as GpodderProvider | null,
  serverUrl: "",
  username: "",
  password: "",
  deviceId: "",
  isConnected: false,
  subscriptionsSince: 0,
  actionsSince: 0,
  pendingAdds: [] as string[],
  pendingRemoves: [] as string[],
  retryAdds: [] as string[],
  pendingActions: {} as Record<string, PendingEpisodeAction>,
  deferredActions: [] as RemoteEpisodeAction[],
  lastSyncAt: null as number | null,
  lastSyncError: null as GpodderSyncError | null,
};

function capActions(
  actions: Record<string, PendingEpisodeAction>,
): Record<string, PendingEpisodeAction> {
  const ids = Object.keys(actions);
  if (ids.length <= MAX_PENDING_ACTIONS) return actions;
  ids.sort((a, b) => actions[a].at - actions[b].at);
  for (const id of ids.slice(0, ids.length - MAX_PENDING_ACTIONS)) {
    delete actions[id];
  }
  return actions;
}

const useGpodderSyncBase = create<GpodderSyncStore>()(
  persist(
    (set) => ({
      ...initialState,

      __reset: () => {
        set(() => ({ ...initialState }));
      },

      // A (re)connection starts from scratch: the first sync merges everything
      // this device has with everything the account has, which covers anything
      // that was queued before.
      connect: (config) => {
        set({
          ...initialState,
          ...config,
          isConnected: true,
        });
      },
      disconnect: () => {
        set({ ...initialState });
      },
      noteSubscription: (url, subscribed) => {
        set((state) => {
          const adds = state.pendingAdds.filter((item) => item !== url);
          const removes = state.pendingRemoves.filter((item) => item !== url);
          return subscribed
            ? { pendingAdds: [...adds, url], pendingRemoves: removes }
            : { pendingAdds: adds, pendingRemoves: [...removes, url] };
        });
      },
      clearPendingSubscriptions: (adds, removes) => {
        const sentAdds = new Set(adds);
        const sentRemoves = new Set(removes);
        set((state) => ({
          pendingAdds: state.pendingAdds.filter((url) => !sentAdds.has(url)),
          pendingRemoves: state.pendingRemoves.filter(
            (url) => !sentRemoves.has(url),
          ),
        }));
      },
      setRetryAdds: (retryAdds) => {
        set({ retryAdds });
      },
      setEpisodeAction: (id, action) => {
        set((state) => ({
          pendingActions: capActions({ ...state.pendingActions, [id]: action }),
        }));
      },
      // `sent` maps each uploaded episode to the `at` it was uploaded with, so a
      // change made while the upload was in flight stays queued.
      clearEpisodeActions: (sent) => {
        set((state) => {
          const next = { ...state.pendingActions };
          for (const [id, at] of Object.entries(sent)) {
            if (next[id]?.at === at) delete next[id];
          }
          return { pendingActions: next };
        });
      },
      attachIdentities: (identities) => {
        set((state) => {
          const next = { ...state.pendingActions };
          for (const [id, identity] of Object.entries(identities)) {
            if (next[id]) next[id] = { ...next[id], identity };
          }
          return { pendingActions: next };
        });
      },
      setDeferredActions: (deferredActions) => {
        set({ deferredActions });
      },
      setSubscriptionsSince: (subscriptionsSince) => {
        set({ subscriptionsSince });
      },
      setActionsSince: (actionsSince) => {
        set({ actionsSince });
      },
      setSyncResult: (error) => {
        set((state) => ({
          lastSyncError: error,
          lastSyncAt: error ? state.lastSyncAt : Date.now(),
          isConnected: error === "auth" ? false : state.isConnected,
        }));
      },
    }),
    {
      name: "gpodderSyncStore",
      storage: createJSONStorage(() =>
        createDynamicScopedStorage(currentAuthScope),
      ),
      skipHydration: true,
      partialize: (state) => ({
        provider: state.provider,
        serverUrl: state.serverUrl,
        username: state.username,
        password: state.password,
        deviceId: state.deviceId,
        isConnected: state.isConnected,
        subscriptionsSince: state.subscriptionsSince,
        actionsSince: state.actionsSince,
        pendingAdds: state.pendingAdds,
        pendingRemoves: state.pendingRemoves,
        retryAdds: state.retryAdds,
        pendingActions: state.pendingActions,
        deferredActions: state.deferredActions,
        lastSyncAt: state.lastSyncAt,
        lastSyncError: state.lastSyncError,
      }),
    },
  ),
);

const useGpodderSync = createSelectors(useGpodderSyncBase);

export const isGpodderSyncConnected = (): boolean => {
  const { provider, password, isConnected } = useGpodderSyncBase.getState();
  return provider !== null && password.length > 0 && isConnected;
};

export { useGpodderSyncBase };
export default useGpodderSync;
