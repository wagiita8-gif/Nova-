package com.nova.companion

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.RecognitionListener
import android.os.Handler
import android.os.Looper
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.TextToSpeech
import android.text.InputType
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.util.Base64
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONObject
import java.util.Locale

class MainActivity : Activity(), TextToSpeech.OnInitListener {
    private var tts: TextToSpeech? = null
    private lateinit var status: TextView
    private lateinit var transcript: TextView
    private lateinit var apiBase: EditText
    private lateinit var apiKey: EditText
    private var ttsReady = false
    private var recognizer: SpeechRecognizer? = null
    private var handsFree = false
    private var requestInFlight = false
    private val mainHandler = Handler(Looper.getMainLooper())
    private val prefs by lazy { getSharedPreferences(PREFS, MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        tts = TextToSpeech(this, this)
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(32, 36, 32, 32)
            gravity = Gravity.CENTER_HORIZONTAL
        }
        val heading = TextView(this).apply { text = "NOVA Companion"; textSize = 26f }
        val intro = TextView(this).apply {
            text = "Hands-free conversation while this screen is open. NOVA listens after you start a session; the microphone is not always on."
            textSize = 15f
            setPadding(0, 12, 0, 18)
        }
        apiBase = EditText(this).apply {
            hint = "NOVA API URL"
            setSingleLine(true)
            setText(prefs.getString("api_base", "https://nova-atgo.onrender.com"))
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        }
        apiKey = EditText(this).apply {
            hint = "NOVA API key"
            setSingleLine(true)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val save = Button(this).apply {
            text = "Save connection"
            setOnClickListener { saveConnection() }
        }
        val talk = Button(this).apply {
            text = "🎙  Start hands-free conversation"
            textSize = 18f
            setOnClickListener { startVoice() }
        }
        val stop = Button(this).apply {
            text = "Stop listening"
            setOnClickListener { stopHandsFree("Voice session stopped.") }
        }
        transcript = TextView(this).apply { textSize = 15f; setPadding(0, 16, 0, 12) }
        status = TextView(this).apply { textSize = 14f; setPadding(0, 8, 0, 18) }
        val permission = Button(this).apply {
            text = "Open notification access settings"
            setOnClickListener { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        }
        layout.addView(heading); layout.addView(intro); layout.addView(apiBase); layout.addView(apiKey)
        layout.addView(save); layout.addView(talk); layout.addView(stop); layout.addView(transcript); layout.addView(status); layout.addView(permission)
        setContentView(layout)
        status.text = "Connect NOVA to enable voice conversations."
    }

    private fun saveConnection() {
        val base = apiBase.text.toString().trim().trimEnd('/')
        val secret = apiKey.text.toString().trim()
        if (!base.startsWith("https://") && !base.startsWith("http://10.0.2.2")) {
            status.text = "Use a secure HTTPS API URL."
            return
        }
        if (secret.isBlank()) {
            status.text = "Enter your NOVA API key."
            return
        }
        try {
            val encrypted = encryptSecret(secret)
            prefs.edit().putString("api_base", base).putString("api_secret", encrypted).apply()
            apiKey.setText("")
            status.text = "Connection saved securely on this device."
        } catch (e: Exception) {
            status.text = "Could not secure the API key: ${e.message}"
        }
    }

    private fun startVoice() {
        if (prefs.getString("api_secret", null).isNullOrBlank()) {
            status.text = "Save your NOVA API URL and key first."
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            status.text = "Speech recognition is not available on this device."
            return
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_AUDIO)
            return
        }
        handsFree = true
        requestInFlight = false
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this).also { sr ->
                sr.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) { status.text = "Listening… speak naturally. Say ‘stop listening’ to end." }
                    override fun onBeginningOfSpeech() { status.text = "Hearing you…" }
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() { status.text = "Processing what you said…" }
                    override fun onError(error: Int) {
                        if (!handsFree || requestInFlight) return
                        val delay = if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) 450L else 1200L
                        mainHandler.postDelayed({ if (handsFree && !requestInFlight) listenAgain() }, delay)
                    }
                    override fun onResults(results: Bundle?) {
                        if (!handsFree) return
                        val words = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty().trim()
                        if (words.isBlank()) { listenAgain(); return }
                        if (words.equals("stop listening", true) || words.equals("stop NOVA", true)) {
                            stopHandsFree("Voice session stopped by voice command.")
                            return
                        }
                        transcript.text = "You: $words"
                        requestInFlight = true
                        status.text = "NOVA is thinking…"
                        Thread { sendToNova(words) }.start()
                    }
                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
            }
        }
        listenAgain()
    }

    private fun listenAgain() {
        if (!handsFree || requestInFlight) return
        try {
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-KE")
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "en-KE")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
            recognizer?.startListening(intent)
        } catch (_: Exception) {
            status.text = "Couldn't start listening. Tap Start hands-free conversation to retry."
            handsFree = false
        }
    }

    private fun stopHandsFree(message: String) {
        handsFree = false
        requestInFlight = false
        mainHandler.removeCallbacksAndMessages(null)
        try { recognizer?.cancel() } catch (_: Exception) {}
        status.text = message
    }

    private fun sendToNova(message: String) {
        var connection: HttpURLConnection? = null
        try {
            val base = prefs.getString("api_base", "https://nova-atgo.onrender.com")!!.trimEnd('/')
            val token = decryptSecret(prefs.getString("api_secret", null) ?: error("No API key saved"))
            connection = (URL("$base/api/chat").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 20000
                readTimeout = 60000
                doOutput = true
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
            val payload = JSONObject().put("message", message)
            prefs.getString("conversation_id", null)?.let { payload.put("conversationId", it) }
            connection.outputStream.use { it.write(payload.toString().toByteArray(StandardCharsets.UTF_8)) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val response = stream.bufferedReader().use { it.readText() }
            if (code !in 200..299) throw IllegalStateException(JSONObject(response).optString("error", "NOVA request failed ($code)"))
            val json = JSONObject(response)
            val reply = json.optString("reply", "NOVA returned an empty response.")
            json.optString("conversationId").takeIf { it.isNotBlank() }?.let { prefs.edit().putString("conversation_id", it).apply() }
            runOnUiThread {
                transcript.text = "You: $message\n\nNOVA: $reply"
                status.text = if (handsFree) "NOVA replied · preparing to listen again…" else "Connected."
                if (ttsReady) {
                    tts?.speak(reply, TextToSpeech.QUEUE_FLUSH, null, "nova-reply")
                } else {
                    requestInFlight = false
                    if (handsFree) mainHandler.postDelayed({ listenAgain() }, 350)
                }
            }
        } catch (e: Exception) {
            runOnUiThread { status.text = "Voice chat failed: ${e.message}"; requestInFlight = false; if (handsFree) mainHandler.postDelayed({ listenAgain() }, 900) }
        } finally { connection?.disconnect() }
    }

    private fun encryptSecret(value: String): String {
        val key = secretKey()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val encrypted = cipher.doFinal(value.toByteArray(StandardCharsets.UTF_8))
        return Base64.encodeToString(cipher.iv + encrypted, Base64.NO_WRAP)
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
        val alias = "nova_companion_api_key"
        if (store.containsAlias(alias)) return store.getKey(alias, null) as SecretKey
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build())
        return generator.generateKey()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_AUDIO && grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) startVoice()
        else if (requestCode == REQUEST_AUDIO) status.text = "Microphone permission is needed for voice conversations."
    }

    override fun onInit(result: Int) {
        ttsReady = result == TextToSpeech.SUCCESS
        if (ttsReady) {
            tts?.language = Locale.getDefault()
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) {
                    if (utteranceId == "nova-reply") mainHandler.post { requestInFlight = false; if (handsFree) mainHandler.postDelayed({ listenAgain() }, 350) }
                }
                @Deprecated("Deprecated by Android")
                override fun onError(utteranceId: String?) {
                    if (utteranceId == "nova-reply") mainHandler.post { requestInFlight = false; if (handsFree) listenAgain() }
                }
            })
        }
    }

    override fun onPause() {
        // Keep microphone use explicit and visible: voice sessions stop when the app leaves the foreground.
        stopHandsFree("Voice session paused because NOVA left the foreground.")
        super.onPause()
    }

    override fun onDestroy() {
        stopHandsFree("Voice session closed.")
        recognizer?.destroy()
        recognizer = null
        tts?.stop()
        tts?.shutdown()
        super.onDestroy()
    }

    companion object {
        const val PREFS = "nova_companion_local"
        const val REQUEST_AUDIO = 1001
    }
}
