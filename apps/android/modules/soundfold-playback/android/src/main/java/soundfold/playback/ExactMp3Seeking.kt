package soundfold.playback

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.ForwardingExtractor
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.mp3.Mp3Extractor

/** Where the table's header can be in the first frame, for MPEG 1 and 2 with one channel or two. */
private val headerPlaces = intArrayOf(36, 21, 13)

/** Its name, what it contains, and the numbers of frames and bytes. */
private const val HEADER_BYTES = 16
private const val PLACES_BYTES = 100
private const val HAS_FRAMES_BYTES_AND_PLACES = 7
private const val HAS_PLACES = 4

/**
 * An MP3 with a variable bitrate can start with a table of 100 rough places, which can be more than a
 * minute off in a long Book. Media3 only counts the frames, which is exact, in a file without them. So this
 * hides the places from it, and keeps the rest of the table, which has the length.
 */
@OptIn(UnstableApi::class)
internal object ExactMp3Seeking : ExtractorsFactory {
    private val standard =
        DefaultExtractorsFactory()
            .setConstantBitrateSeekingEnabled(true)
            .setMp3ExtractorFlags(Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING)

    override fun createExtractors() = exact(standard.createExtractors())

    override fun createExtractors(
        uri: Uri,
        responseHeaders: Map<String, List<String>>,
    ) = exact(standard.createExtractors(uri, responseHeaders))

    private fun exact(extractors: Array<Extractor>) =
        Array(extractors.size) {
            val one = extractors[it]
            if (one.underlyingImplementation is Mp3Extractor) WithoutPlaces(one) else one
        }
}

@OptIn(UnstableApi::class)
private class WithoutPlaces(
    mp3: Extractor,
) : ForwardingExtractor(mp3) {
    override fun read(
        input: ExtractorInput,
        seekPosition: PositionHolder,
    ) = super.read(Input(input), seekPosition)

    private class Input(
        private val whole: ExtractorInput,
    ) : ExtractorInput by whole {
        // Media3 reads the whole first frame at once with this.
        override fun peekFully(
            target: ByteArray,
            offset: Int,
            length: Int,
        ) {
            whole.peekFully(target, offset, length)
            if (offset == 0) hidePlaces(target, length)
        }
    }
}

private fun hidePlaces(
    frame: ByteArray,
    length: Int,
) {
    val header =
        headerPlaces.firstOrNull {
            length >= it + HEADER_BYTES + PLACES_BYTES && String(frame, it, 4, Charsets.ISO_8859_1) == "Xing"
        } ?: return
    val contents = header + 7
    if (frame[contents].toInt() and HAS_FRAMES_BYTES_AND_PLACES != HAS_FRAMES_BYTES_AND_PLACES) return
    frame[contents] = (frame[contents].toInt() and HAS_PLACES.inv()).toByte()
    // What follows them tells how much silence to cut, and is looked for in their place then.
    val places = header + HEADER_BYTES
    frame.copyInto(frame, places, places + PLACES_BYTES, length)
}
