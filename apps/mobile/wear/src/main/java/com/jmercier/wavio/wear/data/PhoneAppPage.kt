package com.jmercier.wavio.wear.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.concurrent.futures.await
import androidx.wear.remote.interactions.RemoteActivityHelper
import kotlinx.coroutines.withTimeout

private const val TAG = "WavioWear"
private const val PLAY_STORE = "com.android.vending"
private const val GITHUB_RELEASES = "https://github.com/Joel-Mercier/wavio/releases/latest"
private const val OPEN_TIMEOUT_MS = 10_000L

/**
 * Opens the page to get Wavio from on the phone, and returns whether the phone
 * took it. It has to be the store this watch app came from: the two only talk to
 * each other when both are signed the same way.
 */
suspend fun openPhoneAppPage(context: Context): Boolean = runCatching {
  val page = if (installedFromPlay(context)) {
    "market://details?id=${context.packageName}"
  } else {
    GITHUB_RELEASES
  }
  val intent = Intent(Intent.ACTION_VIEW)
    .addCategory(Intent.CATEGORY_BROWSABLE)
    .setData(Uri.parse(page))
  withTimeout(OPEN_TIMEOUT_MS) {
    RemoteActivityHelper(context).startRemoteActivity(intent).await()
  }
}.onFailure { Log.w(TAG, "opening the phone app page failed", it) }.isSuccess

private fun installedFromPlay(context: Context): Boolean = runCatching {
  context.packageManager.getInstallSourceInfo(context.packageName).installingPackageName
}.getOrNull() == PLAY_STORE
