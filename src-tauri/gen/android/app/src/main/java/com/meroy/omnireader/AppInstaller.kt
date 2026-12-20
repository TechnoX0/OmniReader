package com.meroy.omnireader

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Updates the app from inside it: downloads the new APK and hands it to the system installer, which
 * asks "Update this app?" once. Without this, the page could only open the download in the browser.
 *
 * The page reaches it as `window.OmniInstaller.install(url)` and hears back through
 * `window.__omniApk(state)`, where state is one of:
 *   "downloading"          the download has started
 *   "opening"              the system installer is open (the app is replaced after the person taps Update)
 *   "permission"           Android has not yet let this app install other apps; its settings page is open
 *   "error: <message>"     something went wrong
 */
class AppInstaller(private val activity: MainActivity, private val webView: WebView) {

  @JavascriptInterface
  fun install(url: String) {
    // The page is ours, but a web view hands this to any page it shows, so only the update feed is trusted
    val uri = Uri.parse(url)
    if (uri.scheme != "https" || uri.host != FEED_HOST) {
      tell("error: that address is not the update server")
      return
    }

    if (!activity.packageManager.canRequestPackageInstalls()) {
      // Android asks once per app: the person turns on "Allow from this source", then presses Update again
      val settings = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
      activity.runOnUiThread { activity.startActivity(settings) }
      tell("permission")
      return
    }

    tell("downloading")
    Thread {
      try {
        val file = download(url)
        activity.runOnUiThread { open(file) }
        tell("opening")
      } catch (e: Exception) {
        tell("error: ${e.message ?: e.javaClass.simpleName}")
      }
    }.start()
  }

  private fun download(url: String): File {
    val dir = File(activity.cacheDir, "updates").apply { mkdirs() }
    dir.listFiles()?.forEach { it.delete() } // the last update's file is no longer needed
    val file = File(dir, "omnireader.apk")

    val connection = URL(url).openConnection() as HttpURLConnection
    connection.connectTimeout = 15_000
    connection.readTimeout = 60_000
    connection.instanceFollowRedirects = true
    try {
      if (connection.responseCode !in 200..299) error("the server answered ${connection.responseCode}")
      connection.inputStream.use { input -> file.outputStream().use { input.copyTo(it) } }
    } finally {
      connection.disconnect()
    }
    if (file.length() == 0L) error("the download was empty")
    return file
  }

  private fun open(file: File) {
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
    val install = Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    activity.startActivity(install)
  }

  private fun tell(state: String) {
    val script = "window.__omniApk && window.__omniApk(${JSONObject.quote(state)})"
    webView.post { webView.evaluateJavascript(script, null) }
  }

  companion object {
    /** Where the update feed lives (src/lib/update.ts). */
    private const val FEED_HOST = "omnireader-updates.meroypaul.workers.dev"
  }
}
