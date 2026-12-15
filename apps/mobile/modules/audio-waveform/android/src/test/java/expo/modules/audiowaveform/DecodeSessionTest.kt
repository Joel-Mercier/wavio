package expo.modules.audiowaveform

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.nio.ByteBuffer
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.Timeout
import org.mockito.ArgumentMatchers.anyInt
import org.mockito.Mockito.inOrder
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`

/**
 * Regression tests for the crash where a cancel or deadline stopped and released the codec while its
 * callback thread was still reading an output buffer (SIGSEGV in ByteBuffer.get on the
 * `wavio-waveform-codec` thread).
 */
class DecodeSessionTest {
  // SystemClock is stubbed to 0 here, so Limit never expires: a regression that stops the
  // decode from completing would hang rather than fail without this.
  @get:Rule val timeout: Timeout = Timeout.seconds(10)

  private val accumulator = FoldingAccumulator(0L)
  private val session = DecodeSession(mock(MediaExtractor::class.java), accumulator, 1, 44_100)

  private fun info(flags: Int = 0) = MediaCodec.BufferInfo().apply {
    offset = 0
    size = 2_048
    this.flags = flags
  }

  private fun codecReturningBuffer(onGetOutputBuffer: () -> Unit = {}): MediaCodec {
    val codec = mock(MediaCodec::class.java)
    `when`(codec.getOutputFormat(anyInt())).thenReturn(mock(MediaFormat::class.java))
    `when`(codec.getOutputBuffer(anyInt())).thenAnswer {
      onGetOutputBuffer()
      ByteBuffer.allocateDirect(2_048)
    }
    return codec
  }

  /** Waits until [thread] is parked on the session lock (or has finished), without a fixed sleep. */
  private fun awaitBlockedOrDone(thread: Thread): Thread.State {
    val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
    while (System.nanoTime() < end) {
      val state = thread.state
      if (state == Thread.State.BLOCKED || state == Thread.State.TERMINATED) return state
      Thread.sleep(5)
    }
    return thread.state
  }

  @Test
  fun teardownWaitsForACallbackThatIsMidRead() {
    val inDrain = CountDownLatch(1)
    val finishDrain = CountDownLatch(1)
    val codec = codecReturningBuffer {
      inDrain.countDown()
      finishDrain.await(10, TimeUnit.SECONDS)
    }

    val callback = Thread { session.onOutputBufferAvailable(codec, 0, info()) }.apply { start() }
    assertTrue(inDrain.await(5, TimeUnit.SECONDS))

    val tornDown = AtomicBoolean(false)
    val teardown = Thread {
      session.stopAndRelease(codec)
      tornDown.set(true)
    }.apply { start() }

    // Before the fix, stop() ran right here, under the reading callback.
    assertEquals(Thread.State.BLOCKED, awaitBlockedOrDone(teardown))
    assertFalse("codec was torn down while a callback was reading its buffer", tornDown.get())
    verify(codec, never()).stop()
    verify(codec, never()).release()

    finishDrain.countDown()
    callback.join(5_000)
    teardown.join(5_000)
    assertTrue(tornDown.get())
    val order = inOrder(codec)
    order.verify(codec).releaseOutputBuffer(0, false)
    order.verify(codec).stop()
    order.verify(codec).release()
  }

  @Test
  fun callbacksAfterTeardownDoNotTouchTheCodec() {
    val codec = codecReturningBuffer()
    session.stopAndRelease(codec)

    session.onOutputBufferAvailable(codec, 0, info())
    session.onInputBufferAvailable(codec, 0)

    verify(codec, never()).getOutputBuffer(anyInt())
    verify(codec, never()).getInputBuffer(anyInt())
  }

  @Test
  fun batchedOutputIsAlsoGuarded() {
    val inDrain = CountDownLatch(1)
    val finishDrain = CountDownLatch(1)
    val codec = codecReturningBuffer {
      inDrain.countDown()
      finishDrain.await(10, TimeUnit.SECONDS)
    }
    val infos = java.util.ArrayDeque<MediaCodec.BufferInfo>().apply { add(info()); add(info()) }

    val callback = Thread { session.onOutputBuffersAvailable(codec, 0, infos) }.apply { start() }
    assertTrue(inDrain.await(5, TimeUnit.SECONDS))
    val teardown = Thread { session.stopAndRelease(codec) }.apply { start() }

    assertEquals(Thread.State.BLOCKED, awaitBlockedOrDone(teardown))
    verify(codec, never()).stop()
    finishDrain.countDown()
    callback.join(5_000)
    teardown.join(5_000)
    verify(codec).stop()
  }

  @Test
  fun endOfStreamStillCompletesTheDecode() {
    val codec = codecReturningBuffer()
    session.onOutputBufferAvailable(codec, 0, info(MediaCodec.BUFFER_FLAG_END_OF_STREAM))

    session.await(Limit(5_000, AtomicBoolean(false)))

    assertEquals(1_024L, accumulator.frames())
    verify(codec).releaseOutputBuffer(0, false)
  }
}
