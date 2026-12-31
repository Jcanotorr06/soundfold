package soundfold.playback

import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.PlayerMessage

/** Applies the boundary chosen by TypeScript on Media3's application thread. */
@OptIn(UnstableApi::class)
internal class SleepBoundary : Player.Listener {
    private data class Stop(
        val mediaId: String,
        val positionMs: Long?,
        val token: Int,
    )

    private var player: ExoPlayer? = null
    private var stop: Stop? = null
    private var message: PlayerMessage? = null

    @Volatile
    var fired: Int? = null
        private set

    fun attach(next: ExoPlayer?) {
        message?.cancel()
        message = null
        player?.removeListener(this)
        player?.setPauseAtEndOfMediaItems(false)
        player = next
        next?.addListener(this)
        apply()
    }

    fun arm(
        mediaId: String?,
        positionMs: Double?,
        token: Int,
    ) {
        stop = mediaId?.let { Stop(it, positionMs?.toLong(), token) }
        fired = null
        message?.cancel()
        message = null
        apply()
    }

    override fun onTimelineChanged(
        timeline: Timeline,
        reason: Int,
    ) = apply()

    override fun onMediaItemTransition(
        mediaItem: MediaItem?,
        reason: Int,
    ) = apply()

    override fun onPlayWhenReadyChanged(
        playWhenReady: Boolean,
        reason: Int,
    ) {
        val chosen = stop ?: return
        if (
            !playWhenReady &&
            reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM &&
            player?.currentMediaItem?.mediaId == chosen.mediaId
        ) {
            reached(chosen)
        }
    }

    private fun apply() {
        val current = player ?: return
        val chosen = stop?.takeIf { current.currentMediaItem?.mediaId == it.mediaId }
        // Media3 holds the outgoing item until the listener presses Play again.
        current.setPauseAtEndOfMediaItems(chosen != null && chosen.positionMs == null)
        val position = chosen?.positionMs ?: return
        if (message != null) return
        message =
            current
                .createMessage { _, _ ->
                    if (stop === chosen && current.playWhenReady && current.currentMediaItem?.mediaId == chosen.mediaId) {
                        reached(chosen)
                        current.pause()
                        current.seekTo(position)
                    } else {
                        message = null
                    }
                }.setLooper(current.applicationLooper)
                .setPosition(current.currentMediaItemIndex, position)
                .send()
    }

    private fun reached(chosen: Stop) {
        fired = chosen.token
        stop = null
        message = null
        player?.setPauseAtEndOfMediaItems(false)
    }
}
