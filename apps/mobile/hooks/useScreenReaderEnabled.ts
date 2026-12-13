import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

let screenReaderEnabled = false;
const listeners = new Set<() => void>();
let subscribed = false;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!subscribed) {
    subscribed = true;
    const update = (enabled: boolean) => {
      if (enabled === screenReaderEnabled) return;
      screenReaderEnabled = enabled;
      for (const notify of listeners) notify();
    };
    AccessibilityInfo.isScreenReaderEnabled().then(update, () => {});
    AccessibilityInfo.addEventListener("screenReaderChanged", update);
  }
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => screenReaderEnabled;

// One app-wide AccessibilityInfo subscription however many components ask.
export function useScreenReaderEnabled(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
