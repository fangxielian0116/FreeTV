package uts.sdk.modules.freetvPlayer

import android.app.Activity
import android.content.Context
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.KeyEvent
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.HorizontalScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import org.json.JSONObject

@UnstableApi
class FreeTVPlayerActivity: Activity() {
    private data class Slot(val request: JSONObject, val stats: EngineStats, val view: ScopedVideo)
    private lateinit var root: FrameLayout
    private val main = Handler(Looper.getMainLooper())
    private var active: Slot? = null
    private var savedState = ""
    private var lastSaved = 0L
    private var closingFromApp = false
    private var destroyPending = false
    private var controls: LinearLayout? = null
    private var titleView: TextView? = null
    private var resumeAfterPause = false
    private var tvControls: TVPlaybackControls? = null
    private var playbackNotice: Toast? = null
    private var sourcePicker: SourcePickerDialog? = null
    private var pickerRequested = false
    private var resumeAfterPicker = false
    private var exitRequested = false
    private var finishQueued = false
    private var exitEvent: JSONObject? = null
    private val closeCallbacks = mutableListOf<() -> Unit>()
    private val tick = object: Runnable {
        override fun run() {
            if (destroyPending) return
            active?.let { collect(it) }
            val slot = active
            if (slot != null) {
                controls?.visibility=if(slot.stats.state=="error"||slot.view.playbackPaused)View.VISIBLE else View.GONE
                val now = SystemClock.elapsedRealtime()
                if (now - lastSaved >= 5000 || (slot.stats.state != savedState && slot.stats.state in listOf("paused", "ended", "error"))) { save(slot); lastSaved = now; savedState = slot.stats.state }
                emit(slot)
            }
            main.postDelayed(this, 250)
        }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val request = FreeTVPlayerBridge.initial
        if (request == null) { finish(); return }
        PlaybackStartup.begin(this, request)
        // Choose orientation before inflating the decor/player view, including
        // older hosts that do not yet have the activity's manifest declaration.
        if (requestedOrientation != ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED)
        window.attributes=window.attributes.apply { rotationAnimation=WindowManager.LayoutParams.ROTATION_ANIMATION_JUMPCUT }
        overridePendingTransition(0,0)
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        root = FrameLayout(this); root.setBackgroundColor(Color.BLACK); setContentView(root)
        FreeTVPlayerBridge.activity = this
        open(request)
    }
    fun open(request: JSONObject) {
        if(exitRequested)return
        playbackNotice?.cancel()
        dismissPicker(false); release(active)
        resumeAfterPause = false
        active = create(request); controls?.bringToFront()
    }
    private fun create(request: JSONObject): Slot {
        val stats = EngineStats().apply { startup = PlaybackStartup.begin(this@FreeTVPlayerActivity, request) }; val view = ScopedVideo(this, stats); val slot = Slot(request, stats, view)
        root.addView(view, FrameLayout.LayoutParams(-1, -1))
        controls?.bringToFront()
        val episode = request.getJSONObject("episode"); val detail = request.getJSONObject("detail")
        stats.ignoreNextSeek = request.optDouble("position", 0.0) > 0
        stats.initialSeekPending = stats.ignoreNextSeek
        val headers = mutableMapOf<String, String>(); request.optJSONObject("headers")?.let { obj -> obj.keys().forEach { headers[it] = obj.getString(it) } }
        view.setUp(episode.getString("url"), false, null, headers, "${detail.getString("title")} · ${episode.getString("label")}")
        view.setNeedShowWifiTip(false)
        view.setStartAfterPrepared(true)
        view.setReleaseWhenLossAudio(false)
        view.setIsTouchWiget(true)
        view.setIsTouchWigetFull(true)
        view.setSpeed(floatArrayOf(1f, 1.25f, 1.5f, 2f)[speedIndex])
        view.setSeekOnStart((request.optDouble("position", 0.0) * 1000).toLong())
        view.manager.setNeedMute(false)
        view.startPlayLogic()
        view.fullscreenButton.setOnClickListener { requestedOrientation = if (resources.configuration.orientation == 2) ActivityInfo.SCREEN_ORIENTATION_PORTRAIT else ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE }
        view.backButton.setOnClickListener { onBackPressed() }
        stats.onSeek = { main.post { if (slot === active) { emit(slot, "seek") } } }
        stats.onRetry = { main.post { if (slot === active) emit(slot,"retry") } }
        installControls(slot)
        return slot
    }
    private fun installControls(slot: Slot) {
        tvControls?.let { it.dispose();root.removeView(it) };tvControls=null
        controls?.let { root.removeView(it) }
        controls=null
        if(slot.request.optString("uiMode")=="tv") {
            slot.view.configureTV()
            val bar=TVPlaybackControls(this,{active?.stats},
                {active?.view?.toggleTV()},
                {position -> active?.let {it.view.manager.seekTo(position);emit(it,"seek")}},
                {active?.let {emit(it,"previous")}}, {active?.let {emit(it,"next")}},
                {floatArrayOf(1f,1.25f,1.5f,2f)[speedIndex]},
                {val rates=floatArrayOf(1f,1.25f,1.5f,2f);speedIndex=(speedIndex+1)%rates.size;active?.view?.manager?.setSpeed(rates[speedIndex],false)},
                {active?.let {emit(it,"retry")}}, {requestSourcePicker()},
                if(slot.request.optBoolean("canReturn")) ({active?.let {emit(it,"previousSource")}}) else null)
            bar.title(slot.request.getJSONObject("detail").getString("title")+" · "+slot.request.getJSONObject("episode").getString("label")+" · "+slot.request.getJSONObject("source").optString("name",slot.request.getJSONObject("source").optString("id")))
            root.addView(bar,FrameLayout.LayoutParams(-1,-1));tvControls=bar;bar.show()
            return
        }
        fun dp(value:Int)=(value*resources.displayMetrics.density+.5f).toInt()
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setBackgroundColor(0xdd101820.toInt()); setPadding(dp(4),dp(2),dp(4),dp(2)) }
        val back=Button(this).apply {text="返回";textSize=12f;minimumWidth=0;minWidth=0;setPadding(dp(6),0,dp(6),0);setTextColor(Color.WHITE);setBackgroundColor(Color.TRANSPARENT);setOnClickListener{onBackPressed()}}
        bar.addView(back,LinearLayout.LayoutParams(dp(48),dp(48)))
        val title = TextView(this).apply { setTextColor(Color.WHITE); textSize = 11f; text = slot.request.getJSONObject("episode").getString("label")+"\n"+slot.request.getJSONObject("source").optString("name"); maxLines = 2;ellipsize=android.text.TextUtils.TruncateAt.END }
        bar.addView(title, LinearLayout.LayoutParams(dp(88), -2)); titleView = title
        val actions=LinearLayout(this).apply {orientation=LinearLayout.HORIZONTAL;gravity=Gravity.CENTER_VERTICAL}
        val scroll=HorizontalScrollView(this).apply {isHorizontalScrollBarEnabled=false;addView(actions)}
        bar.addView(scroll,LinearLayout.LayoutParams(0,dp(48),1f))
        fun button(label: String, action: () -> Unit) { actions.addView(Button(this).apply { text = label; textSize = 12f; minimumWidth=0;minWidth=0;setPadding(dp(10),0,dp(10),0);setTextColor(Color.WHITE);background=android.graphics.drawable.StateListDrawable().apply {addState(intArrayOf(android.R.attr.state_pressed),android.graphics.drawable.ColorDrawable(0x443ca6ce));addState(intArrayOf(),android.graphics.drawable.ColorDrawable(Color.TRANSPARENT))};isFocusable=false;setOnClickListener { action() } }, LinearLayout.LayoutParams(dp(if(label=="原来源")68 else 60), dp(48))) }
        button("换源") { requestSourcePicker() }
        button("选集") { emit(active ?: return@button, "episodes") }
        button("前集") { emit(active ?: return@button, "previous") }
        button("后集") { emit(active ?: return@button, "next") }
        if(slot.request.optBoolean("canReturn")) button("原来源") { emit(active ?: return@button, "previousSource") }
        button("倍速") { val current = active ?: return@button; val rates = floatArrayOf(1f, 1.25f, 1.5f, 2f); speedIndex = (speedIndex + 1) % rates.size; current.view.manager.setSpeed(rates[speedIndex], false) }
        root.addView(bar, FrameLayout.LayoutParams(-1, -2, Gravity.TOP)); controls = bar
        bar.visibility=View.GONE
    }
    private var speedIndex = 0
    private fun collect(slot: Slot) {
        val engine = slot.view.manager.engine()?.engine() ?: return
        Handler(engine.applicationLooper).post {
            try { slot.stats.snapshot(engine);  } catch (_: Throwable) { slot.stats.error = "PLAYER_STATE_UNAVAILABLE" }
        }
    }
    private fun online(): Boolean {
        val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = manager.activeNetwork ?: return false
        return manager.getNetworkCapabilities(network)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }
    private fun emit(slot: Slot, action: String? = null, reportViewBuffering: Boolean = true, pickerAction: JSONObject? = null, afterDestroy: Boolean = false) {
        if (slot !== active) return
        val stats = slot.stats
        val state = stats.state
        val viewBuffering = reportViewBuffering && slot.view.rebuffering && state != "error" && state != "ended"
        val metrics = stats.json()
        if (viewBuffering) {
            metrics.put("stallEligible", !stats.initialSeekPending && SystemClock.elapsedRealtime() > stats.seekGraceUntil)
        }
        val value = JSONObject().put("sessionId", slot.request.getString("sessionId")).put("state", if (viewBuffering) "buffering" else state).put("position", stats.position / 1000.0).put("duration", stats.duration / 1000.0).put("metrics", metrics).put("online", online()).put("at", System.currentTimeMillis())
        if (action != null) value.put("action", action)
        if (pickerAction != null) value.put("picker",pickerAction)
        if (stats.error.isNotEmpty()) value.put("code", stats.error).put("message", "视频暂时无法播放，可重试或手动换源")
        if(afterDestroy)exitEvent=value else FreeTVPlayerBridge.event(value)
    }
    private fun showPlaybackNotice(text: String) {
        playbackNotice?.cancel()
        playbackNotice = Toast.makeText(this, text, Toast.LENGTH_SHORT).apply { show() }
    }
    private fun save(slot: Slot) {
        if(!slot.stats.firstFrame)return
        val progress = JSONObject(slot.request.getJSONObject("progress").toString()).put("position", slot.stats.position / 1000.0).put("duration", slot.stats.duration / 1000.0).put("updatedAt", System.currentTimeMillis()).put("ended", slot.stats.state == "ended")
        FreeTVPlayerBridge.saveProgress(progress)
    }
    private fun requestSourcePicker() {
        if(pickerRequested)return
        val slot=active?:return
        pickerRequested=true;resumeAfterPicker=slot.view.playbackRequested;pauseActive();emit(slot,"sourcePicker")
    }
    fun renderSourcePicker(data: JSONObject): Boolean {
        val slot=active?:return false
        if(slot.request.optString("sessionId")!=data.optString("sessionId"))return false
        if(!data.optBoolean("visible")) {
            if(sourcePicker?.id!=data.optString("id"))return false
            dismissPicker(true);return true
        }
        if(!pickerRequested){pickerRequested=true;resumeAfterPicker=slot.view.playbackRequested;pauseActive()}
        if(sourcePicker==null)sourcePicker=SourcePickerDialog(this,slot.request.optString("uiMode")=="tv"){value->active?.let{emit(it,"sourcePickerAction",pickerAction=value)}}
        sourcePicker?.render(data);return true
    }
    private fun dismissPicker(resume: Boolean) {
        sourcePicker?.dismiss();sourcePicker=null;pickerRequested=false
        if(resume && resumeAfterPicker)active?.view?.onVideoResume(false)
        resumeAfterPicker=false
    }
    private fun pauseActive() { active?.view?.onVideoPause(); active?.let { save(it) } }
    fun pausePlayback() { resumeAfterPause = false; pauseActive() }
    fun closeFromApp(done: (() -> Unit)? = null) {
        if(destroyPending){done?.invoke();return}
        done?.let{closeCallbacks.add(it)}
        if(finishQueued)return
        finishQueued=true;closingFromApp=true;exitRequested=true
        main.removeCallbacks(tick)
        active?.let{save(it)}
        dismissPicker(false)
        val slot=active;active=null
        // Detach and release the old video surface while its landscape window
        // still owns it. Rotating the host before this work finishes can leave
        // the render thread waiting on the old TextureView's buffers.
        release(slot)
        controls?.visibility=View.GONE
        tvControls?.let{it.visibility=View.GONE;it.dispose()};tvControls=null
        // GSY queues media release on the main looper. Let it drain and draw
        // the detached surface before the Activity restores host orientation.
        main.postDelayed({if(!isFinishing&&!isDestroyed){finish();overridePendingTransition(0,0)}},120)
    }
    private fun release(slot: Slot?) { if (slot == null) return; slot.view.disposeFocus(); slot.view.manager.dispose(); root.removeView(slot.view) }
    override fun onResume() {
        super.onResume()
        if (resumeAfterPause) { resumeAfterPause = false; active?.view?.onVideoResume(false) }
        main.removeCallbacks(tick); main.post(tick)
    }
    override fun onPause() { super.onPause(); main.removeCallbacks(tick); playbackNotice?.cancel(); resumeAfterPause = active?.view?.playbackRequested == true; pauseActive(); active?.let { it.stats.state = "paused"; emit(it, reportViewBuffering = false) } }
    override fun dispatchKeyEvent(event: KeyEvent): Boolean { if(sourcePicker==null && tvControls?.key(event)==true)return true;return super.dispatchKeyEvent(event) }
    override fun onBackPressed() {
        if(pickerRequested){active?.let{emit(it,"sourcePickerAction",pickerAction=JSONObject().put("id",sourcePicker?.id?:"").put("kind","back"))};return}
        if(tvControls?.back()==true||exitRequested)return
        exitRequested=true
        active?.let { save(it);if(!closingFromApp)emit(it,"close",afterDestroy=true) }
        // Finish promptly so the host can resume and complete its page navigation.
        // The shared native-player host contains no preparing-video screen.
        closeFromApp()
    }
    override fun onDestroy() {
        destroyPending = true; main.removeCallbacks(tick); active?.let { save(it) }; dismissPicker(false); release(active); active = null
        playbackNotice?.cancel(); playbackNotice = null
        tvControls?.dispose();tvControls=null
        if (FreeTVPlayerBridge.activity === this) FreeTVPlayerBridge.activity = null
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); super.onDestroy()
        // Navigate the host only after Android has resumed it and retired the
        // native window. Removing a stopped WebView during rotation can stall
        // its render thread on older Android versions.
        exitEvent?.let{FreeTVPlayerBridge.event(it)};exitEvent=null
        closeCallbacks.toList().forEach{runCatching{it()}};closeCallbacks.clear()
    }
}
