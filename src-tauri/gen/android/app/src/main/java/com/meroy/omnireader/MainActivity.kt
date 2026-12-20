package com.meroy.omnireader

import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Lets a reader screen claim the phone's volume buttons to turn pages. The page switches it on while a
 * book is open (`window.OmniVolume.enable(true)`) and receives each press as `window.__volumeKey("up" | "down")`.
 * Off, the buttons change the volume as usual.
 */
class VolumeKeys {
  @Volatile
  var enabled = false

  @JavascriptInterface
  fun enable(on: Boolean) {
    enabled = on
  }
}

class MainActivity : TauriActivity() {
  private val volume = VolumeKeys()
  private var page: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    // Keep the web page inside the status bar, the navigation bar, any camera cutout and the on-screen
    // keyboard. Older Android WebViews report no safe area to CSS, so without this the top of the app
    // sits under the clock.
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    page = webView
    webView.addJavascriptInterface(volume, "OmniVolume")
    webView.addJavascriptInterface(AppInstaller(this, webView), "OmniInstaller")
  }

  private fun volumeDirection(keyCode: Int): String? = when (keyCode) {
    KeyEvent.KEYCODE_VOLUME_UP -> "up"
    KeyEvent.KEYCODE_VOLUME_DOWN -> "down"
    else -> null
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
    val direction = volumeDirection(keyCode)
    if (direction != null && volume.enabled) {
      // A held button repeats; one page per press is enough
      if (event.repeatCount == 0) {
        page?.evaluateJavascript("window.__volumeKey && window.__volumeKey('$direction')", null)
      }
      return true
    }
    return super.onKeyDown(keyCode, event)
  }

  override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
    if (volumeDirection(keyCode) != null && volume.enabled) return true
    return super.onKeyUp(keyCode, event)
  }
}
