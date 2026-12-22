package com.dotmoon.moonwalk

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.graphics.PointF
import android.graphics.Rect
import android.os.Build
import android.os.SystemClock
import android.view.*
import android.view.WindowManager.LayoutParams
import android.view.WindowManager.LayoutParams.*
import android.view.accessibility.AccessibilityEvent
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.ceil
import kotlin.math.floor

/**
 * Lives around the front camera, over every app. Two windows: one draws and never catches a touch, so
 * whatever is underneath keeps working. The other is invisible, only as big as the glass, and catches yours.
 */
class MoonService : AccessibilityService(), Host {
    override val context: Context get() = this
    lateinit var phone: Phone private set
    /** When something on the screen last changed. */
    @Volatile var changed = 0L
    /** While it works, touching the screen means stop. */
    @Volatile var working = false
    var bounds = Rect(); private set

    private val windows by lazy { getSystemService(WindowManager::class.java) }
    private val density get() = resources.displayMetrics.density
    private var page: Page? = null
    private var stage: FrameLayout? = null
    private var hand: View? = null
    private val stageAt = params(FLAG_NOT_TOUCHABLE or FLAG_NOT_FOCUSABLE)
    private val handAt = params(FLAG_NOT_FOCUSABLE or FLAG_NOT_TOUCH_MODAL or FLAG_WATCH_OUTSIDE_TOUCH)

    private var glass: Rect? = null
    private var modal = false
    private var aside = false
    private var pointing = false
    private var keyboard = 0
    private var bars: Boolean? = null
    private var away = false
    private var quietUntil = 0L
    private var pressedUntil = 0L
    private var shrinking: Job? = null

    // ---------- coming and going ----------

