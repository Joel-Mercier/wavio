import { Redirect, Stack } from "expo-router";
import { type ReactNode, useCallback, useEffect } from "react";
import {
  AppState,
  type AppStateStatus,
  useWindowDimensions,
} from "react-native";
import { Drawer } from "react-native-drawer-layout";
import { useCSSVariable } from "uniwind";
import AppErrorBoundary from "@/components/AppErrorBoundary";
import AutoDownloadsController from "@/components/AutoDownloadsController";
import DrawerMenu from "@/components/DrawerMenu";
import DownloaderPickerSheet from "@/components/downloaders/DownloaderPickerSheet";
import LidarrDownloadsWatcher from "@/components/downloaders/lidarr/LidarrDownloadsWatcher";
import TidarrDownloadsWatcher from "@/components/downloaders/tidarr/TidarrDownloadsWatcher";
import FloatingPlayer from "@/components/FloatingPlayer";
import LibrarySyncController from "@/components/LibrarySyncController";
import IncompleteScanNotice from "@/components/local/IncompleteScanNotice";
import LibraryAutoScanController from "@/components/local/LibraryAutoScanController";
import LocalLibraryIndexing from "@/components/local/LocalLibraryIndexing";
import OfflineMutationsSync from "@/components/OfflineMutationsSync";
import CastController from "@/components/player/CastController";
import OutputSheet from "@/components/player/OutputSheet";
import PlaybackNoticeToast from "@/components/player/PlaybackNoticeToast";
import QueueStyleSheet from "@/components/player/QueueStyleSheet";
import ResumeDialogs from "@/components/player/ResumeDialogs";
import SleepTimerSheet from "@/components/player/SleepTimerSheet";
import ServerExtensionsSync from "@/components/ServerExtensionsSync";
import TrackSelectionBar from "@/components/tracks/TrackSelectionBar";
import UpdateGate from "@/components/update/UpdateGate";
import { queryClient, setCacheRestoring } from "@/config/queryClient";
import { restorePersistedQueries } from "@/config/queryPersister";
import { withScopedWritesSuspended } from "@/config/storage";
import useMusicFolderSelection from "@/hooks/useMusicFolderSelection";
import { initAudiobookSync } from "@/services/audiobookPlayback";
import { initAudiobookDownloads } from "@/services/audiobooks/downloads";
import { refreshJellyfinAudiobookLibraries } from "@/services/audiobooks/jellyfin";
import { isIndexBackedType } from "@/services/backend/serverTraits";
import { initGpodderSync, stopGpodderSync } from "@/services/gpodderSync/sync";
import { initJukeboxOnLaunch } from "@/services/jukebox";
import {
  initLastFmScrobbler,
  resetLastFmScrobbler,
  stopLastFmScrobbler,
} from "@/services/lastFm/scrobbler";
import {
  initListenBrainzScrobbler,
  resetListenBrainzScrobbler,
  stopListenBrainzScrobbler,
} from "@/services/listenBrainz/scrobbler";
import { probeServer, resetServerReachable } from "@/services/network";
import {
  artworkCacheService,
  librarySyncService,
  offlineDownloadService,
} from "@/services/offline";
import { autoDownloadService } from "@/services/offline/autoDownloadService";
import {
  initOfflineMutationReplay,
  resetOfflineMutationReplay,
  stopOfflineMutationReplay,
} from "@/services/offlineMutations/replay";
import {
  resetPlayerForScopeChange,
  savePlaybackPosition,
} from "@/services/player";
import {
  flushPlayQueue,
  initPlayQueueSync,
  stopPlayQueueSync,
} from "@/services/playQueueSync";
import { flushPodcastProgress } from "@/services/podcastProgress";
import { loadResumePositions } from "@/services/resumePositions";
import { rewriteQueueRoutes } from "@/services/routeSwap";
import {
  clearTrackCacheForScope,
  discardInFlightCacheWrites,
} from "@/services/trackCache";
import { resumeTrackCachePrefetch } from "@/services/trackCache/prefetcher";
import { initUpnpOnLaunch, upnpRelease } from "@/services/upnp";
import useActivity from "@/stores/activity";
import useApp from "@/stores/app";
import { useAudiobookDownloadsBase } from "@/stores/audiobookDownloads";
import { useAudiobookProgressBase } from "@/stores/audiobookProgress";
import useAudiobookshelf from "@/stores/audiobookshelf";
import useAudioMuse from "@/stores/audioMuse";
import useAuth, { currentAuthScope, useAuthBase } from "@/stores/auth";
import useBookmarks from "@/stores/bookmarks";
import useCapabilityOverrides from "@/stores/capabilityOverrides";
import useCarAuto from "@/stores/carAuto";
import useGpodderSync from "@/stores/gpodderSync";
import useHiddenTracks from "@/stores/hiddenTracks";
import { useJellyfinAudiobooksBase } from "@/stores/jellyfinAudiobooks";
import useLastFm from "@/stores/lastFm";
import useLibrarySync from "@/stores/librarySync";
import useLidarr from "@/stores/lidarr";
import useListenBrainz from "@/stores/listenBrainz";
import useLocalLibrary, { consumeLocalRescanFlag } from "@/stores/localLibrary";
import useLrclibPicks from "@/stores/lrclibPicks";
import useMusicBrainz from "@/stores/musicbrainz";
import useOffline from "@/stores/offline";
import useOfflineMutations from "@/stores/offlineMutations";
import usePlayHistory from "@/stores/playHistory";
import usePlaylists from "@/stores/playlists";
import usePlaylistTargets from "@/stores/playlistTargets";
import useQueue from "@/stores/queue";
import useRecentPlays from "@/stores/recentPlays";
import useRecentSearches from "@/stores/recentSearches";
import { useServerExtensionsBase } from "@/stores/serverExtensions";
import useSoulSync from "@/stores/soulsync";
import useTidarr from "@/stores/tidarr";
import useTrackCache from "@/stores/trackCache";
import useTrackSelection from "@/stores/trackSelection";
import useUpnp from "@/stores/upnp";
import { logError } from "@/utils/log";

