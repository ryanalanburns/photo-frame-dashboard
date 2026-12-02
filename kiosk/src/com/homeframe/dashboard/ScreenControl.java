package com.homeframe.dashboard;

import android.app.Activity;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;

/**
 * JS: NativeScreen.setBrightness(v)  v in 0..1, or -1 for the system setting
 *     NativeScreen.setSchedule("23:00", "06:00")  screen off / on times
 */
public class ScreenControl {
  private final Activity activity;

  ScreenControl(Activity activity) {
    this.activity = activity;
  }

  @JavascriptInterface
  public void setBrightness(final float v) {
    activity.runOnUiThread(new Runnable() {
      public void run() {
        WindowManager.LayoutParams lp = activity.getWindow().getAttributes();
        lp.screenBrightness = v < 0 ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : Math.max(0f, Math.min(1f, v));
        activity.getWindow().setAttributes(lp);
      }
    });
  }

  @JavascriptInterface
  public void setSchedule(String off, String on) {
    activity.getSharedPreferences("screen", 0).edit().putString("off", off).putString("on", on).apply();
    ScreenReceiver.schedule(activity.getApplicationContext());
  }
}
