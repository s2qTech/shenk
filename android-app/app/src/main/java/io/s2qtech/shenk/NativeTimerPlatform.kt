package io.s2qtech.shenk

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.IBinder
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import androidx.core.app.NotificationCompat
import io.s2qtech.shenk.timer.TimerEngineState
import java.util.Locale
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import io.s2qtech.shenk.timer.GuidanceMode
import io.s2qtech.shenk.timer.RuntimePart
import io.s2qtech.shenk.timer.SpokenCue
import io.s2qtech.shenk.timer.TimerSnapshot
import io.s2qtech.shenk.timer.timerGuidance
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

internal fun requestedOrientationForTimerState(state: TimerEngineState): Int = when (state) {
    TimerEngineState.RUNNING,
    TimerEngineState.PAUSED,
    -> ActivityInfo.SCREEN_ORIENTATION_USER
    else -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
}

class TimerOrientationController(
    private val activity: Activity,
) {
    fun apply(state: TimerEngineState) {
        val orientation = requestedOrientationForTimerState(state)
        if (activity.requestedOrientation != orientation) {
            activity.requestedOrientation = orientation
        }
    }
}

class NativeTimerForegroundService : Service() {
    override fun onCreate() {
        super.onCreate()
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "训练计时", NotificationManager.IMPORTANCE_LOW).apply {
                description = "训练进行时保持计时可靠"
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
                setShowBadge(false)
            },
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val openTimer = Intent(this, MainActivity::class.java)
            .putExtra(MainActivity.EXTRA_OPEN_SPACE, MainActivity.OPEN_SPACE_TRAINING)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val openTimerPendingIntent = PendingIntent.getActivity(
            this,
            NOTIFICATION_ID,
            openTimer,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle("训练计时进行中")
            .setContentText("返回身刻查看当前动作")
            .setContentIntent(openTimerPendingIntent)
            .setOngoing(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build()
        startForeground(NOTIFICATION_ID, notification)
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val CHANNEL_ID = "shenk-native-timer"
        private const val NOTIFICATION_ID = 201

        fun start(context: Context) {
            context.startForegroundService(Intent(context, NativeTimerForegroundService::class.java))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, NativeTimerForegroundService::class.java))
        }
    }
}

/**
 * One application-scoped listener follows the real session even while the training page
 * is off screen. Nothing is queued across a pause, navigation to a new step or a call.
 */
internal class TimerVoice(private val context: Context) {
    private val preferences = context.getSharedPreferences("timer_guidance", Context.MODE_PRIVATE)
    private val selected = MutableStateFlow(GuidanceMode.entries.find { it.name == preferences.getString("mode", null) } ?: GuidanceMode.COACH)
    private val warning = MutableStateFlow<String?>(null)
    val mode = selected.asStateFlow()
    val notice = warning.asStateFlow()
    private val audio = context.getSystemService(AudioManager::class.java)
    private val attributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
    private val main = Handler(Looper.getMainLooper())
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(attributes)
        .setOnAudioFocusChangeListener({ change -> if (change < 0) cancel() }, main)
        .build()
    private var held = false
    private var media: MediaPlayer? = null
    private var generation = 0
    private var speech: TextToSpeech? = null
    private var speechReady = false
    private var pending: (() -> Unit)? = null
    private val lines by lazy {
        context.assets.open("timer-voice/lines.json").bufferedReader().use { org.json.JSONObject(it.readText()) }
    }

    fun observe(snapshots: StateFlow<TimerSnapshot>, scope: CoroutineScope) {
        scope.launch(Dispatchers.Main.immediate) {
            var previous = TimerSnapshot()
            snapshots.collect { now ->
                val before = previous
                previous = now
                if (now.state != before.state || now.currentStepIndex != before.currentStepIndex ||
                    now.request?.sessionId != before.request?.sessionId) {
                    cancel()
                    if (now.state == TimerEngineState.IDLE) {
                        speech?.shutdown()
                        speech = null
                        speechReady = false
                        warning.value = null
                    }
                }
                timerGuidance(before, now, selected.value)?.let { play(it) }
            }
        }
    }

    fun change(value: GuidanceMode) {
        cancel()
        selected.value = value
        preferences.edit().putString("mode", value.name).apply()
        warning.value = null
    }

    fun preview(snapshot: TimerSnapshot) {
        if (snapshot.state != TimerEngineState.PREVIEW) return
        val first = snapshot.steps.firstOrNull { it.part == RuntimePart.ACTION || it.part == RuntimePart.SIDE }
        val id = first?.movementId
        play(when {
            id == null || selected.value == GuidanceMode.OFF -> SpokenCue("sample")
            selected.value == GuidanceMode.SHORT -> SpokenCue("name_" + id)
            else -> SpokenCue("guide_" + id)
        })
    }

