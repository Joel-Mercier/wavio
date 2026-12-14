package expo.modules.audiowaveform

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelFileDescriptor
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicBoolean

// Below Android 15 every compressed frame is a round trip to the codec process
// (~6-10x realtime on a budget phone), so the deadline has to scale with length.
private const val MIN_SPEEDUP = 4L
private const val MIN_DEADLINE_MS = 30_000L

private const val RAW_READ_BUFFER_BYTES = 256 * 1024

class PeakResult(val peaks: IntArray, val durationMs: Long)

object PeakExtractor {
  fun extract(
    context: Context?,
    uri: String,
    buckets: Int,
    maxDurationMs: Long,
    cancelled: AtomicBoolean,
  ): PeakResult {
    if (cancelled.get()) throw WaveformCancelledException("cancelled before it started")
    var pfd: ParcelFileDescriptor? = null
    val extractor = MediaExtractor()
    try {
      pfd = openDataSource(context, uri, extractor)
      val trackIndex = selectAudioTrack(extractor)
      val format = extractor.getTrackFormat(trackIndex)
      extractor.selectTrack(trackIndex)
      return decode(extractor, format, buckets, maxDurationMs, cancelled)
    } finally {
      // The extractor holds the fd, so it has to be released before the fd is
      // closed or reads can fail mid-teardown on some ROMs.
      runCatching { extractor.release() }
      runCatching { pfd?.close() }
    }
  }

  private fun openDataSource(
    context: Context?,
    uri: String,
    extractor: MediaExtractor,
  ): ParcelFileDescriptor? {
    val parsed = Uri.parse(uri)
    if (parsed.scheme == null || parsed.scheme == "file") {
      val path = parsed.path ?: uri
      // Otherwise setDataSource's IOException is reported as a permanent decode failure.
      if (!File(path).canRead()) throw WaveformSourceException("cannot read $uri")
      extractor.setDataSource(path)
      return null
    }
    // `content://` (the local library's SAF tree). Open the fd explicitly rather
    // than using the Context overload, which leaks it when track selection
    // throws on some OEM builds.
    val resolver = context?.contentResolver
      ?: throw WaveformSourceException("no React context available for $uri")
    val fd = try {
      resolver.openFileDescriptor(parsed, "r")
    } catch (e: Exception) {
      throw WaveformSourceException("cannot open $uri: ${e.message}")
    } ?: throw WaveformSourceException("cannot open $uri")
    try {
      extractor.setDataSource(fd.fileDescriptor)
    } catch (e: Exception) {
      runCatching { fd.close() }
      throw WaveformSourceException("cannot read $uri: ${e.message}")
    }
    return fd
  }

  private fun selectAudioTrack(extractor: MediaExtractor): Int {
    for (i in 0 until extractor.trackCount) {
      val mime = extractor.getTrackFormat(i).getString(MediaFormat.KEY_MIME)
      if (mime?.startsWith("audio/") == true) return i
    }
    throw WaveformUnsupportedException("no audio track")
  }

