package expo.modules.audiowaveform

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class AudioWaveformModule : Module() {
  // `AsyncFunction` runs on a dispatcher shared by every Expo module in the app,
  // so a multi-second decode there would stall unrelated native calls (the
  // library indexer's metadata reads, for one). Own the thread instead — which
  // also serializes decodes, keeping a single decoder instance alive at a time.
  private val executor = Executors.newSingleThreadExecutor { r ->
    Thread(r, "wavio-waveform").apply { isDaemon = true }
  }
  private val cancelFlags = ConcurrentHashMap<String, AtomicBoolean>()

  override fun definition() = ModuleDefinition {
    Name("AudioWaveform")

    AsyncFunction("extractPeaks") { uri: String, buckets: Int, maxDurationMs: Long, requestId: String, promise: Promise ->
      val cancelled = AtomicBoolean(false)
      cancelFlags[requestId] = cancelled
      executor.execute {
        try {
          val result =
            PeakExtractor.extract(appContext.reactContext, uri, buckets, maxDurationMs, cancelled)
          promise.resolve(
            mapOf(
              "peaks" to result.peaks.toList(),
              "durationMs" to result.durationMs,
            ),
          )
        } catch (e: CodecFailure) {
          promise.reject(e)
        } catch (e: Exception) {
          promise.reject(WaveformDecodeException("${e.javaClass.simpleName}: ${e.message}"))
        } finally {
          cancelFlags.remove(requestId, cancelled)
        }
      }
    }

    Function("cancelExtraction") { requestId: String ->
      val cancelled = cancelFlags[requestId] ?: return@Function
      cancelled.set(true)
    }

    OnDestroy {
      executor.shutdownNow()
    }
  }
}
