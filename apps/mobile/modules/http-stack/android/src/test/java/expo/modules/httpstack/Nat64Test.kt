package expo.modules.httpstack

import java.net.InetAddress
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

class Nat64Test {
  private val host = "music.example.com"

  private fun ips(vararg literals: String) = literals.map { InetAddress.getByName(it) }

  private fun link(vararg addresses: String, prefix: String? = null) =
    Nat64Link(ips(*addresses), prefix?.let { Nat64Prefix(InetAddress.getByName(it).address) })

  private val dualStack = link("192.0.2.7", "2001:db8:9::7", "fe80::1")
  private val ipv6Only = link("2001:db8:9::7", "fe80::1")

  private fun restore(addresses: List<InetAddress>, vararg links: Nat64Link = arrayOf(dualStack)) =
    Nat64.restorePrivate(host, addresses, Nat64State(links.toList()))

  private fun assertUntouched(
    addresses: List<InetAddress>,
    vararg links: Nat64Link = arrayOf(dualStack),
  ) = assertSame(addresses, restore(addresses, *links))

  @Test
  fun `puts the tailnet address before the synthesized one`() {
    assertEquals(
      ips("100.64.0.1", "64:ff9b::6440:1"),
      restore(ips("64:ff9b::6440:1", "100.64.0.1")),
    )
  }

  @Test
  fun `recovers the address when only the synthesized one came back`() {
    val restored = restore(ips("64:ff9b::6440:1"))
    assertEquals(ips("100.64.0.1", "64:ff9b::6440:1"), restored)
    assertEquals(host, restored.first().hostName)
  }

  @Test
  fun `covers home network ranges and the edges of each`() {
    for (v4 in listOf(
      "10.0.0.1", "172.16.0.1", "172.31.255.254", "192.168.1.10", "100.64.0.0", "100.127.255.255",
    )) {
      val synthesized = InetAddress.getByAddress(
        InetAddress.getByName("64:ff9b::").address.copyOf(12) + InetAddress.getByName(v4).address,
      )
      assertEquals(v4, ips(v4) + synthesized, restore(listOf(synthesized)))
    }
    for (v4 in listOf(
      "100.63.255.255", "100.128.0.0", "172.15.0.1", "172.32.0.1", "192.169.0.1", "93.184.216.34",
    )) {
      val synthesized = InetAddress.getByAddress(
        InetAddress.getByName("64:ff9b::").address.copyOf(12) + InetAddress.getByName(v4).address,
      )
      assertUntouched(listOf(synthesized) + ips(v4))
    }
  }

  @Test
  fun `uses the carrier's own prefix, also under another network`() {
    val carrier = link("2001:db8:9::7", prefix = "2607:7700:0:1::")
    assertEquals(
      ips("100.64.0.1", "2607:7700:0:1::6440:1"),
      restore(ips("2607:7700:0:1::6440:1"), dualStack, carrier),
    )
    assertUntouched(ips("2607:7700:0:2::6440:1"), carrier)
  }

  @Test
  fun `leaves real AAAA records alone`() {
    assertUntouched(ips("fd7a:115c:a1e0::272b:5a27", "100.64.0.1"))
    assertUntouched(ips("2001:db8::1", "192.168.1.10"))
    assertUntouched(ips("100.64.0.1"))
    assertUntouched(emptyList())
  }

  @Test
  fun `only guesses from matching bytes on an IPv6-only network with no prefix`() {
    val numberedAlike = ips("2001:db8::c0a8:10a", "192.168.1.10")
    assertUntouched(numberedAlike)
    assertUntouched(numberedAlike, link("2001:db8:9::7", prefix = "2607:7700:0:1::"))
    assertUntouched(numberedAlike, link("fe80::1"))
    assertEquals(ips("192.168.1.10", "2001:db8::c0a8:10a"), restore(numberedAlike, ipv6Only))
    // A Tailscale 4via6 address embeds the IPv4 on purpose.
    assertUntouched(ips("fd7a:115c:a1e0:b1a:0:7:a01:110", "10.1.1.16"), ipv6Only)
    assertUntouched(ips("2001:db8::5db8:d822", "93.184.216.34"), ipv6Only)
  }
}
