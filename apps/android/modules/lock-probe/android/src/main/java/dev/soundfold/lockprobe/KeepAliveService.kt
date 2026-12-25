package dev.soundfold.lockprobe

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.PowerManager
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** Stands in for the playback library: a foreground service, a wake lock and a headless task. */
class KeepAliveService : HeadlessJsTaskService() {
  private var lock: PowerManager.WakeLock? = null

  override fun getTaskConfig(intent: Intent?) =
    HeadlessJsTaskConfig("LockProbe", Arguments.createMap(), 0, true)

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel("probe", "Lock probe", NotificationManager.IMPORTANCE_LOW))
    val notification = Notification.Builder(this, "probe")
      .setContentTitle("Lock probe").setSmallIcon(android.R.drawable.ic_media_play).build()
    startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    lock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "soundfold:probe").apply { acquire() }
    return super.onStartCommand(intent, flags, startId)
  }

  override fun onDestroy() {
    lock?.release()
    super.onDestroy()
  }
}
