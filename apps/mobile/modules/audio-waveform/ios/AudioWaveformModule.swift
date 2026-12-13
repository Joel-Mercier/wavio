import ExpoModulesCore

public class AudioWaveformModule: Module {
  // `AsyncFunction` otherwise runs on a queue shared by every Expo module, so a
  // multi-second decode there would stall unrelated native calls. Owning the
  // queue also serializes decodes, keeping one reader alive at a time.
  private let queue = DispatchQueue(label: "app.wavio.waveform", qos: .utility)
  private let cancelFlags = CancelFlags()

  public func definition() -> ModuleDefinition {
    Name("AudioWaveform")

    AsyncFunction("extractPeaks") {
      (uri: String, buckets: Int, maxDurationMs: Int64, requestId: String) -> [String: Any] in
      let cancelled = self.cancelFlags.register(requestId)
      defer { self.cancelFlags.remove(requestId, cancelled) }
      let result = try PeakExtractor.extract(
        uri: uri, buckets: buckets, maxDurationMs: maxDurationMs, cancelled: cancelled)
      return ["peaks": result.peaks, "durationMs": result.durationMs]
    }
    .runOnQueue(queue)

    Function("cancelExtraction") { (requestId: String) in
      self.cancelFlags.cancel(requestId)
    }
  }
}

final class CancelFlag {
  private let lock = NSLock()
  private var value = false

  var isCancelled: Bool {
    lock.lock()
    defer { lock.unlock() }
    return value
  }

  func cancel() {
    lock.lock()
    value = true
    lock.unlock()
  }
}

private final class CancelFlags {
  private let lock = NSLock()
  private var flags: [String: CancelFlag] = [:]

  func register(_ requestId: String) -> CancelFlag {
    let flag = CancelFlag()
    lock.lock()
    flags[requestId] = flag
    lock.unlock()
    return flag
  }

  func remove(_ requestId: String, _ flag: CancelFlag) {
    lock.lock()
    if flags[requestId] === flag { flags[requestId] = nil }
    lock.unlock()
  }

  func cancel(_ requestId: String) {
    lock.lock()
    let flag = flags[requestId]
    lock.unlock()
    flag?.cancel()
  }
}
