package com.homeframe.dashboard;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.util.Log;

/** Opens the dashboard after the frame finishes starting up. */
public class BootReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(final Context context, Intent intent) {
    if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
    ScreenReceiver.schedule(context.getApplicationContext());
    final PendingResult pending = goAsync();
    // Give the vendor photo app a moment to start, then come to the front.
    new Handler().postDelayed(new Runnable() {
      public void run() {
        try {
          context.startActivity(new Intent(context, MainActivity.class)
              .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT));
          Log.i(MainActivity.TAG, "Boot completed: opened dashboard");
        } catch (RuntimeException e) {
          Log.w(MainActivity.TAG, "Boot completed: could not open dashboard", e);
        }
        pending.finish();
      }
    }, 8000);
  }
}
