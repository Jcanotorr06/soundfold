package dev.soundfold.carprobe;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.media.MediaMetadata;
import android.media.browse.MediaBrowser;
import android.media.session.MediaController;
import android.media.session.PlaybackState;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import java.util.List;

/** PROTOTYPE. Connects like Android Auto (the platform MediaBrowser), times each step, prints what a car sees. */
public class Probe extends Activity {
  MediaBrowser browser; MediaController controller; long t0; String last = "", tab, play; boolean started;

  void say(String s) { Log.i("CARPROBE", "+" + (SystemClock.elapsedRealtime() - t0) + "ms " + s); }

  @Override protected void onCreate(Bundle b) { super.onCreate(b); connect(getIntent()); }

  @Override protected void onNewIntent(Intent i) {
    String action = i.getStringExtra("action");
    if (action != null && controller != null) {
      say("send " + action);
      MediaController.TransportControls t = controller.getTransportControls();
      if (action.equals("play")) t.play();
      else if (action.equals("pause")) t.pause();
      else if (action.startsWith("seek-")) t.seekTo(Long.parseLong(action.substring(5)));
      else if (action.equals("dump")) { last = ""; state(controller.getPlaybackState()); meta(controller.getMetadata()); }
      else t.sendCustomAction(action, null);
      return;
    }
    if (browser != null) browser.disconnect();
    connect(i);
  }

  void connect(Intent i) {
    tab = i.getStringExtra("tab"); play = i.getStringExtra("play"); started = false; last = ""; controller = null;
    t0 = SystemClock.elapsedRealtime();
    browser = new MediaBrowser(this, new ComponentName("dev.soundfold.playbackproto", "com.audiobrowser.Service"),
      new MediaBrowser.ConnectionCallback() {
        @Override public void onConnected() {
          say("connected root=" + browser.getRoot());
          controller = new MediaController(Probe.this, browser.getSessionToken());
          controller.registerCallback(new MediaController.Callback() {
            @Override public void onPlaybackStateChanged(PlaybackState s) { state(s); }
            @Override public void onMetadataChanged(MediaMetadata m) { meta(m); }
          });
          state(controller.getPlaybackState()); meta(controller.getMetadata());
          load(browser.getRoot(), true);
        }
        @Override public void onConnectionFailed() { say("CONNECTION FAILED"); }
        @Override public void onConnectionSuspended() { say("suspended"); }
      }, null);
    say("connecting"); browser.connect();
  }

  void load(String id, boolean root) {
    browser.subscribe(id, new MediaBrowser.SubscriptionCallback() {
      @Override public void onChildrenLoaded(String parent, List<MediaBrowser.MediaItem> items) {
        StringBuilder s = new StringBuilder("children of " + parent + ":");
        for (MediaBrowser.MediaItem m : items) s.append(" [").append(m.getDescription().getTitle()).append(m.isPlayable() ? " >" : "").append("]");
        say(s.toString());
        if (root && !items.isEmpty()) { load(items.get(tab == null ? 0 : Integer.parseInt(tab)).getMediaId(), false); return; }
        if (!root && play != null && !started) {
          started = true; MediaBrowser.MediaItem m = items.get(Integer.parseInt(play));
          say("tap " + m.getMediaId()); controller.getTransportControls().playFromMediaId(m.getMediaId(), null);
        }
      }
      @Override public void onError(String parent) { say("ERROR loading " + parent); }
    });
  }

  void state(PlaybackState s) {
    if (s == null) return;
    StringBuilder b = new StringBuilder("state=" + s.getState() + " speed=" + s.getPlaybackSpeed() + " custom=");
    for (PlaybackState.CustomAction a : s.getCustomActions()) b.append(a.getAction()).append(",");
    b.append(" skipNext=").append((s.getActions() & PlaybackState.ACTION_SKIP_TO_NEXT) != 0);
    if (!b.toString().equals(last)) { last = b.toString(); say(last + " pos=" + s.getPosition()); }
  }

  void meta(MediaMetadata m) {
    if (m != null) say("metadata title=" + m.getString(MediaMetadata.METADATA_KEY_TITLE) + " durationMs=" + m.getLong(MediaMetadata.METADATA_KEY_DURATION));
  }
}
