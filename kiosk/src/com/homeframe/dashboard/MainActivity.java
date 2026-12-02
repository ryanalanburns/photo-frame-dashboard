package com.homeframe.dashboard;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.util.Log;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.File;

/**
 * Full-screen kiosk for the dashboard page.
 *
 * Loads site/index.html from the app's own folder on the frame
 * (/sdcard/Android/data/com.homeframe.dashboard/files/site/), so the page can be
 * updated with `adb push` without reinstalling. Falls back to the copy bundled
 * in the APK. The page downloads its data through HttpBridge (window.NativeHttp).
 *
 * Reload after an update:
 *   adb shell am start -n com.homeframe.dashboard/.MainActivity --ez reload true
 * Play a sound from files/sounds/ (see Sound.java):
 *   adb shell am start -n com.homeframe.dashboard/.MainActivity --es play chime.wav
 */
public class MainActivity extends Activity {
  static final String TAG = "HomeDashboard";
  private WebView web;
  private Sound sound;
  private final Handler handler = new Handler();

  @Override
  protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        | WindowManager.LayoutParams.FLAG_FULLSCREEN);

    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setAllowFileAccess(true);
    s.setAllowFileAccessFromFileURLs(true);
    // Data downloads go through HttpBridge (allow-listed sites, bundled Let's Encrypt roots).
    web.addJavascriptInterface(new HttpBridge(this, web), "NativeHttp");
    web.addJavascriptInterface(new ScreenControl(this), "NativeScreen");
    sound = new Sound(this);
    web.addJavascriptInterface(sound, "NativeSound");
    s.setCacheMode(WebSettings.LOAD_NO_CACHE);
    s.setLoadWithOverviewMode(true);
    s.setUseWideViewPort(true);
    web.setBackgroundColor(0xFFF5F0E6);
    web.setWebViewClient(new WebViewClient() {
      @Override
      public boolean shouldOverrideUrlLoading(WebView view, String url) {
        return !url.startsWith("file:"); // never navigate away from the dashboard
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onConsoleMessage(ConsoleMessage m) {
        Log.i(TAG, m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
        return true;
      }
    });
    setContentView(web);
    hideBars();
    load();
  }

  private String pageUrl() {
    File dir = getExternalFilesDir(null);
    if (dir != null) {
      File index = new File(new File(dir, "site"), "index.html");
      if (index.isFile()) return "file://" + index.getAbsolutePath();
    }
    return "file:///android_asset/site/index.html";
  }

  private void load() {
    String url = pageUrl();
    Log.i(TAG, "Loading " + url);
    web.loadUrl(url);
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    if (intent != null && intent.getBooleanExtra("reload", false)) {
      web.clearCache(true);
      load();
    }
    if (intent != null && intent.getStringExtra("play") != null) {
      sound.play(intent.getStringExtra("play"));
    }
  }

  private void hideBars() {
    web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
        | View.SYSTEM_UI_FLAG_FULLSCREEN
        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) hideBars();
  }

  @Override
  protected void onResume() {
    super.onResume();
    web.onResume();
    handler.postDelayed(new Runnable() {
      public void run() { hideBars(); }
    }, 500);
  }

  @Override
  protected void onPause() {
    web.onPause();
    super.onPause();
  }

  @Override
  public void onBackPressed() {
    // stay on the dashboard
  }
}
