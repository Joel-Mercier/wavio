package expo.modules.httpstack

import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap

/**
 * A NAT64 prefix (RFC 6052): the IPv6 range a network maps IPv4 addresses into.
 * Always a /96, the only length Android supports.
 */
internal class Nat64Prefix(address: ByteArray) {
  private val bytes = address.copyOf(LENGTH)

  /** The IPv4 address [address] stands for, or null when it isn't in this prefix. */
  fun embeddedIn(address: ByteArray): ByteArray? =
    if (address.copyOf(LENGTH) contentEquals bytes) address.copyOfRange(LENGTH, 16) else null

  companion object {
    private const val LENGTH = 12

    /** 64:ff9b::/96, reserved for this use. */
    val WELL_KNOWN = Nat64Prefix(
      ByteArray(16).also { it[1] = 0x64; it[2] = 0xff.toByte(); it[3] = 0x9b.toByte() },
    )
  }
}

/** What one connected network says about its NAT64. */
internal class Nat64Link(addresses: List<InetAddress>, val prefix: Nat64Prefix?) {
  /** IPv6-only with no prefix reported: discovery is still running, or Android is older than 11. */
  val undiscovered = prefix == null &&
    addresses.none { it is Inet4Address } &&
    addresses.any { it is Inet6Address && !it.isLinkLocalAddress }
}

/** The NAT64 state of all connected networks, replaced whole when one changes. */
internal class Nat64State(links: Collection<Nat64Link>) {
  val prefixes = links.mapNotNull { it.prefix } + Nat64Prefix.WELL_KNOWN
  val undiscovered = links.any { it.undiscovered }

  class Verdict(val restored: Boolean, val expiresAt: Long)

  /** Held here so that a network change drops them, including one being written. */
  val verdicts = ConcurrentHashMap<String, Verdict>()
}

/**
 * On IPv6-only networks the carrier's DNS64 invents an AAAA for a name that only
 * has an A record. When that A is private (a Tailscale address, a home LAN behind
 * a VPN), the invented address is outside the VPN's routes: traffic goes to the
 * carrier's NAT64 gateway and is lost. OkHttp 4 tries addresses one at a time, so
 * it hangs there and never reaches the A record (issue #344,
 * tailscale/tailscale#8543).
 */
internal object Nat64 {
  /**
   * [addresses] with the private IPv4s hidden in synthesized entries first. The
   * synthesized ones stay as a second choice, for a phone with no IPv4 route.
   * Returns [addresses] itself when nothing is synthesized.
   *
   * On an [Nat64State.undiscovered] network, an AAAA ending in the same bytes as a
   * private A counts as synthesized too. Never guess that elsewhere: a real AAAA
   * can be numbered after the A record, and away from home only it connects.
   */
  fun restorePrivate(
    host: String,
    addresses: List<InetAddress>,
    state: Nat64State,
  ): List<InetAddress> {
    val privateV4 = addresses.filter(::isPrivateV4)
    val restored = addresses.filterIsInstance<Inet6Address>().mapNotNull { v6 ->
      val bytes = v6.address
      state.prefixes.firstNotNullOfOrNull { it.embeddedIn(bytes) }
        // The host name stays attached: Conscrypt reads SNI from it.
        ?.let { InetAddress.getByAddress(host, it) }
        ?.takeIf(::isPrivateV4)
        ?: privateV4.takeIf { state.undiscovered && isGlobalUnicast(bytes) }
          ?.firstOrNull { it.address contentEquals bytes.copyOfRange(12, 16) }
    }
    if (restored.isEmpty()) return addresses
    return (restored + addresses).distinct()
  }

  /** RFC 1918 plus 100.64.0.0/10, the shared range Tailscale assigns from. */
  private fun isPrivateV4(address: InetAddress): Boolean {
    if (address !is Inet4Address) return false
    val bytes = address.address
    return address.isSiteLocalAddress ||
      (bytes[0].toInt() == 100 && (bytes[1].toInt() and 0xc0) == 0x40)
  }

  private fun isGlobalUnicast(bytes: ByteArray): Boolean = (bytes[0].toInt() and 0xe0) == 0x20
}