    fun cancel() {
        generation++
        pending = null
        media?.release()
        media = null
        speech?.stop()
        if (held) audio.abandonAudioFocusRequest(focus)
        held = false
    }

    private fun acquire(): Boolean {
        held = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        if (!held) warning.value = "暂时无法播放语音，可以跟着屏幕练习。"
        return held
    }

    private fun play(cue: SpokenCue) {
        cancel()
        warning.value = null
        val token = generation
        val started = android.os.SystemClock.elapsedRealtime()
        fun fallback() {
            if (generation != token) return
            media?.release()
            media = null
            val text = runCatching { lines.optString(cue.key) }.getOrNull().orEmpty().ifBlank { cue.fallback }
            if (text.isNotBlank()) localSpeech(text, token, started)
        }
        if (cue.key.isEmpty()) return fallback()
        // Only package-defined identifiers can name an asset.
        if (!Regex("[a-z0-9_]+").matches(cue.key)) return fallback()
        runCatching {
            val player = MediaPlayer()
            media = player
            player.setAudioAttributes(attributes)
            context.assets.openFd("timer-voice/" + cue.key + ".mp3").use { descriptor ->
                player.setDataSource(descriptor.fileDescriptor, descriptor.startOffset, descriptor.length)
            }
            player.setOnPreparedListener {
                if (token == generation) {
                    if (android.os.SystemClock.elapsedRealtime() - started > 1400 || !acquire()) cancel()
                    else runCatching { it.start() }.onFailure { fallback() }
                }
            }
            player.setOnCompletionListener { finished ->
                if (generation == token && media === finished) {
                    cancel()
                    cue.then?.let { play(SpokenCue(it)) }
                }
            }
            player.setOnErrorListener { _, _, _ -> fallback(); true }
            player.prepareAsync()
        }.onFailure { fallback() }
    }

    private fun localSpeech(text: String, token: Int, started: Long) {
        fun failed() {
            if (token == generation) {
                warning.value = "本机中文语音不可用，请看屏幕提示。"
                cancel()
            }
        }
        val speak = {
            if (generation == token) {
                if (android.os.SystemClock.elapsedRealtime() - started > 1800 || !acquire()) cancel()
                else if (speech?.speak(text, TextToSpeech.QUEUE_FLUSH, null, token.toString()) != TextToSpeech.SUCCESS) failed()
            }
        }
        if (speechReady) return speak()
        pending = speak
        if (speech != null) return
        var engine: TextToSpeech? = null
        engine = TextToSpeech(context) { status ->
            main.post {
                val tts = engine ?: return@post
                if (speech !== tts) return@post
                val voice = if (status == TextToSpeech.SUCCESS) tts.voices?.filter {
                    it.locale.language == Locale.CHINESE.language && !it.isNetworkConnectionRequired &&
                        "notInstalled" !in it.features
                }?.maxByOrNull { it.quality + if (it.locale.country == "CN") 1000 else 0 } else null
                if (voice == null || tts.setVoice(voice) != TextToSpeech.SUCCESS) {
                    tts.shutdown()
                    speech = null
                    if (pending != null) {
                        warning.value = "这个动作没有离线录音，请为设备安装中文语音包。"
                        cancel()
                    }
                    return@post
                }
                tts.setAudioAttributes(attributes)
                tts.setSpeechRate(0.96f)
                tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) = Unit
                    override fun onDone(utteranceId: String?) = end(utteranceId, false)
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) = end(utteranceId, true)
                    private fun end(id: String?, error: Boolean) {
                        main.post {
                            if (generation.toString() == id) {
                                cancel()
                                if (error) warning.value = "本机语音播放失败，请看屏幕提示。"
                            }
                        }
                    }
                })
                speechReady = true
                pending.also { pending = null }?.invoke()
            }
        }
        speech = engine
    }
}

class TimerCallMonitor(
    private val context: Context,
    private val onCall: () -> Unit,
) {
    private val telephony = context.getSystemService(TelephonyManager::class.java)
    private var registered = false
    private val callback = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
        override fun onCallStateChanged(state: Int) {
            if (state == TelephonyManager.CALL_STATE_RINGING || state == TelephonyManager.CALL_STATE_OFFHOOK) {
                onCall()
            }
        }
    }

    fun registerIfPermitted(): Boolean {
        if (context.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
            return false
        }
        if (!registered) {
            telephony.registerTelephonyCallback(context.mainExecutor, callback)
            registered = true
        }
        return true
    }

    fun close() {
        if (registered) telephony.unregisterTelephonyCallback(callback)
        registered = false
    }
}
