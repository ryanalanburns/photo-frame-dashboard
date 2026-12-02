package com.homeframe.dashboard;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.PowerManager;
import android.util.Log;

import java.util.Calendar;

/**
 * Turns the display fully off and back on at the scheduled times.
 * Off and on use the frame's root shell (input keyevent SLEEP / WAKEUP);
 * "on" also takes a wake lock that switches the screen on by itself.
 */
public class ScreenReceiver extends BroadcastReceiver {
  static final String OFF = "com.homeframe.dashboard.SCREEN_OFF";
  static final String ON = "com.homeframe.dashboard.SCREEN_ON";

  static long next(String hhmm) {
    String[] p = hhmm.split(":");
    Calendar now = Calendar.getInstance(), c = Calendar.getInstance();
    c.set(Calendar.HOUR_OF_DAY, Integer.parseInt(p[0].trim()));
    c.set(Calendar.MINUTE, p.length > 1 ? Integer.parseInt(p[1].trim()) : 0);
    c.set(Calendar.SECOND, 0);
    c.set(Calendar.MILLISECOND, 0);
    if (!c.after(now)) c.add(Calendar.DAY_OF_MONTH, 1);
    return c.getTimeInMillis();
  }

  static void schedule(Context ctx) {
    SharedPreferences prefs = ctx.getSharedPreferences("screen", 0);
    String off = prefs.getString("off", null), on = prefs.getString("on", null);
    if (off == null || on == null) return;
    AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
    try {
      set(ctx, am, OFF, next(off), 1);
      set(ctx, am, ON, next(on), 2);
      Log.i(MainActivity.TAG, "Screen schedule: off " + off + ", on " + on);
    } catch (RuntimeException e) {
      Log.w(MainActivity.TAG, "Bad screen schedule " + off + " / " + on, e);
    }
  }

  private static void set(Context ctx, AlarmManager am, String action, long when, int code) {
    PendingIntent pi = PendingIntent.getBroadcast(ctx, code,
        new Intent(ctx, ScreenReceiver.class).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT);
    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
  }

  static int su(String cmd) {
    try {
      Process p = new ProcessBuilder("su", "-c", cmd).redirectErrorStream(true).start();
      p.getOutputStream().close();
      int code = p.waitFor();
      Log.i(MainActivity.TAG, "su '" + cmd + "' -> " + code);
      return code;
    } catch (Exception e) {
      Log.w(MainActivity.TAG, "su '" + cmd + "' failed", e);
      return -1;
    }
  }

  @Override
  public void onReceive(Context context, final Intent intent) {
    final Context app = context.getApplicationContext();
    final PendingResult pending = goAsync();
    final String action = intent == null ? null : intent.getAction();
    new Thread(new Runnable() {
      public void run() {
        try {
          if (OFF.equals(action)) {
            su("input keyevent 223"); // KEYCODE_SLEEP
          } else if (ON.equals(action)) {
            PowerManager pm = (PowerManager) app.getSystemService(Context.POWER_SERVICE);
            @SuppressWarnings("deprecation")
            PowerManager.WakeLock wl = pm.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "homeframe:wake");
            wl.acquire(15000);
            su("input keyevent 224"); // KEYCODE_WAKEUP
            app.startActivity(new Intent(app, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
                .putExtra("reload", true));
          }
        } finally {
          schedule(app); // next day's alarms
          pending.finish();
        }
      }
    }).start();
  }
}