    override fun onServiceConnected() {
        now = this
        phone = Phone(this)
        measure()
        registerReceiver(screen, IntentFilter(Intent.ACTION_SCREEN_OFF).apply { addAction(Intent.ACTION_USER_PRESENT); addAction(Intent.ACTION_SCREEN_ON) })
        if (Moon.ready) appear()
        SetupActivity.now?.permitted()
    }
    override fun onUnbind(intent: Intent?): Boolean { leave(); return false }
    override fun onDestroy() { leave(); super.onDestroy() }
    private fun leave() {
        if (now != this) return
        now = null
        Moon.control.stop(Why.Asked)
        try { unregisterReceiver(screen) } catch (_: IllegalArgumentException) {}
        vanish()
    }
    override fun onInterrupt() {}
    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.packageName == packageName) return
        if (event.eventType != AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED) { changed = SystemClock.uptimeMillis(); return }
        // It only listens to these while you asked it to look out for something.
        if (Moon.watches.all().isEmpty()) { notices = emptyList(); return }
        val words = event.text.joinToString(" ").trim().take(300)
        if (words.isNotEmpty()) notices = (notices + "${phone.name(event.packageName?.toString().orEmpty())}: $words").takeLast(20)
    }
    /** The notifications that arrived while it was watching. */
    @Volatile var notices = emptyList<String>()
    /** Whether the phone is locked or its screen is off. */
    val absent get() = away

    /** Nobody gets to use it on a locked phone. */
    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val locked = intent.action == Intent.ACTION_SCREEN_OFF || getSystemService(KeyguardManager::class.java).isKeyguardLocked
            if (locked) { Moon.control.stop(Why.Asked); tell(JSONObject().put("kind", "outside")) }
            away = locked
            arrange()
        }
    }

    private fun params(flags: Int) = LayoutParams(0, 0, TYPE_ACCESSIBILITY_OVERLAY, flags or FLAG_LAYOUT_IN_SCREEN or FLAG_LAYOUT_NO_LIMITS or FLAG_HARDWARE_ACCELERATED, PixelFormat.TRANSLUCENT).apply {
        gravity = Gravity.TOP or Gravity.LEFT
        layoutInDisplayCutoutMode = LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        fitInsetsTypes = 0
        softInputMode = SOFT_INPUT_ADJUST_NOTHING
        title = "Moonwalk"
    }

    private fun measure() { bounds = Rect(windows.maximumWindowMetrics.bounds) }

    /** `hello` is for the first time, right after the setup. */
    fun appear(hello: Boolean = false) {
        if (page != null) return summon()
        greeting = hello
        val page = Page(this, facts(windows.maximumWindowMetrics, density, false)) { vanish(); appear() }
        val stage = object : FrameLayout(this) {
            override fun dispatchKeyEvent(event: KeyEvent): Boolean {
                if (event.keyCode != KeyEvent.KEYCODE_BACK) return super.dispatchKeyEvent(event)
                if (event.action == KeyEvent.ACTION_UP) back()
                return true
            }
            override fun onWindowFocusChanged(has: Boolean) { super.onWindowFocusChanged(has); if (has) focused?.complete(Unit) }
            override fun onAttachedToWindow() {
                super.onAttachedToWindow()
                if (Build.VERSION.SDK_INT >= 33) findOnBackInvokedDispatcher()?.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, OnBackInvokedCallback { back() })
            }
        }
        // The page keeps its full size while the window around it shrinks, so nothing in it ever jumps.
        stage.addView(page, FrameLayout.LayoutParams(bounds.width(), bounds.height()))
        stage.setOnApplyWindowInsetsListener { _, insets ->
            keyboard = insets.getInsets(WindowInsets.Type.ime()).bottom
            val shown = insets.isVisible(WindowInsets.Type.statusBars())
            // Films and games hide the clock. Then it hides too.
            if (bars != shown && (shown || bars != null)) { bars = shown; tell(JSONObject().put("kind", "hidden").put("yes", !shown)) }
            arrange()
            insets
        }
        stage.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        val hand = object : View(this) {
            override fun onTouchEvent(event: MotionEvent): Boolean {
                if (event.actionMasked == MotionEvent.ACTION_OUTSIDE) {
                    val echo = event.deviceId <= 0 && event.eventTime <= pressedUntil
                    if (working && !echo && event.eventTime > quietUntil) Moon.control.stop(Why.Grabbed)
                    return false
                }
                // The page draws in the other window, so it gets the touch from here.
                val moved = MotionEvent.obtain(event).apply { offsetLocation(handAt.x.toFloat(), handAt.y.toFloat()) }
                page.dispatchTouchEvent(moved)
                moved.recycle()
                if (event.actionMasked == MotionEvent.ACTION_UP) performClick()
                return true
            }
            override fun performClick(): Boolean { super.performClick(); return true }
        }
        hand.contentDescription = getString(R.string.name)
        stageAt.width = bounds.width()
        stageAt.height = bounds.height()
        this.page = page
        this.stage = stage
        this.hand = hand
        windows.addView(stage, stageAt)
        arrange()
    }

    private fun vanish() {
        listOfNotNull(stage, hand).forEach { if (it.isAttachedToWindow || it.parent != null) windows.removeViewImmediate(it) }
        page?.destroy()
        page = null; stage = null; hand = null; glass = null; modal = false; working = false
    }

    fun summon() {
        if (page == null) appear()
        tell(JSONObject().put("kind", "summon"))
    }
    private var greeting = false
    override fun home() { if (greeting) tell(JSONObject().put("kind", "hello")); greeting = false }
    override fun quit() = vanish()
    private fun back() = tell(JSONObject().put("kind", "back"))
    override fun tell(event: JSONObject) { Moon.scope.launch { page?.tell(event) } }

    override fun onConfigurationChanged(new: Configuration) {
        super.onConfigurationChanged(new)
        measure()
        val page = page ?: return
        page.layoutParams = page.layoutParams.apply { width = bounds.width(); height = bounds.height() }
        tell(facts(windows.maximumWindowMetrics, density, false).put("kind", "turned"))
        arrange()
    }

    // ---------- the two windows ----------

    override fun solid(rects: JSONArray, modal: Boolean) {
        this.modal = modal
        glass = null
        for (i in 0 until rects.length()) rects.getJSONArray(i).let { r ->
            val box = Rect(floor(r.getDouble(0) * density).toInt(), floor(r.getDouble(1) * density).toInt(), ceil(r.getDouble(2) * density).toInt(), ceil(r.getDouble(3) * density).toInt())
            glass = glass?.apply { union(box) } ?: box
        }
        arrange()
    }

    private fun arrange() {
        val stage = stage ?: return
        val hand = hand ?: return
        stage.visibility = if (away) View.GONE else View.VISIBLE
        val at = glass?.takeIf { !away }
        if (at == null) {
            if (hand.isAttachedToWindow) windows.removeViewImmediate(hand)
        } else {
            // With the island open, a touch anywhere else closes it. The keyboard stays reachable.
            val box = if (modal) Rect(0, 0, bounds.width(), bounds.height() - keyboard) else Rect(at).apply { intersect(0, 0, bounds.width(), bounds.height()) }
            val flags = if (aside) handAt.flags or FLAG_NOT_TOUCHABLE else handAt.flags and FLAG_NOT_TOUCHABLE.inv()
            if (handAt.x != box.left || handAt.y != box.top || handAt.width != box.width() || handAt.height != box.height() || handAt.flags != flags || !hand.isAttachedToWindow) {
                handAt.x = box.left; handAt.y = box.top; handAt.width = box.width(); handAt.height = box.height(); handAt.flags = flags
                if (hand.isAttachedToWindow) windows.updateViewLayout(hand, handAt) else windows.addView(hand, handAt)
            }
        }
        // At rest the drawing window is only a strip, which is kinder to the battery.
        val strip = (STRIP * density).toInt()
        val small = !modal && !pointing && (glass?.bottom ?: 0) < strip * .7
        shrinking?.cancel()
        if (small) shrinking = Moon.scope.launch { delay(1200); tall(strip) } else tall(bounds.height())
    }
    private fun tall(height: Int) {
        val stage = stage ?: return
        if (stageAt.height == height && stageAt.width == bounds.width()) return
        stageAt.height = height
        stageAt.width = bounds.width()
        windows.updateViewLayout(stage, stageAt)
    }

    /** Gets out of the way of a touch Moonwalk makes itself, and doesn't mistake it for yours. */
    suspend fun asideFor(ms: Long, act: suspend () -> Boolean): Boolean = withContext(Dispatchers.Main) {
        quietUntil = SystemClock.uptimeMillis() + ms + 600
        aside = true
        arrange()
        try { delay(48); act() } finally { aside = false; quietUntil = SystemClock.uptimeMillis() + 120; arrange() }
    }

    /**
     * Android tells every floating window about a press an app made through accessibility, as if someone had
     * touched beside it. That one comes from no touchscreen, so a real finger still counts in the meantime.
     */
    fun pressing(act: () -> Boolean): Boolean {
        pressedUntil = Long.MAX_VALUE
        try { return act() } finally { pressedUntil = SystemClock.uptimeMillis() + 1000 }
    }

    /** Sends the cursor somewhere. Says whether it was already out. */
    suspend fun cursor(to: PointF): Boolean = withContext(Dispatchers.Main) {
        val out = pointing
        pointing = true
        arrange()
        tell(JSONObject().put("kind", "cursor").put("x", to.x / density).put("y", to.y / density))
        out
    }
    fun rested() { pointing = false; arrange() }

    // ---------- typing ----------

    private var focused: CompletableDeferred<Unit>? = null
    private val shut get() = stageAt.flags and FLAG_NOT_FOCUSABLE != 0
    private val typing by lazy { getSystemService(InputMethodManager::class.java) }

    override suspend fun focus() {
        val stage = stage ?: return
        // Just after letting go, the window can still have the focus it is about to lose.
        if (!shut && stage.hasWindowFocus()) return
        val waiting = CompletableDeferred<Unit>().also { focused = it }
        stageAt.flags = stageAt.flags and FLAG_NOT_FOCUSABLE.inv()
        windows.updateViewLayout(stage, stageAt)
        page?.requestFocus()
        withTimeoutOrNull(800) { waiting.await() }
    }
    override fun unfocus() {
        val stage = stage ?: return
        if (shut) return
        // Closed on purpose: a keyboard that only loses its window can count as open the next time.
        typing.hideSoftInputFromWindow(stage.windowToken, 0)
        keyboard = 0
        stageAt.flags = stageAt.flags or FLAG_NOT_FOCUSABLE
        windows.updateViewLayout(stage, stageAt)
        arrange()
    }
    private var opening: Job? = null
    /** Android ignores this until the page is the one being typed into, which a slow phone takes a while over. */
    override fun keyboard() {
        opening?.cancel()
        opening = Moon.scope.launch {
            var asked = 0
            repeat(40) {
                val page = page ?: return@launch
                if (shut || (asked > 0 && keyboard > 0) || asked == 6) return@launch
                page.requestFocus()
                if (stage?.hasWindowFocus() == true && typing.showSoftInput(page, 0)) asked++
                delay(120)
            }
        }
    }

    // ---------- the glass ----------

    /** What is behind the glass: two sizes, then the picture. Moonwalk's own island is painted over with what is just below it. */
    override suspend fun behind(width: Int, height: Int): ByteArray? {
        val full = phone.screenshot() ?: return null
        val at = glass?.let(::Rect)
        return withContext(Dispatchers.Default) {
            var small = full
            // Halve it a few times first, so no detail turns into noise.
            while (small.width > width * 3) small = Bitmap.createScaledBitmap(small, small.width / 2, small.height / 2, true)
            small = Bitmap.createScaledBitmap(small, width, height, true)
            val pixels = IntArray(width * height).also { small.getPixels(it, 0, width, 0, 0, width, height) }
            if (at != null) {
                val scale = width.toFloat() / bounds.width()
                val (l, r) = (at.left * scale).toInt() - 1 to (at.right * scale).toInt() + 1
                val (t, b) = (at.top * scale).toInt() - 1 to (at.bottom * scale).toInt() + 2
                for (y in t.coerceAtLeast(0)..b.coerceAtMost(height - 1)) for (x in l.coerceAtLeast(0)..r.coerceAtMost(width - 1)) {
                    pixels[y * width + x] = pixels[(2 * b - y + 1).coerceIn(0, height - 1) * width + x]
                }
            }
            ByteBuffer.allocate(8 + pixels.size * 4).order(ByteOrder.LITTLE_ENDIAN).putInt(width).putInt(height).apply { pixels.forEach { putInt(it) } }.array()
        }
    }

    companion object {
        var now: MoonService? = null; private set
        private const val STRIP = 190

        /** Where the camera and the clock are, in the page's own units. */
        fun facts(window: WindowMetrics, density: Float, setup: Boolean): JSONObject {
            val insets = window.windowInsets
            val camera = insets.displayCutout?.boundingRectTop?.takeIf { !it.isEmpty }
            val bar = insets.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars()).top
            return JSONObject().put("setup", setup).put("bar", bar / density).put("low", insets.getInsetsIgnoringVisibility(WindowInsets.Type.navigationBars()).bottom / density)
                .put("allowed", Moon.allowed())
                .put("camera", camera?.let { JSONObject().put("x", it.exactCenterX() / density).put("y", it.exactCenterY() / density).put("w", it.width() / density).put("h", it.height() / density) } ?: JSONObject.NULL)
        }
    }
}
