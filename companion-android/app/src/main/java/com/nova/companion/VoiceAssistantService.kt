package com.nova.companion

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.Locale
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** User-started foreground microphone session. Wake phrase detection is provided by
 * Android's configured speech-recognition service; it is not an offline hotword engine. */
class VoiceAssistantService : Service(), TextToSpeech.OnInitListener {
    private val handler = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var active = false
    private var busy = false
    private var awaitingCommand = false
    private var caption = ""
    private var wakeLock: PowerManager.WakeLock? = null
    private val prefs by lazy { getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE) }

    override fun onCreate() {
        super.onCreate()
        createChannel()
        tts = TextToSpeech(this, this)
        if (SpeechRecognizer.isRecognitionAvailable(this)) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this).also { sr ->
                sr.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) { updateNotification(if (awaitingCommand) "NOVA is listening for your request" else "Say Hey NOVA to speak") }
                    override fun onBeginningOfSpeech() { }
                    override fun onRmsChanged(rmsdB: Float) { }
                    override fun onBufferReceived(buffer: ByteArray?) { }
                    override fun onEndOfSpeech() { }
                    override fun onError(error: Int) { if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) awaitingCommand = false; if (active && !busy) handler.postDelayed({ listen() }, if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) 900L else 500L) }
                    override fun onResults(results: Bundle?) {
                        if (!active || busy) return
                        val words = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
                        if (words.isBlank()) { listen(); return }
                        if (words.equals("stop listening", true) || words.equals("stop NOVA", true) || words.equals("goodbye NOVA", true)) {
                            stopSelf(); return
                        }
                        var command = words
                        if (!awaitingCommand) {
                            if (!containsWakePhrase(words)) { listen(); return }
                            // "Hey NOVA, remind me..." in one breath: keep what follows the wake phrase.
                            command = words.replace(Regex("^.*?\\bnova\\b[\\s,.:!]*", RegexOption.IGNORE_CASE), "")
                            if (command.isBlank()) {
                                awaitingCommand = true
                                updateNotification("NOVA activated · listening for your request")
                                handler.postDelayed({ listen() }, 250)
                                return
                            }
                        }
                        awaitingCommand = false
                        busy = true
                        updateNotification("NOVA is thinking…")
                        Thread { sendToNova(command) }.start()
                    }
                    override fun onPartialResults(partialResults: Bundle?) { }
                    override fun onEvent(eventType: Int, params: Bundle?) { }
                })
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) { stopSelf(); return START_NOT_STICKY }
        if (intent?.action == ACTION_INTERRUPT) {
            if (tts?.isSpeaking == true) { tts?.stop(); finishTurn(true) }
            return START_NOT_STICKY
        }
        if (prefs.getString("api_secret", null).isNullOrBlank()) { stopSelf(); return START_NOT_STICKY }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) { stopSelf(); return START_NOT_STICKY }
        if (!active) {
            active = true
            val notification = buildNotification("Starting NOVA voice assistant…")
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            else startForeground(NOTIFICATION_ID, notification)
            acquireWakeLock()
            listen()
            handler.post(reminderPoll)
        }
        return START_NOT_STICKY
    }

    private val reminderPoll = object : Runnable {
        override fun run() {
            if (!active) return
            Thread { checkReminders() }.start()
            handler.postDelayed(this, 60_000L)
        }
    }

    // Shows each due reminder once. Runs only while the voice session is on.
    private fun checkReminders() {
        var connection: HttpURLConnection? = null
        try {
            val base = prefs.getString("api_base", "https://nova-atgo.onrender.com")!!.trimEnd('/')
            val token = decryptSecret(prefs.getString("api_secret", null) ?: return)
            connection = (URL("$base/api/reminders/due").openConnection() as HttpURLConnection).apply {
                connectTimeout = 20000; readTimeout = 30000
                setRequestProperty("Authorization", "Bearer $token")
            }
            if (connection.responseCode != 200) return
            val due = org.json.JSONArray(connection.inputStream.bufferedReader().use { it.readText() })
            val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel("nova_reminders", "NOVA reminders", NotificationManager.IMPORTANCE_HIGH))
            for (i in 0 until due.length()) {
                val item = due.getJSONObject(i)
                val key = "reminded_" + item.getString("id") + "_" + item.getString("dueAt")
                if (prefs.getBoolean(key, false)) continue
                val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, "nova_reminders") else Notification.Builder(this)
                manager.notify(key.hashCode(), builder.setSmallIcon(android.R.drawable.ic_popup_reminder)
                    .setContentTitle("NOVA reminder").setContentText(item.getString("title")).setAutoCancel(true).build())
                prefs.edit().putBoolean(key, true).apply()
            }
        } catch (_: Exception) { // retried on the next poll
        } finally { connection?.disconnect() }
    }

    private fun containsWakePhrase(text: String): Boolean {
        val normalized = text.lowercase(Locale.ROOT).replace(Regex("[^a-z0-9 ]"), " ").replace(Regex("\\s+"), " ").trim()
        return normalized.contains("hey nova") || normalized == "nova" || normalized.startsWith("okay nova") || normalized.startsWith("ok nova")
    }

    private fun listen() {
        if (!active || busy) return
        try {
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-KE")
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "en-KE")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
            recognizer?.startListening(intent)
        } catch (_: Exception) { handler.postDelayed({ listen() }, 1000) }
    }

    private fun sendToNova(message: String) {
        var connection: HttpURLConnection? = null
        try {
            val base = prefs.getString("api_base", "https://nova-atgo.onrender.com")!!.trimEnd('/')
            val token = decryptSecret(prefs.getString("api_secret", null) ?: error("No API key saved"))
            connection = (URL("$base/api/chat").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"; connectTimeout = 20000; readTimeout = 60000; doOutput = true
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
            val payload = JSONObject().put("message", message)
            prefs.getString("conversation_id", null)?.let { payload.put("conversationId", it) }
            connection.outputStream.use { it.write(payload.toString().toByteArray(StandardCharsets.UTF_8)) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val body = stream.bufferedReader().use { it.readText() }
            if (code !in 200..299) throw IllegalStateException(JSONObject(body).optString("error", "NOVA request failed ($code)"))
            val json = JSONObject(body)
            val reply = json.optString("reply", "I couldn't form a reply.")
            json.optString("conversationId").takeIf { it.isNotBlank() }?.let { prefs.edit().putString("conversation_id", it).apply() }
            handler.post {
                caption = reply
                updateNotification(reply)
                if (ttsReady && tts != null) tts?.speak(reply, TextToSpeech.QUEUE_FLUSH, null, UTTERANCE_REPLY)
                else finishTurn(true)
            }
        } catch (e: Exception) {
            handler.post { updateNotification("NOVA connection error · say Hey NOVA to retry"); finishTurn() }
        } finally { connection?.disconnect() }
    }

    private fun finishTurn(followUp: Boolean = false) {
        busy = false
        awaitingCommand = followUp // one follow-up without the wake phrase
        if (active) handler.postDelayed({ listen() }, 650)
    }

    override fun onInit(status: Int) {
        ttsReady = status == TextToSpeech.SUCCESS
        if (ttsReady) {
            tts?.language = Locale.getDefault()
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) { }
                override fun onDone(utteranceId: String?) { if (utteranceId == UTTERANCE_REPLY) handler.post { if (busy) finishTurn(true) } }
                @Deprecated("Deprecated by Android")
                override fun onError(utteranceId: String?) { if (utteranceId == UTTERANCE_REPLY) handler.post { finishTurn() } }
            })
        }
    }

    private fun decryptSecret(value: String): String {
        val all = Base64.decode(value, Base64.NO_WRAP)
        require(all.size > 12) { "Saved key is invalid" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, all.copyOfRange(0, 12)))
        return String(cipher.doFinal(all.copyOfRange(12, all.size)), StandardCharsets.UTF_8)
    }

    private fun secretKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        return store.getKey("nova_companion_api_key", null) as SecretKey
    }

    private fun acquireWakeLock() {
        try {
            wakeLock = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NOVA:VoiceAssistant").apply { setReferenceCounted(false); acquire(4 * 60 * 60 * 1000L) }
        } catch (_: Exception) { }
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL_ID, "NOVA voice assistant", NotificationManager.IMPORTANCE_LOW).apply { description = "Visible status while NOVA's microphone session is active" }
            (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(channel)
        }
    }

    private fun buildNotification(message: String): Notification {
        val stopIntent = PendingIntent.getService(this, 11, Intent(this, VoiceAssistantService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val openIntent = PendingIntent.getActivity(this, 12, Intent(this, MainActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL_ID) else Notification.Builder(this)
        return builder
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("NOVA Voice Assistant")
            .setContentText(message)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .setStyle(Notification.BigTextStyle().bigText(if (caption.isBlank()) message else caption)) // caption of the last reply
            .addAction(Notification.Action.Builder(android.R.drawable.ic_media_next, "Interrupt", PendingIntent.getService(this, 13, Intent(this, VoiceAssistantService::class.java).setAction(ACTION_INTERRUPT), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)).build())
            .addAction(Notification.Action.Builder(android.R.drawable.ic_media_pause, "Stop", stopIntent).build())
            .build()
    }

    private fun updateNotification(message: String) {
        if (active) (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, buildNotification(message))
    }

    override fun onDestroy() {
        active = false
        handler.removeCallbacksAndMessages(null)
        try { recognizer?.cancel(); recognizer?.destroy() } catch (_: Exception) { }
        recognizer = null
        tts?.stop(); tts?.shutdown(); tts = null
        try { if (wakeLock?.isHeld == true) wakeLock?.release() } catch (_: Exception) { }
        wakeLock = null
        (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).cancel(NOTIFICATION_ID)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_STOP = "com.nova.companion.STOP_VOICE_ASSISTANT"
        const val ACTION_INTERRUPT = "com.nova.companion.INTERRUPT"
        private const val CHANNEL_ID = "nova_voice_assistant"
        private const val NOTIFICATION_ID = 7405
        private const val UTTERANCE_REPLY = "nova-service-reply"
    }
}
