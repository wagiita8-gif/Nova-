package com.nova.companion

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.util.Locale

class MainActivity : Activity(), TextToSpeech.OnInitListener {
    private var tts: TextToSpeech? = null
    private lateinit var preview: TextView
    private var ttsReady = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        tts = TextToSpeech(this, this)
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(32, 48, 32, 32)
            gravity = Gravity.CENTER_HORIZONTAL
        }
        val heading = TextView(this).apply {
            text = "NOVA Companion"
            textSize = 26f
        }
        val intro = TextView(this).apply {
            text = "Your first local companion foundation. Grant notification access to let NOVA see notification previews on this device."
            textSize = 16f
            setPadding(0, 20, 0, 20)
        }
        val permission = Button(this).apply {
            text = "Open notification access settings"
            setOnClickListener { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        }
        preview = TextView(this).apply {
            textSize = 15f
            setPadding(0, 28, 0, 18)
        }
        val refresh = Button(this).apply {
            text = "Refresh latest notification"
            setOnClickListener { showLatest() }
        }
        val read = Button(this).apply {
            text = "Read it aloud"
            setOnClickListener {
                val p = getSharedPreferences(PREFS, MODE_PRIVATE)
                val spoken = listOf(p.getString("latest_title", ""), p.getString("latest_body", ""))
                    .filter { !it.isNullOrBlank() }.joinToString(". ")
                if (spoken.isNotBlank() && ttsReady) tts?.speak(spoken, TextToSpeech.QUEUE_FLUSH, null, "nova-notification")
            }
        }
        layout.addView(heading); layout.addView(intro); layout.addView(permission)
        layout.addView(preview); layout.addView(refresh); layout.addView(read)
        setContentView(layout)
        showLatest()
    }

    private fun showLatest() {
        val p = getSharedPreferences(PREFS, MODE_PRIVATE)
        val app = p.getString("latest_app", null)
        val title = p.getString("latest_title", "").orEmpty()
        val body = p.getString("latest_body", "").orEmpty()
        preview.text = if (app == null) {
            "No notification preview captured yet. Enable notification access, then wait for a notification."
        } else {
            "App: $app\n$title\n$body"
        }
    }

    override fun onInit(status: Int) {
        ttsReady = status == TextToSpeech.SUCCESS
        if (ttsReady) tts?.language = Locale.getDefault()
    }

    override fun onDestroy() {
        tts?.stop()
        tts?.shutdown()
        super.onDestroy()
    }

    companion object { const val PREFS = "nova_companion_local" }
}