// Module-level so it survives AppLayout unmount/remount during the
// logout → login flow used by switchToServer.
let lastHydratedScope: string | null = null;
// Set on logout so the next login re-runs the hydration pass even when the scope
// is unchanged (e.g. sign out of the local library, change its folders on the
// login screen, sign back in). Without it the `lastHydratedScope === scope`
// guard would skip rehydration — and the local-library rescan flag consumption
// below — leaving the previous library's index and scan stamp in place.
let needsRehydrate = false;

// Isolates the drawer's open-state subscription so toggling it re-renders only
// this wrapper — not AppLayout, whose re-render would recreate the whole Stack
// navigator config and flicker the screen. `children` (the Stack subtree) stays
// referentially stable, so it's skipped on open/close.
function AppDrawer({ children }: { children: ReactNode }) {
  const showDrawer = useApp((s) => s.showDrawer);
  const setShowDrawer = useApp((s) => s.setShowDrawer);
  const isWideLayout = useApp((s) => s.isWideLayout);
  const { width } = useWindowDimensions();
  const primary600 = useCSSVariable("--color-primary-600") as
    | string
    | undefined;
  const openDrawer = useCallback(() => setShowDrawer(true), [setShowDrawer]);
  const closeDrawer = useCallback(() => setShowDrawer(false), [setShowDrawer]);
  const renderDrawerContent = useCallback(
    () => <DrawerMenu onClose={closeDrawer} />,
    [closeDrawer],
  );
  return (
    <Drawer
      open={showDrawer}
      onOpen={openDrawer}
      onClose={closeDrawer}
      drawerPosition="left"
      drawerType="front"
      drawerStyle={{
        backgroundColor: primary600,
        // The lg drawer was 3/4 of the screen — far too wide in landscape;
        // roughly halve it there.
        width: isWideLayout ? width * 0.4 : "75%",
      }}
      renderDrawerContent={renderDrawerContent}
    >
      {children}
    </Drawer>
  );
}

