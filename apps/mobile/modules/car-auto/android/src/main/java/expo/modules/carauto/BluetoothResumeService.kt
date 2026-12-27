package expo.modules.carauto

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Carries one Bluetooth auto-play from the connection broadcast to JS.
 *
 * On Android 12+ a foreground service can only be started from the background
 * inside the ~10 s window the Bluetooth broadcast grants, so this promotes
 * itself before any wait. It then boots JS (a connection usually arrives with
 * no runtime at all), waits out a call, waits for the device's media output,
 * applies the user's delay and volume, and hands the resume to JS, which
 * restores and starts playback. expo-audio's own service takes over the
 * notification once audio plays; this one stops as soon as JS reports back.
 *
 * Android 15 refuses audio focus to a service started from the background
 * unless the user started it (a notification tap, a widget, a headset button);
 * a Bluetooth connection doesn't count. When that refusal is coming, the user
 * gets a "tap to play" notification instead, and the tap restarts this service
 * with the standing the connection lacked.
 */
class BluetoothResumeService : Service() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  // Only touched on the main thread.
  private val jobs = HashMap<String, Job>()
  private lateinit var audioManager: AudioManager

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
    audioManager = getSystemService(AUDIO_SERVICE) as AudioManager
    createChannel()
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    scope.cancel()
    super.onDestroy()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val address = intent?.getStringExtra(EXTRA_ADDRESS)
    val test = intent?.getBooleanExtra(EXTRA_TEST, false) == true
    val tapped = intent?.getBooleanExtra(EXTRA_TAPPED, false) == true
    if (tapped && address != null) dismissPrompt(this, address)
    val device = address?.let {
      if (test) {
        BluetoothResumeConfig.anyDevice(this, it)
      } else {
        BluetoothResumeConfig.enabledDevice(this, it)
      }
    }
    // startForeground is owed for every startForegroundService, even one this
    // service is about to ignore, or Android kills the app.
    if (!promote(device?.name, waitingForCall = false)) {
      stopIfIdle()
      return START_NOT_STICKY
    }
    if (device == null) {
      stopIfIdle()
      return START_NOT_STICKY
    }
    jobs.remove(device.address)?.cancel()
    lateinit var job: Job
    job = scope.launch {
      try {
        resume(device, test, tapped)
      } finally {
        jobs.remove(device.address, job)
        stopIfIdle()
      }
    }
    jobs[device.address] = job
    return START_NOT_STICKY
  }

  private suspend fun resume(
    device: BluetoothResumeConfig.Device,
    test: Boolean,
    tapped: Boolean,
  ) {
    ReactHostBoot.ensureJsRuntime(this)
    if (!waitForCallToEnd(device)) {
      CarAutoLog.d("bluetooth: still in a call, giving up on ${device.name}")
      return
    }
    // A tap is the user asking for music now: the route, delay and volume were
    // all settled when the device connected.
    if (!tapped) {
      if (!test && !waitForMediaOutput(device.address)) {
        // Without a Bluetooth media route, playing now would come out of the
        // phone's speaker: a hands-free-only link, or audio the device refused.
        CarAutoLog.d("bluetooth: no media output for ${device.name}, not resuming")
        return
      }
      if (device.delaySec > 0) delay(device.delaySec * 1000L)
      device.volumePct?.let(::applyVolume)
      if (!test && !canTakeAudioFocus()) {
        CarAutoLog.d("bluetooth: audio focus refused for ${device.name}, asking for a tap")
        showPrompt(device)
        return
      }
    }
    val done = CompletableDeferred<Unit>()
    finishing[device.address] = done
    try {
      BluetoothResumeModule.deliverResume(device.address, device.name, test)
      if (withTimeoutOrNull(JS_TIMEOUT_MS) { done.await() } == null) {
        CarAutoLog.w("bluetooth: JS never finished the resume for ${device.name}")
      }
    } finally {
      finishing.remove(device.address, done)
    }
  }

  private fun inCall() = audioManager.mode != AudioManager.MODE_NORMAL

  // Asks for focus the way the player is about to, then hands it straight
  // back: transient and duckable, so whatever else is playing only dips.
  private fun canTakeAudioFocus(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return true
    val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
          .build(),
      )
      .build()
    val granted =
      audioManager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    audioManager.abandonAudioFocusRequest(request)
    return granted
  }

  private fun showPrompt(device: BluetoothResumeConfig.Device) {
    val manager = getSystemService(NotificationManager::class.java)
    if (!manager.areNotificationsEnabled()) {
      CarAutoLog.w("bluetooth: notifications are off, no tap-to-play prompt")
      return
    }
    val labels = BluetoothResumeConfig.labels(this)
    val start = startIntent(this, device.address, test = false, tapped = true)
    val tap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      PendingIntent.getForegroundService(
        this,
        device.address.hashCode(),
        start,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
    } else {
      PendingIntent.getService(
        this,
        device.address.hashCode(),
        start,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
    }
    val notification = NotificationCompat.Builder(this, PROMPT_CHANNEL_ID)
      .setSmallIcon(androidx.media3.session.R.drawable.media3_icon_circular_play)
      .setContentTitle(labels.promptTitle.replace("%s", device.name))
      .setContentText(labels.promptText)
      .setContentIntent(tap)
      .setAutoCancel(true)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setTimeoutAfter(PROMPT_TIMEOUT_MS)
      .setSilent(true)
      .build()
    manager.notify(device.address, PROMPT_NOTIFICATION_ID, notification)
  }

  // Starting music over a ringing phone or a call would be worse than not
  // starting at all. A car connecting mid-call gets its music once it ends.
  private suspend fun waitForCallToEnd(device: BluetoothResumeConfig.Device): Boolean {
    if (!inCall()) return true
    CarAutoLog.d("bluetooth: call in progress, waiting")
    promote(device.name, waitingForCall = true)
    val ended = withTimeoutOrNull(CALL_WAIT_MS) {
      while (inCall()) delay(CALL_POLL_MS)
      true
    } ?: false
    if (!ended) return false
    promote(device.name, waitingForCall = false)
    // The dialer gives up audio focus a beat after the mode flips back.
    delay(CALL_END_GRACE_MS)
    return true
  }

  private suspend fun waitForMediaOutput(address: String): Boolean =
    withTimeoutOrNull(OUTPUT_WAIT_MS) {
      while (!hasMediaOutput(address)) delay(OUTPUT_POLL_MS)
      true
    } ?: false

  // The output's address can be blank (masked, or a hearing aid), in which case
  // any Bluetooth media route counts.
  private fun hasMediaOutput(address: String): Boolean =
    audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { output ->
      val outputAddress =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) output.address else null
      output.type in MEDIA_OUTPUT_TYPES &&
        (outputAddress.isNullOrEmpty() || outputAddress.equals(address, ignoreCase = true))
    }

  // After the media route is up: Android restores each device's own volume as
  // it connects, which would overwrite a value set earlier.
  private fun applyVolume(percent: Int) {
    runCatching {
      val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
      audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(max * percent / 100f), 0)
    }.onFailure { CarAutoLog.w("bluetooth: could not set the volume", it) }
  }

  private fun promote(deviceName: String?, waitingForCall: Boolean): Boolean =
    runCatching {
      ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        buildNotification(deviceName, waitingForCall),
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        } else {
          0
        },
      )
      true
    }.getOrElse {
      CarAutoLog.w("bluetooth: could not enter the foreground", it)
      false
    }

  private fun stopIfIdle() {
    if (jobs.isNotEmpty()) return
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun createChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java)
    val labels = BluetoothResumeConfig.labels(this)
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL_ID, labels.channel, NotificationManager.IMPORTANCE_LOW),
    )
    // High so it shows as a banner on an unlocked phone; silent, since the
    // device that just connected is often in the user's ears.
    manager.createNotificationChannel(
      NotificationChannel(
        PROMPT_CHANNEL_ID,
        labels.promptChannel,
        NotificationManager.IMPORTANCE_HIGH,
      ).apply {
        setSound(null, null)
        enableVibration(false)
      },
    )
  }

  private fun buildNotification(deviceName: String?, waitingForCall: Boolean): Notification {
    val labels = BluetoothResumeConfig.labels(this)
    val text = when {
      waitingForCall -> labels.waitingForCall
      deviceName != null -> labels.connectedTo.replace("%s", deviceName)
      else -> null
    }
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
    }
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(androidx.media3.session.R.drawable.media3_icon_circular_play)
      .setContentTitle(labels.resumingTitle)
      .setContentText(text)
      .setContentIntent(launch)
      .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
      .setSilent(true)
      .setOngoing(true)
      .setShowWhen(false)
      .build()
  }

  companion object {
    private const val CHANNEL_ID = "wavio_bluetooth_resume"
    private const val NOTIFICATION_ID = 0x5741_4254
    private const val EXTRA_ADDRESS = "address"
    private const val EXTRA_TEST = "test"
    private const val EXTRA_TAPPED = "tapped"
    private const val PROMPT_CHANNEL_ID = "wavio_bluetooth_prompt"
    private const val PROMPT_NOTIFICATION_ID = 0x5741_4250
    private const val PROMPT_TIMEOUT_MS = 10 * 60_000L

    private const val CALL_WAIT_MS = 15 * 60_000L
    private const val CALL_POLL_MS = 1_000L
    private const val CALL_END_GRACE_MS = 1_500L
    private const val OUTPUT_WAIT_MS = 12_000L
    private const val OUTPUT_POLL_MS = 250L
    // Covers a cold JS boot plus JS's own play-and-verify retries.
    private const val JS_TIMEOUT_MS = 120_000L

    private val MEDIA_OUTPUT_TYPES = buildSet {
      add(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) add(AudioDeviceInfo.TYPE_HEARING_AID)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        add(AudioDeviceInfo.TYPE_BLE_HEADSET)
        add(AudioDeviceInfo.TYPE_BLE_SPEAKER)
      }
    }

    @Volatile private var instance: BluetoothResumeService? = null
    private val finishing = java.util.concurrent.ConcurrentHashMap<String, CompletableDeferred<Unit>>()

    fun startIntent(
      context: Context,
      address: String,
      test: Boolean,
      tapped: Boolean = false,
    ): Intent =
      Intent(context, BluetoothResumeService::class.java)
        .putExtra(EXTRA_ADDRESS, address)
        .putExtra(EXTRA_TEST, test)
        .putExtra(EXTRA_TAPPED, tapped)

    fun dismissPrompt(context: Context, address: String) {
      context.getSystemService(NotificationManager::class.java)
        ?.cancel(address, PROMPT_NOTIFICATION_ID)
    }

    fun dismissPrompts(context: Context) {
      val manager = context.getSystemService(NotificationManager::class.java) ?: return
      runCatching {
        manager.activeNotifications
          .filter { it.id == PROMPT_NOTIFICATION_ID }
          .forEach { manager.cancel(it.tag, it.id) }
      }
    }

    fun finished(address: String) {
      finishing[address]?.complete(Unit)
    }

    fun cancel(address: String) {
      val service = instance ?: return
      service.scope.launch { service.jobs[address]?.cancel() }
    }
  }
}
