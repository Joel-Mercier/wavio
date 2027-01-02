package expo.modules.wearbridge

import com.google.android.gms.wearable.CapabilityInfo
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService

/**
 * Receives watch → phone traffic and hands it to JS, which [WearCommands] starts
 * first when a tap finds the app closed.
 */
class WavioWearListenerService : WearableListenerService() {
  override fun onMessageReceived(event: MessageEvent) {
    if (event.path != WearPaths.COMMAND) return
    val json = runCatching { String(event.data, Charsets.UTF_8) }.getOrNull() ?: return
    WearCommands.deliver(this, json)
  }

  override fun onCapabilityChanged(info: CapabilityInfo) {
    if (info.name != WearPaths.CAPABILITY_WATCH) return
    val ids = info.nodes.map { it.id }
    WearLog.d("watch nodes changed: $ids")
    WearBridgeModule.instance?.onWatchNodesChanged(ids)
  }
}
