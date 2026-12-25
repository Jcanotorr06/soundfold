package dev.soundfold.lockprobe

import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LockProbeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LockProbe")
    Function("keepAlive") {
      val context = requireNotNull(appContext.reactContext)
      context.startForegroundService(Intent(context, KeepAliveService::class.java))
      Unit
    }
  }
}
