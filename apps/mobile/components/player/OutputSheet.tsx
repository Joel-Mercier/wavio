import {
  type BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import Airplay from "lucide-react-native/icons/airplay";
import Cast from "lucide-react-native/icons/cast";
import Check from "lucide-react-native/icons/check";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import Smartphone from "lucide-react-native/icons/smartphone";
import Speaker from "lucide-react-native/icons/speaker";
import Tv from "lucide-react-native/icons/tv";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet } from "react-native";
import CastContext from "react-native-google-cast";
import { Uniwind } from "uniwind";
import BottomSheetModalComponent from "@/components/CenteredBottomSheetModal";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import GestureSlider from "@/components/GestureSlider";
import { Box } from "@/components/ui/box";
import {
  Checkbox,
  CheckboxIcon,
  CheckboxIndicator,
} from "@/components/ui/checkbox";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Switch } from "@/components/ui/switch";
import { Text } from "@/components/ui/text";
import {
  Toast,
  ToastDescription,
  ToastTitle,
  useToast,
} from "@/components/ui/toast";
import { VStack } from "@/components/ui/vstack";
import { useCanCast } from "@/hooks/player/useCanCast";
import { useCapabilities } from "@/hooks/useCapabilities";
import {
  AirPlayRouteButton,
  type AudioRoute,
  currentAudioRoute,
  isAirPlayAvailable,
  subscribeAudioRoute,
} from "@/modules/airplay-route";
import { isUpnpAvailable, type UpnpDevice } from "@/modules/upnp-cast";
import {
  castDisconnect,
  castScrubVolume,
  castSetVolume,
} from "@/services/cast";
import {
  isAlwaysRelayed,
  isCastRelayAvailable,
  setAlwaysRelayed,
  subscribeRelayPreferences,
} from "@/services/castRelay";
import {
  activate as activateJukebox,
  jukeboxCommitGain,
  jukeboxReconcileFromServer,
  jukeboxRefreshStatus,
  jukeboxScrubGain,
  playsOnJukebox,
  takeOverLocally,
} from "@/services/jukebox";
import {
  getCurrentTime,
  isPlaying as isLocalPlaying,
  pause as pauseLocal,
  play as playLocal,
} from "@/services/player";
import {
  upnpAddToGroup,
  upnpCommitDeviceVolume,
  upnpCommitVolume,
  upnpConnect,
  upnpDisconnect,
  upnpRefreshGroup,
  upnpRemoveFromGroup,
  upnpScrubDeviceVolume,
  upnpScrubVolume,
  upnpSearch,
  upnpStartDiscovery,
  upnpStopDiscovery,
} from "@/services/upnp";
import useCast from "@/stores/cast";
import useJukebox from "@/stores/jukebox";
import useQueue from "@/stores/queue";
import useUpnp from "@/stores/upnp";
import { logError } from "@/utils/log";
import { TOAST_DURATION } from "@/utils/toastDuration";

// The output sheet lives once at the app root (mounted in app/(app)/_layout), so
// any screen — the player chrome or the floating player — opens it through this
// module-level ref rather than prop-drilling one.
let mountedSheetRef: RefObject<BottomSheetModal | null> | null = null;
// Registered by the mounted sheet: whether UPnP belongs on its list depends on
// the active server, which only the component knows.
let mountedOnOpen: (() => void) | null = null;

export function openOutputSheet() {
  // Discovery starts now, not once the sheet has finished sliding in: the list
  // is scanning from its first frame rather than showing a finished, empty
  // search for the second or two the animation takes.
  mountedOnOpen?.();
  mountedSheetRef?.current?.present();
}

export function closeOutputSheet() {
  mountedSheetRef?.current?.dismiss();
}

