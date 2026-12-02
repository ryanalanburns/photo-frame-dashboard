package com.homeframe.dashboard;

import android.content.Context;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.util.Log;
import android.webkit.JavascriptInterface;

import java.io.File;

/**
 * Plays a sound file through Android's normal media volume (Settings → Sound).
 *
 * Files live in the app's own folder on the frame:
 *   /sdcard/Android/data/com.homeframe.dashboard/files/sounds/
 *
 * From ADB:   am start -n com.homeframe.dashboard/.MainActivity --es play chime.wav
 * From page:  NativeSound.play('chime.wav')
 */
public class Sound {
  private final Context ctx;
  private MediaPlayer player;

  Sound(Context ctx) { this.ctx = ctx; }

  @JavascriptInterface
  public synchronized boolean play(String name) {
    File dir = ctx.getExternalFilesDir("sounds");
    if (dir == null || name == null || name.contains("/")) return false;
    File f = new File(dir, name);
    if (!f.isFile()) {
      Log.w(MainActivity.TAG, "Sound not found: " + f);
      return false;
    }
    stop();
    try {
      final MediaPlayer p = new MediaPlayer();
      p.setAudioStreamType(AudioManager.STREAM_MUSIC);
      p.setDataSource(f.getAbsolutePath());
      p.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
        public void onCompletion(MediaPlayer mp) { stop(); }
      });
      p.prepare();
      p.start();
      player = p;
      Log.i(MainActivity.TAG, "Playing " + f);
      return true;
    } catch (Exception e) {
      Log.w(MainActivity.TAG, "Sound failed: " + f, e);
      return false;
    }
  }

  @JavascriptInterface
  public synchronized void stop() {
    if (player != null) {
      player.release();
      player = null;
    }
  }
}
