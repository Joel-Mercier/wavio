package expo.modules.carauto

import android.Manifest
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BluetoothResumeModule : Module() {
  private val context: Context?
    get() = appContext.reactContext?.applicationContext

  override fun definition() = ModuleDefinition {
    Name("BluetoothResume")

    Events("resume", "disconnected")

    OnCreate {
      instance = this@BluetoothResumeModule
      jsReady = false
    }

    OnDestroy {
      if (instance === this@BluetoothResumeModule) instance = null
      jsReady = false
    }

    // Same contract as CarAuto's: the module exists a few hundred ms before the
    // bundle has registered its listeners, so a resume that lands in between is
    // parked and replayed here.
    Function("notifyReady") {
      markJsReady()
    }

    Function("getConfig") {
      context?.let(BluetoothResumeConfig::read)
    }

    Function("setConfig") { json: String ->
      context?.let { BluetoothResumeConfig.write(it, json) }
    }

    // Null when the list can't be read (no permission, Bluetooth off or absent),
    // so the UI can tell that apart from "nothing paired".
    Function("getBondedDevices") {
      val context = context ?: return@Function null
      if (
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
        ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) !=
        PackageManager.PERMISSION_GRANTED
      ) {
        return@Function null
      }
      val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
        ?: return@Function null
      runCatching {
        adapter.bondedDevices.map {
          mapOf("address" to it.address.uppercase(), "name" to (it.name ?: it.address))
        }
      }.getOrNull()
    }

    Function("isIgnoringBatteryOptimizations") {
      val context = context ?: return@Function false
      context.getSystemService(PowerManager::class.java)
        ?.isIgnoringBatteryOptimizations(context.packageName) == true
    }

    // The list screen rather than the per-app request dialog: the dialog needs
    // REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, which Play restricts.
    Function("openBatteryOptimizationSettings") {
      val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      runCatching { context?.startActivity(intent) }
        .onFailure { CarAutoLog.w("bluetooth: no battery optimisation screen", it) }
      Unit
    }

    Function("dismissPrompts") {
      context?.let(BluetoothResumeService::dismissPrompts)
      Unit
    }

    Function("resumeFinished") { address: String ->
      BluetoothResumeService.finished(address)
    }

    // The app is in the foreground here, so the service may start without a
    // broadcast's exemption.
    Function("testNow") { address: String ->
      val context = context ?: return@Function Unit
      runCatching {
        ContextCompat.startForegroundService(
          context,
          BluetoothResumeService.startIntent(context, address, test = true),
        )
      }.onFailure { CarAutoLog.w("bluetooth: could not start a test resume", it) }
      Unit
    }
  }

  companion object {
    @Volatile private var instance: BluetoothResumeModule? = null
    @Volatile private var jsReady = false

    // Shorter than the service's wait on JS, so a resume it already gave up on
    // never starts playback afterwards.
    private const val PENDING_TTL_MS = 100_000L

    private data class PendingResume(
      val address: String,
      val name: String,
      val test: Boolean,
      val atMs: Long,
    )

    private var pending: PendingResume? = null
    private val gate = Any()

    private fun emitResume(module: BluetoothResumeModule, resume: PendingResume) {
      module.sendEvent(
        "resume",
        mapOf("address" to resume.address, "name" to resume.name, "test" to resume.test),
      )
    }

    fun deliverResume(address: String, name: String, test: Boolean) {
      synchronized(gate) {
        val resume = PendingResume(address, name, test, SystemClock.elapsedRealtime())
        val module = instance
        if (module != null && jsReady) {
          emitResume(module, resume)
          return
        }
        CarAutoLog.d("bluetooth: JS not ready, parking resume for $name")
        pending = resume
      }
    }

    // Not parked: a JS runtime that wasn't up has nothing playing to pause.
    fun deliverDisconnected(address: String) {
      val module = instance ?: return
      if (jsReady) module.sendEvent("disconnected", mapOf("address" to address))
    }

    private fun markJsReady() {
      synchronized(gate) {
        jsReady = true
        val module = instance ?: return
        val resume = pending ?: return
        pending = null
        if (SystemClock.elapsedRealtime() - resume.atMs > PENDING_TTL_MS) return
        CarAutoLog.d("bluetooth: flushing parked resume for ${resume.name}")
        emitResume(module, resume)
      }
    }
  }
}
