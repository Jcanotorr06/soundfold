package soundfold.downloads

import android.app.ForegroundServiceStartNotAllowedException
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PersistableBundle
import android.os.PowerManager
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

// High numbers, because WorkManager and Expo count theirs up from 0.
private const val USER_INITIATED = 1_358_000_001
private const val ORDINARY = 1_358_000_002
private const val NOTIFICATION = 1_358_000_003
private const val CHANNEL = "downloads"
private const val PROGRESS_STEPS = 1000

/** The shortest that Android takes. It grows by this much each time that the job is stopped. */
private const val BACKOFF_MILLIS = 10_000L

/** Long enough to move from one access point to the next. */
private const val NETWORK_GRACE_MILLIS = 60_000L

/** Longer than a silent server gets, and than it takes to ask for the next file. */
private const val AWAKE_MILLIS = 120_000L

/** What is left to move, and how the notification says it. */
internal class Work : Record {
    @Field var finished: Int = 0

    @Field var total: Int = 0

    @Field var overCellular: Boolean = false

    @Field var title: String = ""

    /** What Android's settings call this kind of notification. */
    @Field var channelName: String = ""

    /** Kept with the job, so that the notification is there before the app has started again. */
    fun toExtras() =
        PersistableBundle().also {
            it.putInt("finished", finished)
            it.putInt("total", total)
            it.putBoolean("overCellular", overCellular)
            it.putString("title", title)
            it.putString("channelName", channelName)
        }

    companion object {
        fun from(extras: PersistableBundle) =
            Work().apply {
                finished = extras.getInt("finished")
                total = extras.getInt("total")
                overCellular = extras.getBoolean("overCellular")
                title = extras.getString("title", "")
                channelName = extras.getString("channelName", "")
            }
    }
}

/**
 * Asks Android to let the app run, in the best way that it allows at that moment. Used on the main thread only, apart from
 * [isNetworkAllowed].
 *
 * - From Android 14, while the app is open: a user-initiated job, which may run for hours.
 * - Before, while the app is open: a foreground service, with an ordinary job that starts the app again.
 * - While the app is closed: an ordinary job, which Android stops after about ten minutes and starts again later.
 */
internal object KeepRunning {
    private val main = Handler(Looper.getMainLooper())
    private val jobs = mutableMapOf<JobParameters, DownloadJob>()
    private var service: DownloadService? = null

    @Volatile private var work: Work? = null

    /** What was there before everything was stopped. Null until then. */
    private var stopped: Work? = null

    /** Whether the service has a network that it may use. */
    private var hasNetwork = true
    private var headless: Pair<HeadlessJsTaskContext, Int>? = null

    /** Tells TypeScript that Android lets the app run. */
    var onRunning: (() -> Unit)? = null

    val isRunning get() = jobs.isNotEmpty() || service != null

    fun keep(
        context: Context,
        next: Work,
    ) {
        work = next
        stopped = null
        val scheduler = context.getSystemService(JobScheduler::class.java)
        val scheduled = scheduler.allPendingJobs.filter { it.extras.getBoolean("overCellular") == next.overCellular }
        if (scheduled.none { it.id == USER_INITIATED }) {
            if (Build.VERSION.SDK_INT >= 34 && schedule(context, scheduler, next, isUserInitiated = true)) {
                scheduler.cancel(ORDINARY)
            } else if (scheduled.none { it.id == ORDINARY }) {
                scheduler.cancel(USER_INITIATED)
                schedule(context, scheduler, next, isUserInitiated = false)
            }
        }
        // The setting for cellular can have changed.
        networkChanged(networkOf(context))
        // Without a network, the job starts it later.
        if (Build.VERSION.SDK_INT < 34 && service == null && isNetworkAllowed(context)) DownloadService.start(context)
        showProgress(context)
    }

    fun stop(context: Context) {
        stopped = work ?: stopped
        work = null
        val scheduler = context.getSystemService(JobScheduler::class.java)
        for ((parameters, job) in jobs) job.jobFinished(parameters, false)
        jobs.clear()
        scheduler.cancel(USER_INITIATED)
        scheduler.cancel(ORDINARY)
        stopService()
        context.getSystemService(NotificationManager::class.java).cancel(NOTIFICATION)
        letSleep()
    }

