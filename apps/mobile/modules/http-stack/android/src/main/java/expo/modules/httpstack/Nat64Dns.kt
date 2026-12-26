package expo.modules.httpstack

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.util.Log
import java.net.InetAddress
import java.util.concurrent.TimeUnit
import okhttp3.Dns

/** The system resolver, with the addresses [Nat64] recovers put first. */
internal object Nat64Dns : Dns {
  private val VERDICT_NANOS = TimeUnit.MINUTES.toNanos(5)
  private val FAILED_VERDICT_NANOS = TimeUnit.SECONDS.toNanos(5)

  @Volatile private var state = Nat64State(emptyList())

  /**
   * Follows every internet network rather than the active one: with a VPN up the
   * active network is the VPN, and NAT64 belongs to the mobile network under it.
   */
  fun init(context: Context) {
    // The builder's defaults already leave out VPNs and restricted (IMS) networks.
    val request = NetworkRequest.Builder()
      .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
      .build()
    try {
      context.getSystemService(ConnectivityManager::class.java)
        .registerNetworkCallback(request, LinkWatcher())
    } catch (e: RuntimeException) {
      Log.w(HttpStack.TAG, "can't follow networks; only 64:ff9b::/96 is recognized", e)
    }
  }

  override fun lookup(hostname: String): List<InetAddress> =
    Nat64.restorePrivate(hostname, Dns.SYSTEM.lookup(hostname), state)

  /**
   * Whether [host] needs [lookup] to connect reliably. Cronet resolves names
   * itself, so such a host stays on OkHttp. Asked on every network: a phone on a
   * hotspot can have IPv4 and still get synthesized addresses from its DNS.
   * About one extra lookup per host every few minutes, only with HTTP/3 on.
   */
  fun mustResolve(host: String): Boolean {
    val current = state
    val now = System.nanoTime()
    val previous = current.verdicts[host]
    if (previous != null && now - previous.expiresAt < 0) return previous.restored
    val system = runCatching { Dns.SYSTEM.lookup(host) }.getOrNull()
    val restored =
      system != null && Nat64.restorePrivate(host, system, current) !== system
    val ttl = if (system == null) FAILED_VERDICT_NANOS else VERDICT_NANOS
    current.verdicts[host] = Nat64State.Verdict(restored, System.nanoTime() + ttl)
    if (restored != (previous?.restored ?: false)) HttpStack.notifyChanged()
    return restored
  }

  /** The last [mustResolve] answer for [host] on these networks, without a lookup. */
  fun isKeptOffCronet(host: String): Boolean =
    state.verdicts[host.lowercase()]?.restored == true

  private class LinkWatcher : ConnectivityManager.NetworkCallback() {
    private val links = HashMap<Network, Nat64Link>()

    override fun onLinkPropertiesChanged(network: Network, properties: LinkProperties) {
      val prefix = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        properties.nat64Prefix?.let { Nat64Prefix(it.rawAddress) }
      } else {
        null
      }
      // Leaves out the IPv4 Android fakes on IPv6-only networks (464XLAT), which
      // sits on a stacked link.
      links[network] = Nat64Link(properties.linkAddresses.map { it.address }, prefix)
      state = Nat64State(links.values)
    }

    override fun onLost(network: Network) {
      if (links.remove(network) != null) state = Nat64State(links.values)
    }
  }
}
