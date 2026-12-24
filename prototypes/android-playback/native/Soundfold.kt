package com.audiobrowser.player

import android.content.Context
import android.os.Bundle
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Timeline
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.ConcatenatingMediaSource2
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.session.CommandButton
import androidx.media3.session.SessionCommand
import com.audiobrowser.util.TrackFactory
import com.facebook.react.ReactApplication
import com.margelo.nitro.audiobrowser.Track
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import org.json.JSONArray

// PROTOTYPE. JavaScript passes the extra values in `track.request.headers`, which the library
// carries to native without using. A real patch would add typed fields to Track instead.
private const val TAG = "SFPROTO"

private fun Track.extra(name: String) = request?.headers?.get(name)

// ---- ReplayGain ----

@OptIn(UnstableApi::class)
class ReplayGainProcessor : BaseAudioProcessor() {
  private var gain = 1f

  override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat) =
    if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT) inputAudioFormat
    else throw AudioProcessor.UnhandledAudioFormatException(inputAudioFormat)

  // Media3 drains the previous item's audio first, so this lands exactly on the boundary.
  override fun onFlush(streamMetadata: AudioProcessor.StreamMetadata) {
    val item = streamMetadata.mediaItem() ?: return
    val db = TrackFactory.fromMedia3(item).extra("x-sf-gain-db")?.toFloatOrNull() ?: 0f
    gain = Math.pow(10.0, db / 20.0).toFloat()
    Log.i(TAG, "gain ${item.mediaId} ${db}dB")
  }

  override fun queueInput(inputBuffer: ByteBuffer) {
    val out = replaceOutputBuffer(inputBuffer.remaining())
    while (inputBuffer.hasRemaining()) {
      val v = Math.round(inputBuffer.short * gain)
      out.putShort(v.coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort())
    }
    out.flip()
  }
}

@OptIn(UnstableApi::class)
private fun AudioProcessor.StreamMetadata.mediaItem(): MediaItem? {
  val uid = periodUid ?: return null
  if (timeline.isEmpty) return null
  val window = timeline.getPeriodByUid(uid, Timeline.Period()).windowIndex
  return timeline.getWindow(window, Timeline.Window()).mediaItem
}

// ---- Measurement only: record the samples and log anything audible ----

@OptIn(UnstableApi::class)
class RecordingProcessor(private val file: File) : BaseAudioProcessor() {
  private var out: FileOutputStream? = null
  private var frames = 0L

  override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat) = inputAudioFormat

  override fun onFlush(streamMetadata: AudioProcessor.StreamMetadata) {
    Log.i(
      TAG,
      "rec flush frame=$frames rate=${inputAudioFormat.sampleRate} " +
        "at=${streamMetadata.positionOffsetUs} item=${streamMetadata.mediaItem()?.mediaId}",
    )
  }

  override fun queueInput(inputBuffer: ByteBuffer) {
    val bytes = ByteArray(inputBuffer.remaining())
    inputBuffer.get(bytes)
    if (frames < 48_000L * 300) (out ?: FileOutputStream(file).also { out = it }).write(bytes)
    frames += bytes.size / inputAudioFormat.bytesPerFrame
    replaceOutputBuffer(bytes.size).put(bytes).flip()
  }
}

@OptIn(UnstableApi::class)
object SoundfoldAudioLog : AnalyticsListener {
  override fun onAudioTrackInitialized(
    eventTime: AnalyticsListener.EventTime,
    audioTrackConfig: AudioSink.AudioTrackConfig,
  ) {
    Log.i(TAG, "audiotrack opened rate=${audioTrackConfig.sampleRate}")
  }

  override fun onAudioUnderrun(
    eventTime: AnalyticsListener.EventTime,
    bufferSize: Int,
    bufferSizeMs: Long,
    elapsedSinceLastFeedMs: Long,
  ) {
    Log.i(TAG, "audiotrack UNDERRUN buffer=${bufferSizeMs}ms since=$elapsedSinceLastFeedMs")
  }
}

@OptIn(UnstableApi::class)
class SoundfoldRenderersFactory(context: Context) : DefaultRenderersFactory(context) {
  override fun buildAudioSink(
    context: Context,
    enableFloatOutput: Boolean,
    enableAudioOutputPlaybackParams: Boolean,
  ): AudioSink =
    DefaultAudioSink.Builder(context)
      .setEnableFloatOutput(enableFloatOutput)
      .setEnableAudioOutputPlaybackParameters(enableAudioOutputPlaybackParams)
      .setAudioProcessors(
        arrayOf(
          ReplayGainProcessor(),
          RecordingProcessor(
            File(context.getExternalFilesDir(null), "rec-${System.currentTimeMillis()}.pcm")
          ),
        )
      )
      .build()
}

// ---- A Book as one timeline ----

@OptIn(UnstableApi::class)
internal fun soundfoldBookSource(
  item: MediaItem,
  track: Track,
  factory: MediaSource.Factory,
): MediaSource? {
  val parts = JSONArray(track.extra("x-sf-parts") ?: return null)
  val builder = ConcatenatingMediaSource2.Builder().setMediaItem(item)
  for (i in 0 until parts.length()) {
    val part = parts.getJSONObject(i)
    val partItem = TrackFactory.toMedia3(track.copy(src = part.getString("src"), request = null))
    builder.add(factory.createMediaSource(partItem), part.getLong("ms"))
  }
  return builder.build()
}

// ---- Extra buttons ----

@OptIn(UnstableApi::class)
internal fun soundfoldButtons(track: Track?): List<CommandButton> =
  track?.extra("x-sf-buttons")?.split(",").orEmpty().map { id ->
    val icon =
      when (id) {
        "speed" -> CommandButton.ICON_PLAYBACK_SPEED
        "bookmark" -> CommandButton.ICON_BOOKMARK_UNFILLED
        else -> CommandButton.ICON_UNDEFINED
      }
    CommandButton.Builder(icon)
      .setDisplayName(id)
      .setSessionCommand(SessionCommand("sf:$id", Bundle()))
      .setSlots(CommandButton.SLOT_OVERFLOW)
      .build()
  }

internal fun emitSoundfoldButton(context: Context, action: String): Boolean {
  val react = (context.applicationContext as ReactApplication).reactHost?.currentReactContext
  react?.emitDeviceEvent("soundfoldButton", action)
  return react != null
}
