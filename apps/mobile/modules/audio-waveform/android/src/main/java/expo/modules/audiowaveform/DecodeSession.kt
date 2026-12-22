package expo.modules.audiowaveform

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.os.Build
import android.os.SystemClock
import androidx.annotation.RequiresApi
import java.util.ArrayDeque
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

const val MAX_FRAMES_PER_INPUT = 64
const val BATCH_INPUT_BYTES = 64 * 1024
const val BATCH_OUTPUT_BYTES = 1024 * 1024

private const val CANCEL_POLL_MS = 100L

/** When a decode has to stop: past its wall-clock deadline, or abandoned by JS. */
internal class Limit(private val budgetMs: Long, private val cancelled: AtomicBoolean) {
  private val deadline = SystemClock.elapsedRealtime() + budgetMs
  val remainingMs: Long get() = deadline - SystemClock.elapsedRealtime()

  fun check() {
    if (cancelled.get()) throw WaveformCancelledException("cancelled")
    if (remainingMs <= 0) throw WaveformTimeoutException("decode exceeded ${budgetMs}ms")
  }
}

/**
 * One async decode, run on the codec's callback thread. The caller must not touch
 * the extractor or accumulator until [await] returns.
 */
internal class DecodeSession(
  private val extractor: MediaExtractor,
  private val accumulator: FoldingAccumulator,
  private val maxFramesPerInput: Int,
  declaredRate: Int,
) : MediaCodec.Callback() {
  private val done = CountDownLatch(1)

  // Held for the whole body of every callback. The buffers a callback reads are
  // views of codec-owned memory, so [stopAndRelease] takes it before stop/release
  // to wait for a callback that is mid-read: otherwise a cancel or deadline that
  // lands during a drain frees the memory under it and the process dies with
  // SIGSEGV in ByteBuffer.get.
  private val lock = Any()
  private var closed = false

  @Volatile
  private var failure: Exception? = null

  @Volatile
  var outputRate = declaredRate
    private set

  private var sawInputEOS = false

  /** Rethrows a failure raised on the callback thread. */
  fun await(limit: Limit) {
    while (!done.await(minOf(CANCEL_POLL_MS, maxOf(limit.remainingMs, 0L)), TimeUnit.MILLISECONDS)) {
      limit.check()
    }
    failure?.let { throw it }
  }

  /**
   * The only way to tear the codec down. Waits for a callback that is mid-read, makes later ones
   * do nothing, and only then stops and releases the codec, so its buffers are never freed under a read.
   */
  fun stopAndRelease(codec: MediaCodec) {
    synchronized(lock) { closed = true }
    runCatching { codec.stop() }
    runCatching { codec.release() }
  }

  private fun fail(e: Exception) {
    if (done.count == 0L) return
    failure = e
    done.countDown()
  }

  override fun onInputBufferAvailable(codec: MediaCodec, index: Int) {
    synchronized(lock) { queueInput(codec, index) }
  }

  private fun queueInput(codec: MediaCodec, index: Int) {
    if (closed || sawInputEOS || done.count == 0L) return
    try {
      val buffer = codec.getInputBuffer(index)
        ?: throw WaveformDecodeException("codec returned no input buffer")
      if (maxFramesPerInput > 1 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
        queueBatch(codec, index, buffer)
      } else {
        queueOne(codec, index, buffer)
      }
    } catch (e: Exception) {
      fail(e)
    }
  }

  private fun queueOne(codec: MediaCodec, index: Int, buffer: java.nio.ByteBuffer) {
    val size = extractor.readSampleData(buffer, 0)
    if (size < 0) {
      codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
      sawInputEOS = true
    } else {
      codec.queueInputBuffer(index, 0, size, extractor.sampleTime, 0)
      extractor.advance()
    }
  }

  @RequiresApi(Build.VERSION_CODES.VANILLA_ICE_CREAM)
  private fun queueBatch(codec: MediaCodec, index: Int, buffer: java.nio.ByteBuffer) {
    val frames = ArrayDeque<MediaCodec.BufferInfo>()
    var offset = 0
    while (frames.size < maxFramesPerInput) {
      val size = extractor.sampleSize
      if (size < 0) {
        sawInputEOS = true
        break
      }
      if (offset + size > buffer.capacity()) break
      val read = extractor.readSampleData(buffer, offset)
      if (read < 0) {
        sawInputEOS = true
        break
      }
      frames.add(MediaCodec.BufferInfo().apply { set(offset, read, extractor.sampleTime, 0) })
      offset += read
      extractor.advance()
    }
    if (frames.isEmpty()) {
      if (!sawInputEOS) throw WaveformDecodeException("frame larger than the codec's input buffer")
      codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
      return
    }
    if (sawInputEOS) {
      val last = frames.last
      last.set(last.offset, last.size, last.presentationTimeUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
    }
    codec.queueInputBuffers(index, frames)
  }

  override fun onOutputBufferAvailable(codec: MediaCodec, index: Int, info: MediaCodec.BufferInfo) {
    drain(codec, index, listOf(info))
  }

  override fun onOutputBuffersAvailable(
    codec: MediaCodec,
    index: Int,
    infos: ArrayDeque<MediaCodec.BufferInfo>,
  ) {
    drain(codec, index, infos)
  }

  private fun drain(codec: MediaCodec, index: Int, infos: Collection<MediaCodec.BufferInfo>) {
    synchronized(lock) { drainLocked(codec, index, infos) }
  }

  private fun drainLocked(codec: MediaCodec, index: Int, infos: Collection<MediaCodec.BufferInfo>) {
    if (closed || done.count == 0L) return
    try {
      var eos = false
      val buffer = codec.getOutputBuffer(index)
      val format = codec.getOutputFormat(index)
      if (format.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
        outputRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
      }
      val channels =
        if (format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        else 1
      val encoding =
        if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) format.getInteger(MediaFormat.KEY_PCM_ENCODING)
        else AudioFormat.ENCODING_PCM_16BIT
      for (info in infos) {
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) eos = true
        // Codec-config buffers carry decoder setup bytes, not audio; feeding
        // them to the accumulator puts a fake spike at bucket 0.
        if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0 || info.size <= 0) continue
        if (buffer != null) {
          PeakExtractor.accumulate(buffer, info.offset, info.size, channels, encoding, accumulator)
        }
      }
      codec.releaseOutputBuffer(index, false)
      if (eos) done.countDown()
    } catch (e: Exception) {
      fail(e)
    }
  }

  override fun onError(codec: MediaCodec, e: MediaCodec.CodecException) {
    fail(WaveformDecodeException("codec error: ${e.diagnosticInfo}"))
  }

  override fun onOutputFormatChanged(codec: MediaCodec, format: MediaFormat) = Unit
}