// App-wide playback output picker. Mounted once at the app root and opened from
// anywhere via openOutputSheet (player chrome, floating player).
//
// Every output the app can reach lives here — this device, the server's jukebox,
// UPnP/DLNA renderers on the network, Chromecast — because they are alternatives
// to each other, and a row of separate buttons that hide one another was already
// confusing with two.
export default function OutputSheet() {
  const { t } = useTranslation();
  const toast = useToast();
  const [emerald500, gray200, gray500, white] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-gray-200",
    "--color-gray-500",
    "--color-white",
  ]) as string[];
  const sheetRef = useRef<BottomSheetModal>(null);
  const capabilities = useCapabilities();
  const casting = useCast((s) => s.active);
  const castDeviceName = useCast((s) => s.deviceName);
  const castDeviceId = useCast((s) => s.deviceId);
  const castVolume = useCast((s) => s.volume);
  const castAvailable = useCast((s) => s.available);
  const jukeboxActive = useJukebox((s) => s.active);
  const jukeboxGain = useJukebox((s) => s.gain);
  const jukeboxStatus = useJukebox((s) => s.status);
  const queueLength = useQueue((s) => s.queue.length);
  // The jukebox plays server track ids, which radio, podcast episodes and
  // audiobooks are not.
  const jukeboxCanPlayCurrent = useQueue((s) => {
    const track = s.currentIndex == null ? null : s.queue[s.currentIndex];
    return !track || playsOnJukebox(track);
  });
  const upnpConnected = useUpnp((s) => s.connected);
  const upnpDeviceId = useUpnp((s) => s.deviceId);
  const upnpDevices = useUpnp((s) => s.devices);
  const upnpScanning = useUpnp((s) => s.scanning);
  const upnpVolume = useUpnp((s) => s.volume);
  const upnpGroup = useUpnp((s) => s.group);
  const [pendingRooms, setPendingRooms] = useState<string[]>([]);

  const relayReceiver = !isCastRelayAvailable()
    ? null
    : casting && castDeviceId
      ? { owner: "cast" as const, id: castDeviceId }
      : upnpConnected && upnpDeviceId
        ? { owner: "upnp" as const, id: upnpDeviceId }
        : null;
  const alwaysRelay = useSyncExternalStore(
    subscribeRelayPreferences,
    () =>
      relayReceiver != null &&
      isAlwaysRelayed(relayReceiver.owner, relayReceiver.id),
  );

  const canCast = useCanCast();
  const showUpnp = canCast && isUpnpAvailable();
  const playingLocally = !jukeboxActive && !upnpConnected && !casting;
  const airPlay = isAirPlayAvailable();
  const [audioRoute, setAudioRoute] = useState<AudioRoute | null>(
    currentAudioRoute,
  );

  useEffect(() => {
    if (!airPlay) return;
    return subscribeAudioRoute(setAudioRoute);
  }, [airPlay]);

  // The connected Sonos speaker's household: the other rooms of its group, ticked,
  // and the rest, which could join. Listed here rather than as outputs of their
  // own, since tapping one there would move the music instead of adding a room.
  const sonosRooms = upnpGroup
    ? [
        ...upnpGroup.members
          .filter((member) => member.id !== upnpDeviceId)
          .map((member) => ({
            id: member.id,
            name: member.name,
            grouped: true,
          })),
        ...upnpGroup.candidates.map((candidate) => ({
          ...candidate,
          grouped: false,
        })),
      ].sort((a, b) => a.name.localeCompare(b.name))
    : [];
  const listedUpnpDevices = upnpDevices.filter(
    (device) => !sonosRooms.some((room) => room.id === device.id),
  );
  const upnpGrouped = (upnpGroup?.members.length ?? 0) > 1;

  useEffect(() => {
    mountedSheetRef = sheetRef;
    mountedOnOpen = () => {
      if (showUpnp) upnpStartDiscovery();
    };
    return () => {
      mountedSheetRef = null;
      mountedOnOpen = null;
    };
  }, [showUpnp]);

  const showError = useCallback(
    (message: string) => {
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>{message}</ToastDescription>
          </Toast>
        ),
      });
    },
    [t, toast],
  );

  // Whatever is playing elsewhere has to stop before something else starts, or
  // the listener ends up with two of them.
  const releaseCurrentOutput = useCallback(async () => {
    if (jukeboxActive) await takeOverLocally();
    if (upnpConnected) await upnpDisconnect();
    if (casting) await castDisconnect();
  }, [casting, jukeboxActive, upnpConnected]);

  const selectLocal = async () => {
    if (playingLocally) return;
    try {
      await releaseCurrentOutput();
    } catch (e) {
      logError(e);
    }
    sheetRef.current?.dismiss();
  };

  const selectJukebox = async () => {
    if (jukeboxActive) return;
    try {
      await releaseCurrentOutput();
    } catch (e) {
      logError(e);
    }
    const position = getCurrentTime();
    const wasPlaying = isLocalPlaying();
    pauseLocal();
    try {
      await activateJukebox({ position, autoplay: wasPlaying });
    } catch (error) {
      logError(error);
      if (wasPlaying) playLocal();
      showError(t("app.player.jukeboxErrorMessage"));
    }
  };

  const selectUpnpDevice = async (device: UpnpDevice) => {
    if (upnpDeviceId === device.id) return;
    try {
      await releaseCurrentOutput();
    } catch (e) {
      logError(e);
    }
    const connected = await upnpConnect(device);
    if (!connected) {
      showError(
        t("app.player.outputConnectErrorMessage", { name: device.name }),
      );
      return;
    }
    sheetRef.current?.dismiss();
  };

  const toggleSonosRoom = async (room: {
    id: string;
    name: string;
    grouped: boolean;
  }) => {
    if (pendingRooms.includes(room.id)) return;
    setPendingRooms((ids) => [...ids, room.id]);
    const changed = room.grouped
      ? await upnpRemoveFromGroup(room.id)
      : await upnpAddToGroup(room.id);
    setPendingRooms((ids) => ids.filter((id) => id !== room.id));
    if (!changed) {
      showError(t("app.player.outputGroupErrorMessage", { name: room.name }));
    }
  };

  const openChromecastPicker = async () => {
    // Without Google Play services (or on a TV) the Cast SDK never comes up,
    // and the picker would be a dead tap; say so instead.
    if (castAvailable === false) {
      showError(t("app.player.outputChromecastNoPlayServices"));
      return;
    }
    // Chromecast keeps its own device picker, which is also where an active
    // session is ended — so this hands off to it rather than mirroring its list.
    try {
      // Resolves false rather than throwing when the dialog can't be shown —
      // on Android that means no CastButton is attached (CastController), which
      // is otherwise a completely silent dead tap (issue #177).
      const shown = await CastContext.showCastDialog();
      if (!shown) showError(t("app.player.outputChromecastUnavailable"));
    } catch (e) {
      logError(e);
      showError(t("app.player.outputChromecastUnavailable"));
    }
  };

  const handleSheetChange = useCallback(
    (index: number) => {
      if (index < 0) {
        if (showUpnp) upnpStopDiscovery();
        return;
      }
      if (useUpnp.getState().connected) void upnpRefreshGroup();
      // Ping the server for live jukebox state rather than relying on stale
      // cached status. When a session is active, also pull the playlist so
      // another device's changes are reflected.
      if (capabilities.jukebox) {
        jukeboxRefreshStatus().catch(() => {});
        if (useJukebox.getState().active) {
          jukeboxReconcileFromServer().catch(() => {});
        }
      }
    },
    [capabilities.jukebox, showUpnp],
  );

  const outputRow = (
    key: string,
    icon: React.ReactNode,
    label: string,
    selected: boolean,
    onPress: () => void,
    subtitle?: string,
    trailing?: ReactNode,
  ) => (
    <FadeOutScaleDown key={key} onPress={onPress}>
      <HStack className="items-center justify-between">
        <HStack className="items-center flex-1 mr-4">
          {icon}
          <VStack className="ml-4 flex-1">
            <Text
              className="text-lg"
              numberOfLines={1}
              style={{ color: selected ? emerald500 : gray200 }}
            >
              {label}
            </Text>
            {subtitle && (
              <Text className="text-sm text-primary-100" numberOfLines={1}>
                {subtitle}
              </Text>
            )}
          </VStack>
        </HStack>
        {trailing ?? (selected && <Check size={20} color={emerald500} />)}
      </HStack>
    </FadeOutScaleDown>
  );

  return (
    <BottomSheetModalComponent
      ref={sheetRef}
      onChange={handleSheetChange}
      enableHalfExpand={false}
      backgroundStyle={{ backgroundColor: "rgb(41, 41, 41)" }}
      handleIndicatorStyle={{ backgroundColor: "#b3b3b3" }}
    >
      <BottomSheetScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ alignItems: "center" }}
      >
        <Box className="p-6 w-full mb-12">
          <HStack className="items-center mb-6">
            <Heading
              className="text-white font-normal"
              size="lg"
              numberOfLines={1}
            >
              {t("app.player.output")}
            </Heading>
          </HStack>

          <VStack className="gap-y-6">
            {outputRow(
              "local",
              <Smartphone
                size={20}
                color={playingLocally ? emerald500 : gray200}
              />,
              t("app.player.jukeboxDeviceThis"),
              playingLocally,
              selectLocal,
            )}

            {airPlay && playingLocally && (
              <Box>
                {outputRow(
                  "airplay",
                  <Airplay
                    size={20}
                    color={audioRoute?.airPlay ? emerald500 : gray200}
                  />,
                  audioRoute?.airPlay
                    ? audioRoute.name
                    : t("app.player.outputAirPlay"),
                  !!audioRoute?.airPlay,
                  () => {},
                  audioRoute?.airPlay
                    ? t("app.player.outputChromecastConnected")
                    : t("app.player.outputAirPlayHint"),
                )}
                {/* The system's own picker, invisible, over the row: iOS has no
                    public way to open it from a tap of ours. */}
                <AirPlayRouteButton
                  style={StyleSheet.absoluteFill}
                  tint="transparent"
                  activeTint="transparent"
                />
              </Box>
            )}

            {capabilities.jukebox &&
              (jukeboxActive || jukeboxCanPlayCurrent) &&
              outputRow(
                "jukebox",
                <Speaker
                  size={20}
                  color={jukeboxActive ? emerald500 : gray200}
                />,
                t("app.player.jukebox"),
                jukeboxActive,
                selectJukebox,
              )}

            {showUpnp && (
              <>
                <HStack className="items-center justify-between mt-2">
                  <Text className="text-sm text-primary-100">
                    {t("app.player.outputSpeakersAndTvs")}
                  </Text>
                  {upnpScanning ? (
                    <ActivityIndicator size="small" color={gray200} />
                  ) : (
                    <FadeOutScaleDown onPress={upnpSearch}>
                      <RefreshCw size={18} color={gray200} />
                    </FadeOutScaleDown>
                  )}
                </HStack>
                {listedUpnpDevices.length === 0 ? (
                  <Text className="text-sm text-primary-100">
                    {upnpScanning
                      ? t("app.player.outputScanning")
                      : t("app.player.outputNoDevices")}
                  </Text>
                ) : (
                  listedUpnpDevices.map((device) =>
                    outputRow(
                      device.id,
                      device.isTV ? (
                        <Tv
                          size={20}
                          color={
                            upnpDeviceId === device.id ? emerald500 : gray200
                          }
                        />
                      ) : (
                        <Speaker
                          size={20}
                          color={
                            upnpDeviceId === device.id ? emerald500 : gray200
                          }
                        />
                      ),
                      device.name,
                      upnpDeviceId === device.id,
                      () => selectUpnpDevice(device),
                    ),
                  )
                )}
                {sonosRooms.length > 0 && (
                  <Text className="text-sm text-primary-100 mt-2">
                    {t("app.player.outputAddRooms")}
                  </Text>
                )}
                {sonosRooms.map((room) =>
                  outputRow(
                    room.id,
                    <Speaker
                      size={20}
                      color={room.grouped ? emerald500 : gray200}
                    />,
                    room.name,
                    room.grouped,
                    () => toggleSonosRoom(room),
                    undefined,
                    pendingRooms.includes(room.id) ? (
                      <ActivityIndicator size="small" color={gray200} />
                    ) : (
                      <Checkbox
                        value={room.id}
                        isChecked={room.grouped}
                        onChange={() => toggleSonosRoom(room)}
                        size="lg"
                        isInvalid={false}
                        isDisabled={false}
                        defaultIsChecked={false}
                      >
                        <CheckboxIndicator className="rounded-full border-2 border-primary-100 data-[checked=true]:bg-emerald-500 data-[checked=true]:border-emerald-500">
                          <CheckboxIcon
                            as={Check}
                            className="text-primary-800"
                          />
                        </CheckboxIndicator>
                      </Checkbox>
                    ),
                  ),
                )}
              </>
            )}

            {canCast &&
              outputRow(
                "chromecast",
                <Cast size={20} color={casting ? emerald500 : gray200} />,
                (casting && castDeviceName) || t("app.player.outputChromecast"),
                casting,
                openChromecastPicker,
                casting
                  ? t("app.player.outputChromecastConnected")
                  : castAvailable === false
                    ? t("app.player.outputChromecastNoPlayServicesHint")
                    : undefined,
              )}

            {!canCast && (
              <Text className="text-sm text-primary-100">
                {airPlay
                  ? `${t("app.player.outputCastingUnavailable")} ${t("app.player.outputCastingUseAirPlay")}`
                  : t("app.player.outputCastingUnavailable")}
              </Text>
            )}

            {jukeboxActive && (
              <VStack className="gap-y-2">
                <Text className="text-sm text-primary-100">
                  {t("app.player.jukeboxGain")}
                </Text>
                <GestureSlider
                  value={jukeboxGain}
                  onScrub={jukeboxScrubGain}
                  onComplete={jukeboxCommitGain}
                />
                {jukeboxStatus && (
                  <Text className="text-sm text-primary-100 mt-2">
                    {t("app.player.jukeboxStatus", {
                      state: jukeboxStatus.playing
                        ? t("app.player.jukeboxStatePlaying")
                        : t("app.player.jukeboxStatePaused"),
                      index: (jukeboxStatus.currentIndex ?? 0) + 1,
                      total: queueLength,
                    })}
                  </Text>
                )}
              </VStack>
            )}

            {upnpConnected && (
              <VStack className="gap-y-2">
                <Text className="text-sm text-primary-100">
                  {upnpGrouped
                    ? t("app.player.outputGroupVolume")
                    : t("app.player.jukeboxGain")}
                </Text>
                <GestureSlider
                  value={upnpVolume}
                  onScrub={upnpScrubVolume}
                  onComplete={upnpCommitVolume}
                />
                {upnpGrouped &&
                  upnpGroup?.members.map(
                    (member) =>
                      member.volume != null && (
                        <VStack key={member.id} className="gap-y-2 mt-2">
                          <Text
                            className="text-sm text-primary-100"
                            numberOfLines={1}
                          >
                            {member.name}
                          </Text>
                          <GestureSlider
                            value={member.volume}
                            onScrub={(volume) =>
                              upnpScrubDeviceVolume(member.id, volume)
                            }
                            onComplete={(volume) =>
                              upnpCommitDeviceVolume(member.id, volume)
                            }
                          />
                        </VStack>
                      ),
                  )}
              </VStack>
            )}

            {casting && (
              <VStack className="gap-y-2">
                <Text className="text-sm text-primary-100">
                  {t("app.player.jukeboxGain")}
                </Text>
                <GestureSlider
                  value={castVolume}
                  onScrub={castScrubVolume}
                  onComplete={castSetVolume}
                />
              </VStack>
            )}

            {relayReceiver && (
              <HStack className="items-center justify-between">
                <VStack className="flex-1 mr-4">
                  <Text className="text-lg" style={{ color: gray200 }}>
                    {t("app.player.outputAlwaysRelay")}
                  </Text>
                  <Text className="text-sm text-primary-100">
                    {t("app.player.outputAlwaysRelayHint")}
                  </Text>
                </VStack>
                <Switch
                  size="md"
                  trackColor={{ false: gray500, true: emerald500 }}
                  thumbColor={white}
                  value={alwaysRelay}
                  onToggle={(value: boolean) =>
                    setAlwaysRelayed(
                      relayReceiver.owner,
                      relayReceiver.id,
                      value,
                    )
                  }
                />
              </HStack>
            )}
          </VStack>
        </Box>
      </BottomSheetScrollView>
    </BottomSheetModalComponent>
  );
}
