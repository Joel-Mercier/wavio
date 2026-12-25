import Check from "lucide-react-native/icons/check";
import ExclamationMark from "lucide-react-native/icons/exclamation-mark";
import {
  Children,
  type ComponentProps,
  isValidElement,
  type ReactNode,
  use,
  useEffect,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  SlideInUp,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind, withUniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { cn } from "@/utils/tailwind";
import { type ToastTiming, useToast } from "./store";
import { ToastList, ToastTimingContext } from "./ToastList";

const StyledAnimatedView = withUniwind(Animated.View);

const SCREEN_MARGIN = 14;
const MAX_WIDTH = 448;
const ICON_SIZE = 18;
const LINE_HEIGHT = 22;

type ToastTone = "success" | "error" | "info";

const TONES: Record<ToastTone, { card: string; progress: string }> = {
  success: { card: "bg-emerald-800", progress: "bg-emerald-500" },
  error: { card: "bg-red-800", progress: "bg-red-400" },
  info: { card: "bg-blue-800", progress: "bg-blue-400" },
};

function ToastProvider({ children }: { children?: ReactNode }) {
  return (
    <>
      {children}
      <ToastList />
    </>
  );
}

function ToneIcon({ tone, color }: { tone: ToastTone; color: string }) {
  const Icon = tone === "success" ? Check : ExclamationMark;
  return (
    <View
      className={cn(
        "h-9 w-9 items-center justify-center rounded-full bg-white/15",
        tone === "info" && "rotate-180",
      )}
    >
      <Icon size={ICON_SIZE} color={color} strokeWidth={2.5} />
    </View>
  );
}

function ToastProgress({
  duration,
  expiresAt,
  className,
}: ToastTiming & { className: string }) {
  const reducedMotion = useReducedMotion();
  const remaining = useSharedValue(1);

  useEffect(() => {
    if (reducedMotion) return;
    const remainingMs = Math.max(0, expiresAt - Date.now());
    remaining.value = Math.min(1, remainingMs / duration);
    remaining.value = withTiming(0, {
      duration: remainingMs,
      easing: Easing.linear,
    });
    return () => cancelAnimation(remaining);
  }, [duration, expiresAt, reducedMotion, remaining]);

  const style = useAnimatedStyle(() => ({
    transform: [{ scaleX: remaining.value }],
  }));

  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      className="h-[3px] bg-black/25"
    >
      <StyledAnimatedView
        className={cn("h-full w-full", className)}
        style={[{ transformOrigin: "left" }, style]}
      />
    </View>
  );
}

interface ToastButton {
  label: string;
  icon?: typeof Check;
  onPress: () => void;
  testID?: string;
}

interface ToastProps {
  action: ToastTone;
  button?: ToastButton;
  children: ReactNode;
}

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return `${node}`;
  if (Array.isArray(node)) return node.map(textOf).join("");
  return isValidElement<{ children?: ReactNode }>(node)
    ? textOf(node.props.children)
    : "";
}

function Toast({ action, button, children }: ToastProps) {
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const timing = use(ToastTimingContext);
  const insets = useSafeAreaInsets();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [textHeight, setTextHeight] = useState(0);

  const width = Math.min(
    windowWidth - insets.left - insets.right - SCREEN_MARGIN * 2,
    MAX_WIDTH,
  );
  const announcement = Children.toArray(children)
    .map(textOf)
    .filter(Boolean)
    .join(". ");

  // Live regions don't announce a view that has just been mounted.
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(announcement);
  }, [announcement]);

  const maxCenteredLines = button ? 2 : 3;
  const isTall = textHeight > (maxCenteredLines * LINE_HEIGHT + 4) * fontScale;
  const tone = TONES[action];
  const ButtonIcon = button?.icon;

  return (
    <StyledAnimatedView
      entering={SlideInUp}
      className={cn("my-1 overflow-hidden rounded-lg", tone.card)}
      style={{ width, boxShadow: "0 8px 24px rgba(0, 0, 0, 0.5)" }}
    >
      <View
        className={cn(
          "flex-row gap-3.5 p-4",
          isTall ? "items-start" : "items-center",
        )}
      >
        <ToneIcon tone={action} color={white} />
        <View
          className="flex-1 gap-0.5"
          onLayout={(event) => setTextHeight(event.nativeEvent.layout.height)}
        >
          {children}
        </View>
      </View>
      {timing && <ToastProgress {...timing} className={tone.progress} />}
      {button && (
        <View className="bg-black/20">
          <FadeOutScaleDown
            testID={button.testID}
            onPress={button.onPress}
            className="min-h-[44px] flex-row items-center justify-center gap-2 px-4"
          >
            <Text className="text-base font-bold text-white">
              {button.label}
            </Text>
            {ButtonIcon && <ButtonIcon size={16} color={white} />}
          </FadeOutScaleDown>
        </View>
      )}
    </StyledAnimatedView>
  );
}

type ToastTextProps = Omit<ComponentProps<typeof Text>, "className">;

function ToastTitle(props: ToastTextProps) {
  return (
    <Text
      {...props}
      role="alert"
      className="text-lg leading-snug font-bold text-white"
    />
  );
}

function ToastDescription(props: ToastTextProps) {
  return (
    <Text
      {...props}
      className="text-base leading-snug font-normal text-white/90"
    />
  );
}

export { Toast, ToastDescription, ToastProvider, ToastTitle, useToast };
