package soundfold.downloads

import android.net.Uri
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private val noAllowedNetwork = mapOf("result" to "no-allowed-network")

class SoundfoldDownloadsModule : Module() {
    private val context get() = checkNotNull(appContext.reactContext).applicationContext
    private val files by lazy { DownloadFiles(context) }
    private val tellRunning = { sendEvent("onRunning", emptyMap<String, Any>()) }

    override fun definition() =
        ModuleDefinition {
            Name("SoundfoldDownloads")
            Events("onProgress", "onRunning")
            OnCreate { Handler(Looper.getMainLooper()).post { KeepRunning.onRunning = tellRunning } }
            OnDestroy {
                Handler(Looper.getMainLooper()).post {
                    if (KeepRunning.onRunning === tellRunning) KeepRunning.onRunning = null
                }
            }
            // Returns whether Android already lets the app run.
            AsyncFunction("keepRunning") { work: Work ->
                KeepRunning.keep(context, work)
                KeepRunning.isRunning
            }.runOnQueue(Queues.MAIN)
            AsyncFunction("stopRunning") { KeepRunning.stop(context) }.runOnQueue(Queues.MAIN)
            AsyncFunction("transfer") Coroutine { attempt: Int, key: String, url: String, headers: Map<String, String> ->
                withContext(Dispatchers.IO) {
                    // Playback can keep this going after the job has ended.
                    if (!KeepRunning.isNetworkAllowed(context)) return@withContext noAllowedNetwork
                    val result =
                        Transfers.move(files, attempt, key, url, headers) { received, total ->
                            sendEvent("onProgress", mapOf("key" to key, "receivedBytes" to received, "totalBytes" to total))
                            KeepRunning.progressed(context)
                        }
                    val isLost = result["result"] == "connection"
                    if (isLost && !KeepRunning.isNetworkAllowed(context)) noAllowedNetwork else result
                }
            }
            Function("cancel") { attempt: Int -> Transfers.cancel(attempt) }
            AsyncFunction("remove") { key: String -> files.remove(key) }
            AsyncFunction("spaceUsed") { files.bytes().toDouble() }
            Function("address") { key: String -> Uri.fromFile(files.finished(key)).toString() }
        }
}
