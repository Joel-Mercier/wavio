import {
  getConnectionType,
  getIsOnline,
  subscribeConnectionType,
} from "@/services/network";
import { isUnmeteredConnection } from "@/utils/connectionType";

// Keyed off *device* connectivity, not getIsEffectivelyOnline(): that also
// requires the user's music server to answer, and a scrobbling service has
// nothing to do with it. A local library has no server at all, and a Navidrome
// that is down must not hold plays hostage.
export const canSubmitScrobbles = (wifiOnly: boolean): boolean =>
  getIsOnline() && (!wifiOnly || isUnmeteredConnection(getConnectionType()));

export const isHeldForWifi = (wifiOnly: boolean): boolean =>
  wifiOnly && getIsOnline() && !isUnmeteredConnection(getConnectionType());

export const subscribeUnmeteredArrival = (cb: () => void): (() => void) =>
  subscribeConnectionType((type) => {
    if (isUnmeteredConnection(type)) cb();
  });
