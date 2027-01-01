package soundfold.downloads

import android.content.Context
import android.net.Uri
import android.system.ErrnoException
import android.system.OsConstants
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/** Without data for this long, the connection counts as lost. */
private const val SILENCE_SECONDS = 60L
private const val PROGRESS_MILLIS = 1000L

/** The files on the phone. Android's backup leaves this folder out. */
internal class DownloadFiles(
    context: Context,
) {
    private val folder = File(context.noBackupFilesDir, "downloads").apply { mkdirs() }

    fun finished(key: String) = File(folder, "${Uri.encode(key)}.audio")

    fun partial(key: String) = File(folder, "${Uri.encode(key)}.part")

    /** Says which version of the server's file the partial one is from. */
    fun version(key: String) = File(folder, "${Uri.encode(key)}.version")

    fun remove(key: String) = listOf(finished(key), partial(key), version(key)).forEach { it.delete() }

    fun bytes() = folder.listFiles().orEmpty().sumOf { if (it.extension == "version") 0 else it.length() }
}

/** Moves files. What to do about a failure is decided in TypeScript. */
internal object Transfers {
    private val client =
        OkHttpClient
            .Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(SILENCE_SECONDS, TimeUnit.SECONDS)
            .build()
    private val calls = ConcurrentHashMap<Int, Call>()

    /** Attempts that were stopped before they began. */
    private val stopped = ConcurrentHashMap.newKeySet<Int>()
    private val parts = ConcurrentHashMap<String, Double>()
    private val locks = ConcurrentHashMap<String, Any>()

    /** How much of the files under way has arrived, where 1.5 is one and a half files. */
    fun partsUnderWay() = parts.values.sum()

    fun cancel(attempt: Int) {
        stopped.add(attempt)
        calls[attempt]?.cancel()
    }

    fun cancelAll() = calls.values.forEach { it.cancel() }

    /** Returns what TypeScript needs to know. Never an exception, because those can hold the address. */
    fun move(
        files: DownloadFiles,
        attempt: Int,
        key: String,
        url: String,
        headers: Map<String, String>,
        onProgress: (received: Long, total: Long?) -> Unit,
    ): Map<String, Any?> =
        // Two attempts at one file would write over each other.
        synchronized(locks.getOrPut(key) { Any() }) { moveAlone(files, attempt, key, url, headers, onProgress) }

    private fun moveAlone(
        files: DownloadFiles,
        attempt: Int,
        key: String,
        url: String,
        headers: Map<String, String>,
        onProgress: (received: Long, total: Long?) -> Unit,
    ): Map<String, Any?> {
        if (files.finished(key).exists()) return mapOf("result" to "finished")
        val request =
            try {
                Request
                    .Builder()
                    .url(url)
                    .header("Accept-Encoding", "identity")
                    .header("Cache-Control", "no-store")
                    .apply { headers.forEach { (name, value) -> header(name, value) } }
            } catch (_: IllegalArgumentException) {
                // The address or a header can't be sent.
                return mapOf("result" to "unavailable")
            }
        try {
            val partial = files.partial(key)
            val version = files.version(key).takeIf { it.exists() }?.readText()
            // Without a version, the server could have another file by now.
            if (version == null) partial.delete()
            val kept = partial.length()
            if (version != null && kept > 0) request.header("Range", "bytes=$kept-").header("If-Range", version)
            val call = client.newCall(request.build())
            calls[attempt] = call
            if (attempt in stopped) call.cancel()
            try {
                return call.execute().use { save(it, files, key, kept, version, onProgress) }
            } finally {
                calls.remove(attempt)
                stopped.remove(attempt)
                parts.remove(key)
            }
        } catch (error: IOException) {
            val isFull = generateSequence<Throwable>(error) { it.cause }.any { it.isNoSpace() }
            return mapOf("result" to if (isFull) "space" else "connection")
        }
    }

    private fun save(
        reply: Response,
        files: DownloadFiles,
        key: String,
        kept: Long,
        version: String?,
        onProgress: (received: Long, total: Long?) -> Unit,
    ): Map<String, Any?> {
        val partial = files.partial(key)
        val type = reply.header("Content-Type")
        // audioReplyFailure in the core says what such a reply means.
        val isDocument = type != null && Regex("json|xml|^text/").containsMatchIn(type)
        if (isDocument || (reply.code != 200 && reply.code != 206)) {
            // The server has less than what was kept, so begin again next time.
            if (reply.code == 416) files.remove(key)
            return mapOf("result" to if (reply.code == 416) "connection" else "reply", "status" to reply.code, "contentType" to type)
        }
        val isRest = reply.code == 206
        val newVersion = versionOf(reply)
        if (isRest && (reply.header("Content-Range")?.startsWith("bytes $kept-") != true || newVersion != version)) {
            files.remove(key)
            return mapOf("result" to "connection")
        }
        if (!isRest) {
            partial.delete()
            files.version(key).apply { if (newVersion == null) delete() else writeText(newVersion) }
        }
        val body = reply.body ?: return mapOf("result" to "connection")
        val begin = if (isRest) kept else 0
        val length = body.contentLength().takeIf { it >= 0 }
        if (length != null && length > partial.parentFile!!.usableSpace) return mapOf("result" to "space")
        val total = length?.let { begin + it }
        var received = begin
        var reportAt = 0L
        FileOutputStream(partial, isRest).use { file ->
            val buffer = ByteArray(64 * 1024)
            val input = body.byteStream()
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                file.write(buffer, 0, count)
                received += count
                if (System.nanoTime() / 1_000_000 < reportAt) continue
                reportAt = System.nanoTime() / 1_000_000 + PROGRESS_MILLIS
                if (total != null) parts[key] = received.toDouble() / total
                onProgress(received, total)
            }
            // A file only counts as finished once it has reached the disk.
            file.fd.sync()
        }
        if (!partial.renameTo(files.finished(key))) return mapOf("result" to "unavailable")
        files.version(key).delete()
        onProgress(received, received)
        return mapOf("result" to "finished")
    }

    /** What If-Range accepts: a strong ETag, or else the date. */
    private fun versionOf(reply: Response) = reply.header("ETag")?.takeIf { it.startsWith("\"") } ?: reply.header("Last-Modified")

    private fun Throwable.isNoSpace() = this is ErrnoException && errno == OsConstants.ENOSPC
}