export default function AppLayout() {
  const isAuthenticated = useAuth((store) => store.isAuthenticated);
  const serverType = useAuthBase((s) => s.serverType);
  const localLibReady = useLocalLibrary((s) => s.ready);
  const lastScanAt = useLocalLibrary((s) => s.lastScanAt);
  useMusicFolderSelection();

  useEffect(() => {
    if (!isAuthenticated) return;
    const scope = currentAuthScope();
    if (lastHydratedScope === scope && !needsRehydrate) return;
    needsRehydrate = false;
    // Only reset when switching to a *different* (server, user) scope. On the
    // initial hydration after app start the in-memory state is already the
    // initial defaults, and a reset here would race the async rehydrate and
    // wipe data that's about to be restored from storage. A same-scope re-login
    // (needsRehydrate) also isn't a scope change — the memory already holds this
    // scope's data — so it must not reset either.
    const isScopeChange =
      lastHydratedScope !== null && lastHydratedScope !== scope;
    // Captured before the reassignment: the prefetch cache's files are stored
    // under the *outgoing* scope's directory, and by the time the reset below
    // runs every scope-derived path already points at the incoming server.
    const outgoingScope = lastHydratedScope;
    lastHydratedScope = scope;
    if (__DEV__) console.log("[app] Hydrating scoped stores for scope", scope);
    if (isScopeChange) {
      // Suspended writes: these resets clear the previous scope's data from
      // memory, but persist would flush the resulting initial state straight
      // into the *incoming* scope's bucket, wiping what the rehydrate below is
      // about to read. See withScopedWritesSuspended.
      withScopedWritesSuspended(() => {
        stopPlayQueueSync();
        // A renderer left connected would keep receiving the incoming scope's
        // queue. Stops it and clears the session in memory; the store write is
        // suspended like the others, so the outgoing scope keeps its copy.
        void upnpRelease();
        useUpnp.getState().__reset();
        useRecentPlays.getState().__reset();
        useRecentSearches.getState().__reset();
        usePlaylists.getState().__reset();
        useActivity.getState().__reset();
        usePlayHistory.getState().__reset();
        useHiddenTracks.getState().__reset();
        useQueue.getState().__reset();
        // Mirror cold-start hydration on the player so the new scope's restored
        // queue loads silently instead of auto-playing. Must run after the queue
        // __reset above (so the store reports not-hydrated) and before the
        // rehydrate below.
        resetPlayerForScopeChange();
        useOffline.getState().__reset();
        librarySyncService.reset();
        autoDownloadService.reset();
        artworkCacheService.reset();
        useLibrarySync.getState().__reset();
        resetOfflineMutationReplay();
        useOfflineMutations.getState().__reset();
        useLocalLibrary.getState().__reset();
        useBookmarks.getState().__reset();
        useLrclibPicks.getState().__reset();
        useCarAuto.getState().__reset();
        useCapabilityOverrides.getState().__reset();
        useLidarr.getState().__reset();
        useSoulSync.getState().__reset();
        useTidarr.getState().__reset();
        useMusicBrainz.getState().__reset();
        useAudioMuse.getState().__reset();
        useAudiobookshelf.getState().__reset();
        useAudiobookProgressBase.getState().__reset();
        useAudiobookDownloadsBase.getState().__reset();
        useJellyfinAudiobooksBase.getState().__reset();
        // Stop the drain loop before wiping the queue, so an in-flight batch
        // can't remove listens from the incoming scope's freshly hydrated queue.
        resetListenBrainzScrobbler();
        useListenBrainz.getState().__reset();
        resetLastFmScrobbler();
        useLastFm.getState().__reset();
        stopGpodderSync();
        useGpodderSync.getState().__reset();
        // The cache files live under the *outgoing* scope's directory and are
        // re-derivable, so the index is simply dropped rather than migrated.
        // Any download still writing carries the old scope's ids, hence the
        // discard alongside it.
        discardInFlightCacheWrites();
        useTrackCache.getState().__reset();
        if (outgoingScope) clearTrackCacheForScope(outgoingScope);
        useServerExtensionsBase.getState().reset();
        // Neither is persisted, so this only clears the in-memory copies — a
        // selection or a "recent playlist" shortcut still holding the outgoing
        // server's ids.
        useTrackSelection.getState().__reset();
        usePlaylistTargets.getState().__reset();
      });
      // Clear the previous server's reachability state so the new server starts
      // optimistic; the probe below confirms it.
      resetServerReachable();
    }

    // Restore the persisted React Query cache for this scope. On a server
    // switch, clear the in-memory cache first so the previous server's data is
    // never visible, then restore the new scope's queries (read from the active
    // scope's `<scope>:wavio-rq:*` keys).
    setCacheRestoring(true);
    void (async () => {
      try {
        if (isScopeChange) {
          await queryClient.cancelQueries();
          queryClient.clear();
        }
        restorePersistedQueries();
      } catch (error) {
        logError("[app] Failed to restore persisted query cache", error);
      } finally {
        setCacheRestoring(false);
      }
    })();
    useRecentPlays.persist.rehydrate();
    useRecentSearches.persist.rehydrate();
    usePlaylists.persist.rehydrate();
    useActivity.persist.rehydrate();
    usePlayHistory.persist.rehydrate();
    // Ahead of the queue: the restored book's file resumes from these.
    useAudiobookshelf.persist.rehydrate();
    useAudiobookProgressBase.persist.rehydrate();
    useAudiobookDownloadsBase.persist.rehydrate();
    useJellyfinAudiobooksBase.persist.rehydrate();
    // Ahead of the queue too: a server queue restore filters against it.
    useHiddenTracks.persist.rehydrate();
    useQueue.persist.rehydrate();
    // The queue bakes absolute URLs, and the session may have cold-started on a
    // different route than the one it was saved under (the active route is
    // persisted). Rehydration is synchronous, so this sees the restored queue.
    rewriteQueueRoutes();
    useOffline.persist.rehydrate();
    useUpnp.persist.rehydrate();
    // Rehydration is synchronous, so the restored queue is visible here: pick
    // up downloads interrupted by an app kill (or left queued by the previous
    // scope's sign-out) instead of waiting for a connectivity change to
    // incidentally kick the queue.
    offlineDownloadService.resume();
    // Two scopes that both have a rule on leave the rule flags unchanged across
    // the switch, so the controller's effect wouldn't see it.
    void autoDownloadService.kick();
    // Same reasoning, and it has to be here rather than in a component effect:
    // the artwork queue is in-memory only, so what an app kill lost is re-derived
    // from the collections, tracks and queue this rehydrate just restored — a
    // child component's effect flushes before this one and would only ever see
    // an empty store.
    artworkCacheService.resume();
    useTrackCache.persist.rehydrate();
    // Same reasoning as the resume() above: rehydration is synchronous, so the
    // restored queue is visible here and prefetching picks up where an app kill
    // left off instead of waiting for the user to touch the queue.
    resumeTrackCachePrefetch();
    useLibrarySync.persist.rehydrate();
    useBookmarks.persist.rehydrate();
    useLrclibPicks.persist.rehydrate();
    useCarAuto.persist.rehydrate();
    useCapabilityOverrides.persist.rehydrate();
    useLidarr.persist.rehydrate();
    useSoulSync.persist.rehydrate();
    useTidarr.persist.rehydrate();
    useMusicBrainz.persist.rehydrate();
    useAudioMuse.persist.rehydrate();
    initAudiobookSync();
    initAudiobookDownloads();
    void refreshJellyfinAudiobookLibraries().catch(() => {});
    useListenBrainz.persist.onFinishHydration(() => {
      initListenBrainzScrobbler();
    });
    useListenBrainz.persist.rehydrate();
    useLastFm.persist.onFinishHydration(() => {
      initLastFmScrobbler();
    });
    useLastFm.persist.rehydrate();
    useGpodderSync.persist.onFinishHydration(() => {
      initGpodderSync();
    });
    useGpodderSync.persist.rehydrate();
    useOfflineMutations.persist.onFinishHydration(() => {
      initOfflineMutationReplay();
    });
    useOfflineMutations.persist.rehydrate();
    // Flag the local-library store ready once its saved scan summary is back, so
    // the first-login indexing gate below can trust `lastScanAt`. If the source
    // folders changed on the login screen, force a rescan now (post-hydration,
    // so favourites aren't clobbered) by clearing the restored `lastScanAt`.
    void Promise.resolve(useLocalLibrary.persist.rehydrate()).then(() => {
      if (consumeLocalRescanFlag()) {
        useLocalLibrary.getState().requestRescan(false);
      }
      useLocalLibrary.getState().setReady();
    });

    // Once the local queue is in place, start server play-queue sync (which may
    // restore the server's queue when prioritised) and prime resume positions.
    useQueue.persist.onFinishHydration(() => {
      void initPlayQueueSync();
      void loadResumePositions();
      // If playback was still going elsewhere when the app was last closed — a
      // jukebox on the server, a UPnP renderer — re-check and prompt the user to
      // resume control. In sequence: the renderer check stands down while a
      // jukebox session is active, which the jukebox check may have just cleared.
      void initJukeboxOnLaunch().finally(() => {
        void initUpnpOnLaunch();
      });
    });

    // Confirm the active server is reachable (covers cold start and server
    // switch); NetInfo's optimistic default would otherwise leave us "online".
    void probeServer();
  }, [isAuthenticated]);

  // Persist the play queue to the server, and the in-flight track and podcast
  // positions to storage, promptly when leaving the app.
  useEffect(() => {
    if (!isAuthenticated) return;
    const onChange = (status: AppStateStatus) => {
      if (status === "background" || status === "inactive") {
        savePlaybackPosition();
        flushPlayQueue();
        flushPodcastProgress();
      }
    };
    const sub = AppState.addEventListener("change", onChange);
    return () => sub.remove();
  }, [isAuthenticated]);

  // Tear down sync subscriptions on sign-out so a fresh login re-initialises.
  useEffect(() => {
    if (isAuthenticated) return;
    // Force the hydration pass to run on the next login even if the scope is
    // unchanged, so a same-scope re-sign-in still rehydrates and consumes the
    // local-library rescan flag.
    needsRehydrate = true;
    stopPlayQueueSync();
    stopOfflineMutationReplay();
    stopListenBrainzScrobbler();
    stopLastFmScrobbler();
    stopGpodderSync();
  }, [isAuthenticated]);

  if (!isAuthenticated) {
    if (__DEV__)
      console.log("[app] User is not authenticated, redirecting to login");
    return <Redirect href="/(auth)/login" />;
  }

  // First login into an index-backed library: hold on the indexing screen
  // (spinner + live scan steps) until the on-device index is built, then fall
  // through to render the app — which lands on Home. `!localLibReady` covers the
  // brief window before the saved scan summary has rehydrated, so Home never
  // flashes.
  if (
    isIndexBackedType(serverType) &&
    (!localLibReady || lastScanAt === undefined)
  ) {
    return <LocalLibraryIndexing />;
  }

  if (__DEV__)
    console.log("[app] User is authenticated, rendering (app) layout");
  return (
    <>
      <AppDrawer>
        <AppErrorBoundary variant="inline">
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="playlists/new" />
            <Stack.Screen name="playlists/new-smart" />
            <Stack.Screen name="playlists/new-ai" />
            <Stack.Screen name="playlists/new-fingerprint" />
            <Stack.Screen name="playlists/new-path" />
            <Stack.Screen name="playlists/new-mood" />
            <Stack.Screen name="recording-search" />
            <Stack.Screen name="playlists/[id]/edit-rules" />
            <Stack.Screen name="internet-radio-stations/new" />
            <Stack.Screen name="podcast-channels/new" />
            <Stack.Screen
              name="player"
              options={{
                gestureEnabled: true,
                fullScreenGestureEnabled: true,
                gestureDirection: "vertical",
                animationDuration: 300,
                animation: "fade_from_bottom",
                presentation: "formSheet",
                sheetAllowedDetents: [1.0],
                // Android: extend the sheet behind the top inset so the [1.0]
                // detent truly covers the screen (no underlying view peeking at
                // the top) and the screen's own paddingTop: insets.top isn't
                // stacked on top of a second inset gap.
                sheetShouldOverflowTopInset: true,
              }}
            />
            <Stack.Screen
              name="lyrics"
              options={{
                gestureEnabled: true,
                fullScreenGestureEnabled: true,
                gestureDirection: "vertical",
                animationDuration: 300,
                animation: "fade_from_bottom",
                presentation: "formSheet",
                sheetAllowedDetents: [1.0],
                sheetShouldOverflowTopInset: true,
              }}
            />
          </Stack>
        </AppErrorBoundary>
        <FloatingPlayer />
        <TrackSelectionBar />
      </AppDrawer>
      <OfflineMutationsSync />
      <IncompleteScanNotice />
      <PlaybackNoticeToast />
      <LidarrDownloadsWatcher />
      <TidarrDownloadsWatcher />
      <DownloaderPickerSheet />
      <AutoDownloadsController />
      <LibrarySyncController />
      <LibraryAutoScanController />
      <ServerExtensionsSync />
      <ResumeDialogs />
      <OutputSheet />
      <SleepTimerSheet />
      <QueueStyleSheet />
      <CastController />
      <UpdateGate />
    </>
  );
}