  /**
   * Prefer a software decoder. Hardware audio decoders are a limited per-device
   * pool and ExoPlayer already holds one for playback, so grabbing a second
   * throws on plenty of mid-range devices. Software audio decode still runs at
   * tens of times realtime, and its PCM output is predictable.
   */
  private fun createDecoder(mime: String): MediaCodec {
    val name = runCatching {
      MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.firstOrNull { info ->
        !info.isEncoder &&
          info.supportedTypes.any { it.equals(mime, ignoreCase = true) } &&
          (
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && info.isSoftwareOnly) ||
              info.name.startsWith("c2.android.") ||
              info.name.startsWith("OMX.google.")
            )
      }?.name
    }.getOrNull()
    return try {
      if (name != null) MediaCodec.createByCodecName(name)
      else MediaCodec.createDecoderByType(mime)
    } catch (e: Exception) {
      throw WaveformUnsupportedException("no decoder for $mime: ${e.message}")
    }
  }

  private fun decode(
    extractor: MediaExtractor,
    format: MediaFormat,
    buckets: Int,
    maxDurationMs: Long,
    cancelled: AtomicBoolean,
  ): PeakResult {
    val mime = format.getString(MediaFormat.KEY_MIME)
      ?: throw WaveformUnsupportedException("track has no mime type")
    val declaredRate =
      if (format.containsKey(MediaFormat.KEY_SAMPLE_RATE))
        format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
      else 44_100
    val declaredDurationUs =
      if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION)
      else 0L
    // Refuse before configuring a codec: a long file otherwise decodes until the
    // wall-clock deadline for a waveform that would be unreadable anyway. A
    // container with no duration falls through, which is what the deadline is
    // still there for.
    if (maxDurationMs > 0L && declaredDurationUs / 1_000L > maxDurationMs) {
      throw WaveformUnsupportedException(
        "track is ${declaredDurationUs / 1_000_000L}s, over the ${maxDurationMs / 1_000L}s analysis limit",
      )
    }
    // Only a seed for the accumulator's initial resolution — a wrong value costs
    // an extra fold, never correctness.
    val estimatedFrames = (declaredDurationUs / 1_000_000.0 * declaredRate).toLong()
    val limit = Limit(deadlineMs(declaredDurationUs, maxDurationMs), cancelled)

    val (accumulator, outputRate) = try {
      if (mime == MediaFormat.MIMETYPE_AUDIO_RAW) {
        readPcm(extractor, format, estimatedFrames, limit)
      } else {
        decodeCompressed(extractor, format, mime, estimatedFrames, limit)
      }
    } catch (e: CodecFailure) {
      throw e
    } catch (e: Exception) {
      throw WaveformDecodeException("${e.javaClass.simpleName}: ${e.message}")
    }

    // The decoder's own frame count is exact, unlike a VBR container's header.
    val durationMs =
      if (outputRate > 0) accumulator.frames() * 1000L / outputRate
      else declaredDurationUs / 1000L
    return PeakResult(accumulator.toPeaks(buckets), durationMs)
  }

  /** FLAC and WAV extractors already output PCM; the raw "decoder" only adds a round trip per buffer. */
  private fun readPcm(
    extractor: MediaExtractor,
    format: MediaFormat,
    estimatedFrames: Long,
    limit: Limit,
  ): Pair<FoldingAccumulator, Int> {
    val channels = format.intOr(MediaFormat.KEY_CHANNEL_COUNT, 1)
    val encoding = format.intOr(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
    val capacity = maxOf(format.intOr(MediaFormat.KEY_MAX_INPUT_SIZE, 0), RAW_READ_BUFFER_BYTES)
    val buffer = ByteBuffer.allocateDirect(capacity)
    val accumulator = FoldingAccumulator(estimatedFrames)
    while (true) {
      limit.check()
      buffer.clear()
      val size = extractor.readSampleData(buffer, 0)
      if (size < 0) break
      accumulate(buffer, 0, size, channels, encoding, accumulator)
      extractor.advance()
    }
    return accumulator to format.intOr(MediaFormat.KEY_SAMPLE_RATE, 44_100)
  }

  /**
   * The cost is the round trip to the codec process per input buffer, not the
   * decoding: ~8-10 s per minute of audio one frame at a time on a budget phone,
   * under 1 s with Android 15's multi-frame buffers. Those need async mode.
   */
  private fun decodeCompressed(
    extractor: MediaExtractor,
    format: MediaFormat,
    mime: String,
    estimatedFrames: Long,
    limit: Limit,
  ): Pair<FoldingAccumulator, Int> {
    // Most decoders honour this and it collapses the output branching; the
    // per-buffer read below still handles a decoder that ignores it.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      format.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
    }
    val declaredRate = format.intOr(MediaFormat.KEY_SAMPLE_RATE, 44_100)
    val (name, batching) = pickDecoder(mime)
    if (batching && Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
      try {
        val batched = MediaFormat(format).apply {
          setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, BATCH_INPUT_BYTES)
          setInteger(MediaFormat.KEY_BUFFER_BATCH_MAX_OUTPUT_SIZE, BATCH_OUTPUT_BYTES)
          setInteger(MediaFormat.KEY_BUFFER_BATCH_THRESHOLD_OUTPUT_SIZE, BATCH_OUTPUT_BYTES / 2)
        }
        return runDecoder(extractor, batched, mime, name, true, estimatedFrames, declaredRate, limit)
      } catch (e: WaveformTimeoutException) {
        throw e
      } catch (e: WaveformCancelledException) {
        throw e
      } catch (e: Exception) {
        // Never cache a batching-only failure as the track's verdict.
        extractor.seekTo(0L, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
      }
    }
    return runDecoder(extractor, format, mime, name, false, estimatedFrames, declaredRate, limit)
  }

  private fun runDecoder(
    extractor: MediaExtractor,
    format: MediaFormat,
    mime: String,
    name: String?,
    batching: Boolean,
    estimatedFrames: Long,
    declaredRate: Int,
    limit: Limit,
  ): Pair<FoldingAccumulator, Int> {
    val codec = createDecoder(mime, name)
    val accumulator = FoldingAccumulator(estimatedFrames)
    val session = DecodeSession(extractor, accumulator, if (batching) MAX_FRAMES_PER_INPUT else 1, declaredRate)
    val thread = HandlerThread("wavio-waveform-codec").apply { start() }
    try {
      codec.setCallback(session, Handler(thread.looper))
      codec.configure(format, null, null, 0)
      codec.start()
      session.await(limit)
      return accumulator to session.outputRate
    } finally {
      runCatching { codec.stop() }
      runCatching { codec.release() }
      // The caller releases the extractor next; no callback may still read it.
      thread.quitSafely()
      runCatching { thread.join() }
    }
  }

  /**
   * Prefer a software decoder. Hardware audio decoders are a limited per-device
   * pool and ExoPlayer already holds one for playback, so grabbing a second
   * throws on plenty of mid-range devices. Software audio decode still runs at
   * tens of times realtime, and its PCM output is predictable.
   */
  private fun pickDecoder(mime: String): Pair<String?, Boolean> {
    val info = runCatching {
      MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.firstOrNull { info ->
        !info.isEncoder &&
          info.supportedTypes.any { it.equals(mime, ignoreCase = true) } &&
          (
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && info.isSoftwareOnly) ||
              info.name.startsWith("c2.android.") ||
              info.name.startsWith("OMX.google.")
            )
      }
    }.getOrNull() ?: return null to false
    val batching = Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM &&
      runCatching {
        info.getCapabilitiesForType(mime)
          .isFeatureSupported(MediaCodecInfo.CodecCapabilities.FEATURE_MultipleFrames)
      }.getOrDefault(false)
    return info.name to batching
  }

  private fun createDecoder(mime: String, name: String?): MediaCodec =
    try {
      if (name != null) MediaCodec.createByCodecName(name)
      else MediaCodec.createDecoderByType(mime)
    } catch (e: Exception) {
      throw WaveformUnsupportedException("no decoder for $mime: ${e.message}")
    }

  private fun deadlineMs(declaredDurationUs: Long, maxDurationMs: Long): Long {
    val durationMs = if (declaredDurationUs > 0L) declaredDurationUs / 1_000L else maxDurationMs
    return maxOf(MIN_DEADLINE_MS, durationMs * 3 / (2 * MIN_SPEEDUP))
  }


  private fun MediaFormat.intOr(key: String, fallback: Int): Int =
    if (containsKey(key)) getInteger(key) else fallback

  internal fun accumulate(
    source: ByteBuffer,
    offset: Int,
    size: Int,
    channels: Int,
    encoding: Int,
    accumulator: FoldingAccumulator,
  ) {
    // ByteBuffer defaults to big-endian while PCM output is native-endian;
    // getting this wrong yields plausible-looking garbage rather than an error.
    val buffer = source.duplicate().order(ByteOrder.nativeOrder())
    buffer.clear()
    buffer.limit(offset + size)
    buffer.position(offset)

    val ch = if (channels > 0) channels else 1
    when (encoding) {
      AudioFormat.ENCODING_PCM_16BIT -> {
        val shorts = buffer.asShortBuffer()
        val frames = shorts.remaining() / ch
        for (f in 0 until frames) {
          var sum = 0.0
          for (c in 0 until ch) sum += shorts.get(f * ch + c) / 32768.0
          accumulator.push(sum / ch)
        }
      }
      AudioFormat.ENCODING_PCM_FLOAT -> {
        // Android's FLAC decoder emits float for sources deeper than 16-bit.
        val floats = buffer.asFloatBuffer()
        val frames = floats.remaining() / ch
        for (f in 0 until frames) {
          var sum = 0.0
          for (c in 0 until ch) sum += floats.get(f * ch + c).toDouble()
          accumulator.push(sum / ch)
        }
      }
      AudioFormat.ENCODING_PCM_8BIT -> {
        val frames = buffer.remaining() / ch
        for (f in 0 until frames) {
          var sum = 0.0
          for (c in 0 until ch) sum += (buffer.get().toInt() - 128) / 128.0
          accumulator.push(sum / ch)
        }
      }
      else -> throw WaveformUnsupportedException("unsupported PCM encoding $encoding")
    }
  }
}