    private fun schedule(
        context: Context,
        scheduler: JobScheduler,
        work: Work,
        isUserInitiated: Boolean,
    ): Boolean {
        val id = if (isUserInitiated) USER_INITIATED else ORDINARY
        val job =
            JobInfo
                .Builder(id, ComponentName(context, DownloadJob::class.java))
                .setRequiredNetworkType(if (work.overCellular) JobInfo.NETWORK_TYPE_ANY else JobInfo.NETWORK_TYPE_UNMETERED)
                .setBackoffCriteria(BACKOFF_MILLIS, JobInfo.BACKOFF_POLICY_LINEAR)
                .setExtras(work.toExtras())
                .setPersisted(true)
        if (isUserInitiated && Build.VERSION.SDK_INT >= 34) job.setUserInitiated(true)
        // Android refuses a user-initiated job while the app is closed.
        return scheduler.schedule(job.build()) == JobScheduler.RESULT_SUCCESS
    }

    fun jobStarted(
        job: DownloadJob,
        parameters: JobParameters,
    ): Boolean {
        // Android was already starting it when everything was stopped.
        if (stopped != null) return false
        jobs[parameters] = job
        val current = work ?: Work.from(parameters.extras)
        work = current
        if (Build.VERSION.SDK_INT >= 34) {
            if (parameters.isUserInitiatedJob) {
                job.setNotification(parameters, NOTIFICATION, notification(job, current), JobService.JOB_END_NOTIFICATION_POLICY_REMOVE)
            }
        } else if (service == null) {
            DownloadService.start(job)
        }
        wake(job)
        return true
    }

    /** Android ends it. It starts the job again by itself, once the network is there. */
    fun jobStopped(
        job: DownloadJob,
        parameters: JobParameters,
    ): Boolean {
        jobs.keys.removeAll { it.jobId == parameters.jobId }
        if (!isNetworkAllowed(job)) Transfers.cancelAll()
        if (!isRunning) letSleep()
        return work != null
    }

