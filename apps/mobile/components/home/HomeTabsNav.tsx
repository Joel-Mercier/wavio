import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import Cast from "lucide-react-native/icons/cast";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollViewInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { openOutputSheet } from "@/components/player/OutputSheet";
import { tabHeaderTintAt } from "@/components/TabHeaderGradient";
import { Avatar, AvatarFallbackText } from "@/components/ui/avatar";
import { Badge, BadgeText } from "@/components/ui/badge";
import { HStack } from "@/components/ui/hstack";
import { ScrollView } from "@/components/ui/scroll-view";
import { useCanCast } from "@/hooks/player/useCanCast";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useAnyFeatureEnabled, useEnabledFeatures } from "@/services/features";
import useApp from "@/stores/app";
import useAuth from "@/stores/auth";
import useCast from "@/stores/cast";
import useJukebox from "@/stores/jukebox";
import useUpnp from "@/stores/upnp";
import { cn } from "@/utils/tailwind";

type ActiveTab =
  | "music"
  | "podcasts"
  | "favoritePodcasts"
  | "internetRadioStations"
  | "internetRadioStationsFavorites"
  | "audiobooks"
  | "audiobookFavorites";

interface HomeTabsNavProps {
  active: ActiveTab;
}

// Depth of the chip row below the safe-area top (my-6 margin + half the row),
// so its edge fades blend into the header gradient instead of into black.
const CHIP_ROW_DEPTH = 40;

// Persist horizontal scroll across screen navigations within the home tab.
let persistedScrollX = 0;

