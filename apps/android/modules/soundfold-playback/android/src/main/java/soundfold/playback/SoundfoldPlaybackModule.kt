package soundfold.playback

import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Timeline
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.ConcatenatingMediaSource2
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.session.CommandButton
import androidx.media3.session.SessionCommand
import com.audiobrowser.player.PlaybackExtension
import com.margelo.nitro.audiobrowser.Track
import com.margelo.nitro.audiobrowser.TrackRequest
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import org.json.JSONArray
import java.nio.ByteBuffer
import kotlin.math.pow
import kotlin.math.roundToInt

class SoundfoldPlaybackModule : Module() {
    private val extension =
        SoundfoldPlaybackExtension { action ->
            sendEvent("onPlaybackCommand", mapOf("action" to action))
        }

    override fun definition() =
        ModuleDefinition {
            Name("SoundfoldPlayback")
            Events("onPlaybackCommand")
            Function("install") {
                PlaybackExtension.current = extension
            }
            Function("showButtons") { buttons: List<ExtraButton> ->
                extension.extraButtons = buttons
                Handler(Looper.getMainLooper()).post { PlaybackExtension.refreshButtons() }
            }
            Function("sleepAt") { mediaId: String?, positionMs: Double?, token: Int ->
                Handler(Looper.getMainLooper()).post { extension.sleep.arm(mediaId, positionMs, token) }
                Unit
            }
            Function("sleepBoundaryFired") { extension.sleep.fired }
            OnDestroy {
                Handler(Looper.getMainLooper()).post {
                    extension.sleep.arm(null, null, 0)
                    extension.sleep.attach(null)
                    if (PlaybackExtension.current === extension) PlaybackExtension.current = null
                }
            }
        }
}

private class ExtraButton : Record {
    @Field val action: String = ""

    @Field val icon: String = ""

    @Field val label: String = ""
}

private val icons =
    mapOf(
        "shuffle-on" to CommandButton.ICON_SHUFFLE_ON,
        "shuffle-off" to CommandButton.ICON_SHUFFLE_OFF,
        "repeat-off" to CommandButton.ICON_REPEAT_OFF,
        "repeat-queue" to CommandButton.ICON_REPEAT_ALL,
        "repeat-track" to CommandButton.ICON_REPEAT_ONE,
        "speed-1" to CommandButton.ICON_PLAYBACK_SPEED_1_0,
        "speed-1.2" to CommandButton.ICON_PLAYBACK_SPEED_1_2,
        "speed-1.5" to CommandButton.ICON_PLAYBACK_SPEED_1_5,
        "speed-1.8" to CommandButton.ICON_PLAYBACK_SPEED_1_8,
        "speed-2" to CommandButton.ICON_PLAYBACK_SPEED_2_0,
        "speed" to CommandButton.ICON_PLAYBACK_SPEED,
        "previous-chapter" to CommandButton.ICON_PREVIOUS,
        "next-chapter" to CommandButton.ICON_NEXT,
        "bookmark" to CommandButton.ICON_BOOKMARK_UNFILLED,
    )

private const val EXACT_SEEKING = "x-soundfold-exact-seeking"

// The library round-trips this map as metadata without applying it to HTTP requests.
private fun Track.playbackValue(name: String) = request?.headers?.get(name)

@OptIn(UnstableApi::class)
private class SoundfoldPlaybackExtension(
    private val dispatch: (String) -> Unit,
) : PlaybackExtension {
    /** Set by TypeScript, whatever plays. */
    @Volatile var extraButtons: List<ExtraButton> = emptyList()
    val sleep = SleepBoundary()

    override fun onPlayerChanged(player: ExoPlayer?) = sleep.attach(player)

    override fun renderers(context: Context) = SoundfoldRenderers(context)

    @Suppress("DEPRECATION") // One seekable timeline with known lengths for each child.
    override fun mediaSource(item: MediaItem, track: Track, factory: MediaSource.Factory): MediaSource? {
        val parts = JSONArray(track.playbackValue("x-soundfold-book-parts") ?: return null)
        val exactly = track.playbackValue(EXACT_SEEKING)?.let { TrackRequest(null, mapOf(EXACT_SEEKING to it), null) }
        val book = ConcatenatingMediaSource2.Builder().setMediaItem(item)
        for (index in 0 until parts.length()) {
            val part = parts.getJSONObject(index)
            val src = part.getString("src")
            val child =
                item
                    .buildUpon()
                    .setUri(src)
                    .setTag(track.copy(src = src, request = exactly))
                    .build()
            book.add(factory.createMediaSource(child), part.getLong("durationMs"))
        }
        return book.build()
    }

    override fun extractors(track: Track) = ExactMp3Seeking.takeIf { track.playbackValue(EXACT_SEEKING) != null }

    override fun buttons(track: Track?): List<CommandButton> {
        if (track == null) return emptyList()
        return extraButtons.map { button(icons.getValue(it.icon), it.label, it.action) }
    }

    private fun button(
        icon: Int,
        label: String,
        action: String,
    ) = CommandButton
        .Builder(icon)
        .setDisplayName(label)
        .setSessionCommand(SessionCommand(action, Bundle()))
        .setSlots(CommandButton.SLOT_OVERFLOW)
        .build()

    override fun onCommand(
        context: Context,
        action: String,
    ): Boolean {
        dispatch(action)
        return true
    }
}

@OptIn(UnstableApi::class)
private class SoundfoldRenderers(
    context: Context,
) : DefaultRenderersFactory(context) {
    override fun buildAudioSink(
        context: Context,
        enableFloatOutput: Boolean,
        enableAudioOutputPlaybackParams: Boolean,
    ): AudioSink =
        DefaultAudioSink
            .Builder(context)
            .setEnableAudioOutputPlaybackParameters(enableAudioOutputPlaybackParams)
            .setAudioProcessors(arrayOf(ReplayGainProcessor()))
            .build()
}

@OptIn(UnstableApi::class)
private class ReplayGainProcessor : BaseAudioProcessor() {
    private var gain = 1.0

    override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat =
        if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT) inputAudioFormat else AudioProcessor.AudioFormat.NOT_SET

    // Media3 drains the previous audio before flushing with the new file's metadata.
    override fun onFlush(streamMetadata: AudioProcessor.StreamMetadata) {
        val timeline = streamMetadata.timeline
        val period = streamMetadata.periodUid?.let(timeline::getIndexOfPeriod) ?: C.INDEX_UNSET
        val track =
            if (period == C.INDEX_UNSET) {
                null
            } else {
                val window = timeline.getPeriod(period, Timeline.Period()).windowIndex
                timeline
                    .getWindow(window, Timeline.Window())
                    .mediaItem.localConfiguration
                    ?.tag as? Track
            }
        val db = track?.playbackValue("x-soundfold-gain-db")?.toDoubleOrNull() ?: 0.0
        gain = 10.0.pow(db / 20.0).takeIf { it.isFinite() } ?: 1.0
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        if (!inputBuffer.hasRemaining()) return
        val output = replaceOutputBuffer(inputBuffer.remaining())
        if (gain == 1.0) {
            output.put(inputBuffer)
        } else {
            while (inputBuffer.hasRemaining()) {
                val sample = (inputBuffer.short * gain).roundToInt()
                output.putShort(sample.coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort())
            }
        }
        output.flip()
    }
}
