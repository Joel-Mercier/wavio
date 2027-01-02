package expo.modules.wearbridge

import android.app.AppOpsManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Process
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import expo.modules.carauto.AudioFocusProbe

/**
 * The Android 15 way out for a watch tap that finds Wavio closed.
 *
 * That version refuses audio focus to an app that is neither on screen nor
 * running a foreground service the user started, and a watch message doesn't
 * count as the user. The tap is then held in a "tap to play" notification, and
 * [WearTapToPlayService] runs it with the standing the message lacked.
 */
internal object WearTapToPlay {
  private const val CHANNEL_ID = "wavio_wear_tap_to_play"
  private const val PROMPT_ID = 0x5741_5750
  private const val PROMPT_TIMEOUT_MS = 10 * 60_000L
  private const val OP_TAKE_AUDIO_FOCUS = "android:take_audio_focus"

  /**
   * How long a command that booted the app waits before [canStartPlayback] is
   * asked. Restoring the last track takes the player's service in and out of the
   * foreground a few times, and in between Android can seem to allow what it
   * refuses a moment later.
   */
  val bootSettleMs: Long =
    if (Build.VERSION.SDK_INT == Build.VERSION_CODES.VANILLA_ICE_CREAM) 800L else 0L

  /** Must not be called while Wavio plays, see [AudioFocusProbe]. */
  fun canStartPlayback(context: Context): Boolean {
    // Android 16 lifted the rule for the SDK level Wavio targets.
    if (Build.VERSION.SDK_INT != Build.VERSION_CODES.VANILLA_ICE_CREAM) return true
    // Answers without touching anything, which matters to a player that is only
    // buffering: probing would interrupt it.
    if (isFocusOpAllowed(context)) return true
    // Focus is refused during a call whatever the app does, and a tap on the
    // phone wouldn't change that.
    val audioManager = context.getSystemService(AudioManager::class.java) ?: return true
    if (audioManager.mode != AudioManager.MODE_NORMAL) return true
    return AudioFocusProbe.isGranted(context)
  }

  // The app-op has no public constant, hence the literal; an Android that
  // doesn't know it throws, and the probe decides.
  private fun isFocusOpAllowed(context: Context): Boolean = runCatching {
    context.getSystemService(AppOpsManager::class.java)
      .unsafeCheckOpNoThrow(OP_TAKE_AUDIO_FOCUS, Process.myUid(), context.packageName) ==
      AppOpsManager.MODE_ALLOWED
  }.getOrDefault(false)

  /** False when notifications are off, so nothing was shown. */
  fun show(context: Context, command: String, labels: Labels): Boolean {
    val manager = context.getSystemService(NotificationManager::class.java) ?: return false
    createChannel(manager, labels)
    val blocked =
      manager.getNotificationChannel(CHANNEL_ID)?.importance == NotificationManager.IMPORTANCE_NONE
    if (!manager.areNotificationsEnabled() || blocked) return false
    val tap = PendingIntent.getForegroundService(
      context,
      0,
      WearTapToPlayService.intent(context, command, labels),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val notification = builder(context, labels)
      .setContentText(labels.text)
      .setContentIntent(tap)
      // Unlike a tap on the notification, a button works from the lock screen
      // without unlocking the phone.
      .addAction(R.drawable.wear_bridge_icon, labels.action, tap)
      .setAutoCancel(true)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setTimeoutAfter(PROMPT_TIMEOUT_MS)
      .build()
    return runCatching { manager.notify(PROMPT_ID, notification) }
      .onFailure { WearLog.w("could not post the tap-to-play notification", it) }
      .isSuccess
  }

  fun dismiss(context: Context) {
    context.getSystemService(NotificationManager::class.java)?.cancel(PROMPT_ID)
  }

  fun startingNotification(context: Context, labels: Labels): Notification {
    context.getSystemService(NotificationManager::class.java)?.let { createChannel(it, labels) }
    return builder(context, labels).setContentTitle(labels.starting).setOngoing(true).build()
  }

  // Kept off the watch: tapping it there wouldn't count either.
  private fun builder(context: Context, labels: Labels) =
    NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(R.drawable.wear_bridge_icon)
      .setContentTitle(labels.title)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setLocalOnly(true)
      .setSilent(true)
      .setShowWhen(false)

  private fun createChannel(manager: NotificationManager, labels: Labels) {
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL_ID, labels.channel, NotificationManager.IMPORTANCE_HIGH).apply {
        setSound(null, null)
        enableVibration(false)
      },
    )
  }

  /** In the app's language, which only JS knows. */
  data class Labels(
    val channel: String,
    val title: String,
    val text: String,
    val action: String,
    val starting: String,
  )
}

/**
 * Runs the watch command behind a tapped notification.
 *
 * Holds the foreground until the music plays: that is what makes Android grant
 * the player audio focus, and what lets expo-audio's own service, started
 * meanwhile, inherit the right to take it again after a pause.
 */
class WearTapToPlayService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private val stop = Runnable {
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    main.removeCallbacks(stop)
    super.onDestroy()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val command = intent?.getStringExtra(EXTRA_COMMAND)
    // Owed to every startForegroundService, or Android kills the app.
    if (!promote(labelsOf(intent)) || command == null) {
      stop.run()
      return START_NOT_STICKY
    }
    WearTapToPlay.dismiss(this)
    stopAfter(MAX_RUN_MS)
    // Blocks until JS is up when the app was killed since the watch tap.
    Thread(
      { WearCommands.deliver(applicationContext, command, tapped = true) },
      "wear-tap-to-play",
    ).start()
    return START_NOT_STICKY
  }

  private fun stopAfter(delayMs: Long) {
    main.removeCallbacks(stop)
    main.postDelayed(stop, delayMs)
  }

  private fun promote(labels: WearTapToPlay.Labels): Boolean = runCatching {
    ServiceCompat.startForeground(
      this,
      NOTIFICATION_ID,
      WearTapToPlay.startingNotification(this, labels),
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
      } else {
        0
      },
    )
  }.onFailure { WearLog.w("could not enter the foreground", it) }.isSuccess

  private fun labelsOf(intent: Intent?) = WearTapToPlay.Labels(
    channel = intent?.getStringExtra(EXTRA_CHANNEL).orEmpty().ifEmpty { "Wavio" },
    title = intent?.getStringExtra(EXTRA_TITLE).orEmpty(),
    text = "",
    action = "",
    starting = intent?.getStringExtra(EXTRA_STARTING).orEmpty(),
  )

  companion object {
    private const val NOTIFICATION_ID = 0x5741_5753
    private const val EXTRA_COMMAND = "command"
    private const val EXTRA_CHANNEL = "channel"
    private const val EXTRA_TITLE = "title"
    private const val EXTRA_STARTING = "starting"
    // A cold JS boot plus a slow first load.
    private const val MAX_RUN_MS = 45_000L
    // Leaves expo-audio's service time to enter the foreground before this one
    // leaves it.
    private const val HANDOVER_MS = 2_000L

    @Volatile private var instance: WearTapToPlayService? = null

    internal fun intent(context: Context, command: String, labels: WearTapToPlay.Labels): Intent =
      Intent(context, WearTapToPlayService::class.java)
        .putExtra(EXTRA_COMMAND, command)
        .putExtra(EXTRA_CHANNEL, labels.channel)
        .putExtra(EXTRA_TITLE, labels.title)
        .putExtra(EXTRA_STARTING, labels.starting)

    internal fun handOver() {
      instance?.stopAfter(HANDOVER_MS)
    }
  }
}