export default function HomeTabsNav({ active }: HomeTabsNavProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isWideLayout = useApp((store) => store.isWideLayout);
  const setShowDrawer = useApp((store) => store.setShowDrawer);
  const username = useAuth((store) => store.username);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [white, emerald500] = Uniwind.getCSSVariable([
    "--color-white",
    "--color-emerald-500",
  ]) as string[];
  const capabilities = useCapabilities();
  const isOnline = useIsOnline();
  const jukeboxActive = useJukebox((s) => s.active);
  const upnpConnected = useUpnp((s) => s.connected);
  const casting = useCast((s) => s.active);
  const playingRemotely = jukeboxActive || upnpConnected || casting;
  // Not gated on a playing track, unlike the player's own button: from here
  // the output is picked before anything plays, and the sheet copes with an
  // empty queue.
  const canCast = useCanCast();
  const hasOutputs = capabilities.jukebox || canCast;
  const features = useEnabledFeatures();
  const showChips = useAnyFeatureEnabled();

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    persistedScrollX = e.nativeEvent.contentOffset.x;
  };

  const [fadeTint, fadeTintTransparent] = tabHeaderTintAt(
    CHIP_ROW_DEPTH,
    insets.top,
  );

  const showPodcastsSplit =
    active === "podcasts" || active === "favoritePodcasts";
  const showRadioSplit =
    active === "internetRadioStations" ||
    active === "internetRadioStationsFavorites";
  const showAudiobooksSplit =
    active === "audiobooks" || active === "audiobookFavorites";

  return (
    <HStack
      className={cn(
        "pl-6 gap-x-4 items-center",
        isWideLayout ? "mb-6" : "my-6",
      )}
      style={{ paddingTop: insets.top }}
    >
      <FadeOutScaleDown
        testID="open-drawer-button"
        onPress={() => setShowDrawer(true)}
      >
        <Avatar className="border-emerald-500 border-2 w-10 h-10">
          <AvatarFallbackText className="font-body ">
            {username}
          </AvatarFallbackText>
        </Avatar>
      </FadeOutScaleDown>
      {hasOutputs && (
        <FadeOutScaleDown
          testID="home-output-button"
          disabled={!isOnline}
          onPress={openOutputSheet}
        >
          <Cast size={24} color={playingRemotely ? emerald500 : white} />
        </FadeOutScaleDown>
      )}
      {showChips && (
        <HStack className="flex-1 items-center relative">
          <ScrollView
            ref={scrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentOffset={{ x: persistedScrollX, y: 0 }}
            onScroll={handleScroll}
            scrollEventThrottle={16}
            contentContainerStyle={{ paddingRight: 32 }}
          >
            <HStack className="items-center ml-4">
              <FadeOutScaleDown
                onPress={() => router.navigate("/(app)/(tabs)/(home)")}
              >
                <Badge
                  className={`rounded-full ${active === "music" ? "bg-emerald-500" : "bg-primary-500"} px-4 py-1 mr-2`}
                >
                  <BadgeText className="normal-case text-md text-white">
                    {t("app.home.tabs.music")}
                  </BadgeText>
                </Badge>
              </FadeOutScaleDown>
              {!features.podcasts ? null : showPodcastsSplit ? (
                <Badge className="p-0 bg-transparent">
                  <FadeOutScaleDown
                    onPress={() =>
                      router.navigate("/(app)/(tabs)/(home)/podcasts")
                    }
                  >
                    <Badge className="rounded-full rounded-r-none bg-emerald-500 px-4 py-1 pr-4">
                      <BadgeText className="normal-case text-md text-white">
                        {t("app.home.tabs.podcasts")}
                      </BadgeText>
                    </Badge>
                  </FadeOutScaleDown>
                  <FadeOutScaleDown
                    onPress={() =>
                      router.navigate("/(app)/(tabs)/(home)/favorite-podcasts")
                    }
                  >
                    <Badge
                      className={`rounded-full rounded-l-none ${active === "favoritePodcasts" ? "bg-emerald-600" : "bg-primary-500"} text-primary-800 px-4 py-1 mr-2`}
                    >
                      <BadgeText className="normal-case text-md text-white">
                        {t("app.home.tabs.favoritePodcasts")}
                      </BadgeText>
                    </Badge>
                  </FadeOutScaleDown>
                </Badge>
              ) : (
                <FadeOutScaleDown
                  onPress={() =>
                    router.navigate("/(app)/(tabs)/(home)/podcasts")
                  }
                >
                  <Badge className="rounded-full bg-primary-500 px-4 py-1 mr-2">
                    <BadgeText className="normal-case text-md text-white">
                      {t("app.home.tabs.podcasts")}
                    </BadgeText>
                  </Badge>
                </FadeOutScaleDown>
              )}
              {!features.internetRadio ? null : showRadioSplit ? (
                <Badge className="p-0 bg-transparent">
                  <FadeOutScaleDown
                    onPress={() =>
                      router.navigate(
                        "/(app)/(tabs)/(home)/internet-radio-stations",
                      )
                    }
                  >
                    <Badge className="rounded-full rounded-r-none bg-emerald-500 px-4 py-1 pr-4">
                      <BadgeText className="normal-case text-md text-white">
                        {t("app.home.tabs.internetRadioStations")}
                      </BadgeText>
                    </Badge>
                  </FadeOutScaleDown>
                  <FadeOutScaleDown
                    onPress={() =>
                      router.navigate(
                        "/(app)/(tabs)/(home)/internet-radio-stations/favorites",
                      )
                    }
                  >
                    <Badge
                      className={`rounded-full rounded-l-none ${active === "internetRadioStationsFavorites" ? "bg-emerald-600" : "bg-primary-500"} text-primary-800 px-4 py-1 mr-2`}
                    >
                      <BadgeText className="normal-case text-md text-white">
                        {t("app.home.tabs.radioFavorites")}
                      </BadgeText>
                    </Badge>
                  </FadeOutScaleDown>
                </Badge>
              ) : (
                <FadeOutScaleDown
                  testID="home-radio-tab"
                  onPress={() =>
                    router.navigate(
                      "/(app)/(tabs)/(home)/internet-radio-stations",
                    )
                  }
                >
                  <Badge className="rounded-full bg-primary-500 px-4 py-1 mr-2">
                    <BadgeText className="normal-case text-md text-white">
                      {t("app.home.tabs.internetRadioStations")}
                    </BadgeText>
                  </Badge>
                </FadeOutScaleDown>
              )}
              {!features.audiobooks ? null : showAudiobooksSplit ? (
                <Badge className="p-0 bg-transparent">
                  <FadeOutScaleDown
                    onPress={() =>
                      router.navigate("/(app)/(tabs)/(home)/audiobooks")
                    }
                  >
                    <Badge className="rounded-full rounded-r-none bg-emerald-500 px-4 py-1 pr-4">
                      <BadgeText className="normal-case text-md text-white">
                        {t("app.home.tabs.audiobooks")}
                      </BadgeText>
                    </Badge>
                  </FadeOutScaleDown>
                  <FadeOutScaleDown
                    onPress={() =>
                      router.navigate(
                        "/(app)/(tabs)/(home)/audiobooks/favorites",
                      )
                    }
                  >
                    <Badge
                      className={`rounded-full rounded-l-none ${active === "audiobookFavorites" ? "bg-emerald-600" : "bg-primary-500"} text-primary-800 px-4 py-1 mr-2`}
                    >
                      <BadgeText className="normal-case text-md text-white">
                        {t("app.home.tabs.audiobookFavorites")}
                      </BadgeText>
                    </Badge>
                  </FadeOutScaleDown>
                </Badge>
              ) : (
                <FadeOutScaleDown
                  testID="home-audiobooks-tab"
                  onPress={() =>
                    router.navigate("/(app)/(tabs)/(home)/audiobooks")
                  }
                >
                  <Badge className="rounded-full bg-primary-500 px-4 py-1 mr-2">
                    <BadgeText className="normal-case text-md text-white">
                      {t("app.home.tabs.audiobooks")}
                    </BadgeText>
                  </Badge>
                </FadeOutScaleDown>
              )}
            </HStack>
          </ScrollView>
          <LinearGradient
            colors={[fadeTint, fadeTintTransparent]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              width: 16,
            }}
          />
          <LinearGradient
            colors={[fadeTintTransparent, fadeTint]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            pointerEvents="none"
            style={{
              position: "absolute",
              right: 0,
              top: 0,
              bottom: 0,
              width: 24,
            }}
          />
        </HStack>
      )}
    </HStack>
  );
}