    fun serviceStarted(started: DownloadService): Boolean {
        val scheduler = started.getSystemService(JobScheduler::class.java)
        work = work ?: scheduler.getPendingJob(ORDINARY)?.let { Work.from(it.extras) }
        // Android ends the app when a service that it was asked to start shows no notification, even if the service
        // was stopped before it began.
        val shown = work ?: stopped ?: return false
        try {
            started.startForeground(NOTIFICATION, notification(started, shown), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } catch (error: IllegalStateException) {
            if (Build.VERSION.SDK_INT >= 31 && error is ForegroundServiceStartNotAllowedException) return false
            throw error
        }
        if (work == null) {
            started.stopForeground(Service.STOP_FOREGROUND_REMOVE)
            return false
        }
        service = started
        hasNetwork = true
        networkChanged(networkOf(started))
        wake(started)
        return true
    }

    fun serviceStopped(ended: DownloadService) {
        if (service === ended) stopService()
    }

    private fun stopService() {
        main.removeCallbacks(stopWithoutNetwork)
        service?.stopSelf()
        service = null
        if (!isRunning) letSleep()
    }

    fun progressed(context: Context) =
        main.post {
            service?.stayAwake()
            showProgress(context)
        }

    /** A job notices this by itself. A service would go on without a network, and say that it is Downloading. */
    fun networkChanged(network: NetworkCapabilities?) {
        if (service == null || isAllowed(network) == hasNetwork) return
        hasNetwork = !hasNetwork
        if (hasNetwork) {
            main.removeCallbacks(stopWithoutNetwork)
            onRunning?.invoke()
        } else {
            Transfers.cancelAll()
            main.postDelayed(stopWithoutNetwork, NETWORK_GRACE_MILLIS)
        }
    }

    private val stopWithoutNetwork = Runnable { stopService() }

    private fun showProgress(context: Context) {
        // An ordinary job has no notification, because the listener didn't start it just now.
        val isShown =
            service != null || (Build.VERSION.SDK_INT >= 34 && jobs.keys.any { it.isUserInitiatedJob })
        val current = work
        if (isShown && current != null) {
            context.getSystemService(NotificationManager::class.java).notify(NOTIFICATION, notification(context, current))
        }
    }

    private fun notification(
        context: Context,
        current: Work,
    ): Notification {
        context
            .getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, current.channelName, NotificationManager.IMPORTANCE_LOW))
        val open =
            PendingIntent.getActivity(
                context,
                0,
                context.packageManager.getLaunchIntentForPackage(context.packageName),
                PendingIntent.FLAG_IMMUTABLE,
            )
        val progress = (current.finished + Transfers.partsUnderWay()) * PROGRESS_STEPS
        return Notification
            .Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(current.title)
            .setContentIntent(open)
            .setProgress(current.total * PROGRESS_STEPS, progress.toInt(), false)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .build()
    }

    fun isNetworkAllowed(context: Context) = isAllowed(networkOf(context))

    private fun isAllowed(network: NetworkCapabilities?) =
        network != null &&
            (work?.overCellular == true || network.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED))

    private fun networkOf(context: Context): NetworkCapabilities? {
        val manager = context.getSystemService(ConnectivityManager::class.java)
        return manager.getNetworkCapabilities(manager.activeNetwork)
    }

    /** Starts the app's TypeScript if it isn't there, and keeps its timers going without a screen. */
    private fun wake(context: Context) {
        val host = checkNotNull((context.applicationContext as ReactApplication).reactHost)
        val react = host.currentReactContext
        if (react != null) return begin(react)
        host.addReactInstanceEventListener(
            object : ReactInstanceEventListener {
                override fun onReactContextInitialized(context: ReactContext) {
                    host.removeReactInstanceEventListener(this)
                    main.post { if (isRunning) begin(context) }
                }
            },
        )
        host.start()
    }

    private fun begin(react: ReactContext) {
        if (headless == null) {
            val tasks = HeadlessJsTaskContext.getInstance(react)
            // No time limit, and also allowed while the app is open.
            headless = tasks to tasks.startTask(HeadlessJsTaskConfig("SoundfoldDownloads", Arguments.createMap(), 0, true))
        }
        onRunning?.invoke()
    }

    private fun letSleep() {
        headless?.let { (tasks, id) -> tasks.finishTask(id) }
        headless = null
    }
}

internal class DownloadJob : JobService() {
    override fun onStartJob(parameters: JobParameters) = KeepRunning.jobStarted(this, parameters)

    override fun onStopJob(parameters: JobParameters) = KeepRunning.jobStopped(this, parameters)
}

/** Before Android 14, this is what keeps the phone awake for a long transfer. */
internal class DownloadService : Service() {
    private val awake by lazy {
        getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "soundfold:downloads")
            .apply { setReferenceCounted(false) }
    }
    private val network =
        object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(
                network: Network,
                capabilities: NetworkCapabilities,
            ) = KeepRunning.networkChanged(capabilities)

            override fun onLost(network: Network) = KeepRunning.networkChanged(null)
        }

    override fun onCreate() {
        val main = Handler(Looper.getMainLooper())
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network, main)
    }

    fun stayAwake() = awake.acquire(AWAKE_MILLIS)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(
        intent: Intent?,
        flags: Int,
        startId: Int,
    ): Int {
        if (!KeepRunning.serviceStarted(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        stayAwake()
        return START_STICKY
    }

    override fun onDestroy() {
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network)
        awake.release()
        KeepRunning.serviceStopped(this)
    }

    companion object {
        fun start(context: Context) {
            try {
                context.startForegroundService(Intent(context, DownloadService::class.java))
            } catch (error: IllegalStateException) {
                // From Android 12, only while the app is open. The ordinary job then does it alone.
                if (Build.VERSION.SDK_INT < 31 || error !is ForegroundServiceStartNotAllowedException) throw error
            }
        }
    }
}
