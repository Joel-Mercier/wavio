package com.jmercier.wavio.wear.data

import android.content.Context
import java.util.Locale

/**
 * The language picked in Wavio on the phone. Saved, so the watch app opens in it
 * before the phone has said anything, or while the phone is out of reach.
 */
object AppLanguage {
  private const val PREFS = "language"
  private const val KEY_TAG = "tag"

  /** Null until a phone has sent one: the watch's own language applies. */
  fun saved(context: Context): Locale? = prefs(context).getString(KEY_TAG, null)
    ?.let(Locale::forLanguageTag)
    ?.takeIf { it.language.isNotEmpty() }

  /** Returns whether [tag] differs from the one already saved. */
  fun save(context: Context, tag: String): Boolean {
    if (prefs(context).getString(KEY_TAG, null) == tag) return false
    prefs(context).edit().putString(KEY_TAG, tag).apply()
    return true
  }

  private fun prefs(context: Context) =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
