package com.dotmoon.moonwalk

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityService.GestureResultCallback
import android.accessibilityservice.AccessibilityService.ScreenshotResult
import android.accessibilityservice.GestureDescription
import android.app.KeyguardManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.PointF
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.Display
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.view.accessibility.AccessibilityWindowInfo
import android.view.inputmethod.EditorInfo
import kotlinx.coroutines.*
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.coroutines.resume
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * Eyes and hands. Reads the real buttons, boxes and lists that apps describe to Android,
 * and presses those, instead of guessing where they are from a picture.
 */
class Phone(private val service: MoonService) : Hands {
    private var nodes: List<AccessibilityNodeInfo> = emptyList()
    private var last = Screen("", "", emptyList())
    /** How much smaller the last picture was than the screen. */
    private var shrunk = 1f
    private var apps: List<Pair<String, ComponentName>> = emptyList()
    private val bounds get() = service.bounds

    // ---------- eyes ----------

    private val locked get() = service.getSystemService(KeyguardManager::class.java).isKeyguardLocked

    override suspend fun look(): Screen {
        if (locked) throw Problem("Unlock your phone first.")
        val (screen, found) = see()
        nodes = found
        return screen.also { last = it }
    }

    /** What is there right now, without disturbing any work that is going on. */
    suspend fun glance(): Screen? = if (locked) null else see().first

    private suspend fun see(): Pair<Screen, List<AccessibilityNodeInfo>> = withContext(Dispatchers.Default) {
        val elements = mutableListOf<Element>()
        val found = mutableListOf<AccessibilityNodeInfo>()
        var title = ""
        var app = ""
        // From the top window down, until one fills the screen.
        for (window in service.windows.orEmpty()) {
            if (window.type != AccessibilityWindowInfo.TYPE_APPLICATION && window.type != AccessibilityWindowInfo.TYPE_SYSTEM) continue
            val box = Rect().also(window::getBoundsInScreen)
            // The clock and the navigation buttons are windows too.
            if (window.type == AccessibilityWindowInfo.TYPE_SYSTEM && box.height() < bounds.height() / 4) continue
            val root = window.root ?: continue
            if (app.isEmpty()) { app = root.packageName?.toString().orEmpty(); title = window.title?.toString() ?: name(app) }
            read(root, box, null, elements, found, 0)
            if (box.width() >= bounds.width() * .9 && box.height() >= bounds.height() * .8) break
        }
        Screen(title, app, elements) to found
    }

    fun name(app: String) = try { service.packageManager.run { getApplicationLabel(getApplicationInfo(app, 0)).toString() } } catch (_: Exception) { app }

    private fun read(node: AccessibilityNodeInfo, window: Rect, parent: Element?, out: MutableList<Element>, found: MutableList<AccessibilityNodeInfo>, depth: Int) {
        if (out.size >= MOST || depth > 60) return
        var inside = parent
        if (node.isVisibleToUser) describe(node, window)?.let { e ->
            // A label inside a button it names adds nothing.
            val repeats = parent != null && e.role in setOf("text", "image") && parent.name.contains(e.name)
            if (!repeats) {
                out += e
                found += node
                if (e.role != "text" && e.role != "image" && e.role != "list") inside = e
            }
        }
        for (i in 0 until node.childCount) node.getChild(i)?.let { read(it, window, inside, out, found, depth + 1) }
    }

    private fun describe(node: AccessibilityNodeInfo, window: Rect): Element? {
        val box = Rect().also(node::getBoundsInScreen)
        if (!box.intersect(window) || !box.intersect(bounds) || box.width() < 3 || box.height() < 3) return null
        val role = role(node) ?: return null
        val hint = node.hintText?.let(::tidy).orEmpty()
        val written = if (node.isPassword || node.isShowingHintText) "" else node.text?.let(::tidy).orEmpty()
        val label = node.contentDescription?.let(::tidy).orEmpty()
        val id = node.viewIdResourceName?.substringAfterLast('/')?.replace('_', ' ').orEmpty()
        val name = when {
            role == "edit" -> hint.ifEmpty { label }.ifEmpty { id }
            else -> label.ifEmpty { written }.ifEmpty { if (role == "list") "" else inner(node) }.ifEmpty { if (role == "text" || role == "image" || role == "list") "" else id }
        }
        if (name.isEmpty() && role in setOf("text", "image")) return null
        val value = when {
            role == "edit" -> written
            node.rangeInfo != null -> node.rangeInfo.run { "${current.toInt()} of ${this.max.toInt()}" }
            else -> node.stateDescription?.let(::tidy).orEmpty()
        }
        val state = buildList {
            if (node.isFocused) add("focused")
            if (node.isCheckable) add(if (node.isChecked) "on" else "off")
            if (node.isSelected) add("selected")
            if (!node.isEnabled) add("disabled")
        }
        return Element(role, name, if (value == name) "" else value, state.joinToString(" "), node.isPassword, intArrayOf(box.left, box.top, box.right, box.bottom))
    }

    /** The words inside something you can tap, such as a row with a title and a line under it. */
    private fun inner(node: AccessibilityNodeInfo): String {
        val words = mutableListOf<String>()
        fun gather(n: AccessibilityNodeInfo, depth: Int) {
            if (words.size >= 4 || depth > 8) return
            for (i in 0 until n.childCount) {
                val child = n.getChild(i) ?: continue
                if (!child.isVisibleToUser || child.isPassword) continue
                val text = (child.contentDescription ?: child.text)?.let(::tidy).orEmpty()
                if (text.isNotEmpty() && text !in words) words += text
                if (!child.isClickable) gather(child, depth + 1)
            }
        }
        gather(node, 0)
        return tidy(words.joinToString(", "), 140)
    }

    private fun tidy(text: CharSequence, most: Int = 100): String {
        val clean = text.toString().split(SPACE).joinToString(" ").trim()
        return if (clean.length > most) clean.take(most) + "…" else clean
    }

    private fun role(node: AccessibilityNodeInfo): String? {
        val kind = node.className?.toString()?.substringAfterLast('.').orEmpty()
        val web = node.extras?.getCharSequence("AccessibilityNodeInfo.chromeRole")?.toString().orEmpty()
        val taps = node.isClickable || node.isLongClickable
        return when {
            node.isEditable || kind == "EditText" -> "edit"
            web == "link" -> "link"
            kind == "Switch" || kind == "ToggleButton" || kind == "SwitchCompat" -> "switch"
            kind == "CheckBox" || kind == "CheckedTextView" -> "checkbox"
            kind == "RadioButton" -> "radio"
            kind == "SeekBar" -> "slider"
            kind == "Spinner" -> "combobox"
            kind == "Tab" || node.roleDescription()?.contains("tab", true) == true -> "tab"
            node.isScrollable -> "list"
            taps && (kind == "Button" || kind == "ImageButton" || web == "button") -> "button"
            taps && node.collectionItemInfo != null -> "listitem"
            taps && kind == "ImageView" -> "button"
            taps -> "item"
            kind == "Button" || kind == "ImageButton" -> "button"
            kind.startsWith("Image") -> "image"
            node.text != null || node.contentDescription != null -> "text"
            else -> null
        }
    }
    private fun AccessibilityNodeInfo.roleDescription() = extras?.getCharSequence("AccessibilityNodeInfo.roleDescription")?.toString()

    override suspend fun settle(): Screen {
        val started = SystemClock.uptimeMillis()
        delay(120)
        // Apps tell Android whenever something on them changes. Quiet means it has arrived.
        while (SystemClock.uptimeMillis() - started < 1500 && SystemClock.uptimeMillis() - service.changed < 160) delay(40)
        var screen = look()
        while (screen.elements.isEmpty() && SystemClock.uptimeMillis() - started < 3000) { delay(120); screen = look() }
        return screen
    }

    suspend fun screenshot(): Bitmap? = suspendCancellableCoroutine { waiting ->
        service.takeScreenshot(Display.DEFAULT_DISPLAY, service.mainExecutor, object : AccessibilityService.TakeScreenshotCallback {
            override fun onSuccess(result: ScreenshotResult) {
                val picture = result.hardwareBuffer.use { buffer -> Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)?.copy(Bitmap.Config.ARGB_8888, false) }
                if (waiting.isActive) waiting.resume(picture)
            }
            override fun onFailure(code: Int) { if (waiting.isActive) waiting.resume(null) }
        })
    }

    override suspend fun photograph(): Picture? = picture()?.let { (picture, scale) -> shrunk = scale; picture }
    suspend fun glimpse(): Picture? = picture()?.first

    /** The screen, and how much smaller it became. */
    private suspend fun picture(): Pair<Picture, Float>? {
        // Android allows about three a second.
        val full = screenshot() ?: run { delay(400); screenshot() } ?: return null
        return withContext(Dispatchers.Default) {
            val shrunk = min(1f, 1280f / max(full.width, full.height))
            val small = Bitmap.createScaledBitmap(full, (full.width * shrunk).toInt(), (full.height * shrunk).toInt(), true)
            Picture(ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, 72, it) }.toByteArray(), small.width, small.height) to shrunk
        }
    }

    // ---------- hands ----------

    override fun working(yes: Boolean) { service.working = yes }
    override fun rest() { service.tell(JSONObject().put("kind", "rest")); service.rested() }

    private fun node(step: Step): AccessibilityNodeInfo {
        val node = nodes.getOrNull(step.id ?: -1) ?: throw Problem("there is no element ${step.id}")
        if (!node.refresh() || !node.isVisibleToUser) throw Problem("that is not on the screen any more")
        return node
    }
    private fun middle(node: AccessibilityNodeInfo): PointF {
        val box = Rect().also(node::getBoundsInScreen)
        if (!box.intersect(bounds)) throw Problem("that is off the screen")
        return PointF(box.exactCenterX(), box.exactCenterY())
    }
    private fun point(step: Step): PointF = when {
        step.id != null -> middle(node(step))
        step.x != null && step.y != null -> PointF((step.x / shrunk).toFloat(), (step.y / shrunk).toFloat()).also { if (!bounds.contains(it.x.toInt(), it.y.toInt())) throw Problem("that is off the screen") }
        else -> throw Problem("needs an id")
    }

    /** Moonwalk's own cursor goes there first, so you can see what it is about to do. */
    private suspend fun go(to: PointF) {
        val near = service.cursor(to)
        delay(if (near) 280 else 460)
    }

    override suspend fun act(step: Step): String {
        val said = step.text.orEmpty()
        return when (step.action) {
            "click", "long_press", "double_click" -> {
                val to = point(step)
                go(to)
                service.tell(JSONObject().put("kind", "tap"))
                if (step.id == null || !press(node(step), step.action)) when (step.action) {
                    "click" -> touch(tap(to))
                    "long_press" -> touch(tap(to, 0, 650))
                    else -> touch(tap(to), tap(to, 160))
                }
                "tapped"
            }
            "type" -> type(step, said)
            "keys" -> key(said.trim().lowercase())
            "scroll" -> scroll(step, said.trim().lowercase())
            "drag" -> drag(said)
            "open" -> open(said.trim())
            "wait" -> { delay(800); "waited" }
            else -> throw Problem("unknown action ${step.action}")
        }
    }

    private fun press(node: AccessibilityNodeInfo, how: String): Boolean {
        val action = when (how) { "click" -> AccessibilityAction.ACTION_CLICK; "long_press" -> AccessibilityAction.ACTION_LONG_CLICK; else -> return false }
        val box = Rect().also(node::getBoundsInScreen)
        var at: AccessibilityNodeInfo? = node
        // A label is often inside the thing that can be pressed.
        repeat(4) {
            val n = at ?: return false
            if (action in n.actionList) {
                val outer = Rect().also(n::getBoundsInScreen)
                return outer.contains(box) && service.pressing { n.performAction(action.id) }
            }
            at = n.parent
        }
        return false
    }

    private fun tap(at: PointF, after: Long = 0, lasts: Long = 60) = GestureDescription.StrokeDescription(Path().apply { moveTo(at.x, at.y) }, after, lasts)

    /** A real touch, for what can't be pressed any other way. Moonwalk's own island steps aside for it. */
    private suspend fun touch(vararg strokes: GestureDescription.StrokeDescription) {
        val gesture = GestureDescription.Builder().apply { strokes.forEach(::addStroke) }.build()
        val done = service.asideFor(strokes.maxOf { it.startTime + it.duration }) {
            suspendCancellableCoroutine { waiting ->
                val started = service.dispatchGesture(gesture, object : GestureResultCallback() {
                    override fun onCompleted(g: GestureDescription?) { if (waiting.isActive) waiting.resume(true) }
                    override fun onCancelled(g: GestureDescription?) { if (waiting.isActive) waiting.resume(false) }
                }, null)
                if (!started && waiting.isActive) waiting.resume(false)
            }
        }
        if (!done) throw Problem("the touch did not go through")
    }

    private fun focused() = service.windows.orEmpty().filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }.firstNotNullOfOrNull { it.root?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) }

    private suspend fun type(step: Step, text: String): String {
        val node = if (step.id != null) node(step) else focused() ?: throw Problem("no box has the cursor; give an id")
        if (node.isPassword) throw Problem("password boxes are off limits; ask the user to type it")
        if (step.id != null) go(middle(node))
        if (!node.isFocused) node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val whole = if (step.id != null || node.isShowingHintText) text else node.text?.toString().orEmpty() + text
        if (AccessibilityAction.ACTION_SET_TEXT in node.actionList) {
            node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, whole) })
            delay(60)
            node.refresh()
            if (node.text?.toString() == whole) return "typed"
        }
        // Some boxes only listen to a keyboard, so it becomes one.
        if (Build.VERSION.SDK_INT >= 33) {
            press(node, "click")
            delay(250)
            val keyboard = service.inputMethod
            val line = keyboard?.currentInputConnection
            if (line != null && keyboard.currentInputEditorInfo?.packageName == node.packageName?.toString()) {
                if (step.id != null) line.performContextMenuAction(android.R.id.selectAll)
                line.commitText(text, 1, null)
                delay(60)
                return "typed"
            }
        }
        throw Problem("that box does not take text")
    }

    override fun enter(): String {
        val action = if (Build.VERSION.SDK_INT >= 33) (service.inputMethod?.currentInputEditorInfo?.imeOptions ?: 0) and EditorInfo.IME_MASK_ACTION else 0
        val box = focused()
        return when {
            action == EditorInfo.IME_ACTION_SEND -> "send"
            action in setOf(EditorInfo.IME_ACTION_SEARCH, EditorInfo.IME_ACTION_GO, EditorInfo.IME_ACTION_NEXT) -> "search"
            box != null && Safety.looksUp(listOf(box.hintText, box.contentDescription, box.viewIdResourceName?.substringAfter("id/")).joinToString(" ") { it ?: "" }) -> "search"
            else -> ""
        }
    }

    private suspend fun key(name: String): String {
        val global = when (name) {
            "back" -> AccessibilityService.GLOBAL_ACTION_BACK
            "home" -> AccessibilityService.GLOBAL_ACTION_HOME
            "recents" -> AccessibilityService.GLOBAL_ACTION_RECENTS
            "notifications" -> AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS
            "quick settings" -> AccessibilityService.GLOBAL_ACTION_QUICK_SETTINGS
            "enter" -> {
                val box = focused() ?: throw Problem("no box has the cursor")
                if (box.performAction(AccessibilityAction.ACTION_IME_ENTER.id)) return "pressed"
                if (Build.VERSION.SDK_INT >= 33) service.inputMethod?.let { keyboard ->
                    val action = (keyboard.currentInputEditorInfo?.imeOptions ?: 0) and EditorInfo.IME_MASK_ACTION
                    keyboard.currentInputConnection?.performEditorAction(action)?.let { return "pressed" }
                }
                throw Problem("could not press enter; look for a search or send button")
            }
            else -> throw Problem("there is no $name key")
        }
        if (!service.performGlobalAction(global)) throw Problem("Android didn’t allow that")
        delay(250)
        return "pressed"
    }

    private suspend fun scroll(step: Step, way: String): String {
        if (way !in setOf("up", "down", "left", "right")) throw Problem("scroll needs up, down, left or right")
        var node: AccessibilityNodeInfo? = if (step.id != null) node(step) else null
        while (node != null && !node.isScrollable) node = node.parent
        // Without an id, whatever scrolls and is biggest.
        if (node == null) node = nodes.filter { it.isScrollable && it.refresh() }.maxByOrNull { n -> Rect().also(n::getBoundsInScreen).let { it.width() * it.height() } }
        val to = node?.let(::middle) ?: PointF(bounds.exactCenterX(), bounds.exactCenterY())
        go(to)
        if (node != null) {
            val named = when (way) { "up" -> AccessibilityAction.ACTION_SCROLL_UP; "down" -> AccessibilityAction.ACTION_SCROLL_DOWN; "left" -> AccessibilityAction.ACTION_SCROLL_LEFT; else -> AccessibilityAction.ACTION_SCROLL_RIGHT }
            val plain = if (way == "down" || way == "right") AccessibilityAction.ACTION_SCROLL_FORWARD else AccessibilityAction.ACTION_SCROLL_BACKWARD
            val action = listOf(named, plain).firstOrNull { it in node.actionList } ?: throw Problem("it doesn’t scroll $way any further")
            if (node.performAction(action.id)) { delay(200); return "scrolled" }
        }
        val reach = min(bounds.width(), bounds.height()) * .3f
        val (dx, dy) = when (way) { "up" -> 0f to reach; "down" -> 0f to -reach; "left" -> reach to 0f; else -> -reach to 0f }
        touch(GestureDescription.StrokeDescription(Path().apply { moveTo(to.x - dx, to.y - dy); lineTo(to.x + dx, to.y + dy) }, 0, 260))
        return "scrolled"
    }

    private suspend fun drag(along: String): String {
        val lines = Agent.strokes(along).map { line -> line.map { (x, y) -> point(Step("drag", null, null, x, y, null)) } }
        go(lines[0][0])
        service.tell(JSONObject().put("kind", "tap"))
        // Android takes up to twenty fingers' worth at once.
        for (some in lines.chunked(10)) {
            var at = 0L
            touch(*some.map { line ->
                val far = line.zipWithNext { a, b -> hypot(b.x - a.x, b.y - a.y) }.sum()
                val lasts = (far * .7f).toLong().coerceIn(220, 2500)
                val path = Path().apply { moveTo(line[0].x, line[0].y); line.drop(1).forEach { lineTo(it.x, it.y) } }
                GestureDescription.StrokeDescription(path, at, lasts).also { at += lasts + 60 }
            }.toTypedArray())
        }
        return "dragged"
    }

    private suspend fun open(what: String): String {
        val link = Safety.link(what)
        val intent: Intent
        val name: String
        if (link != null) {
            name = link
            val action = when (link.substringBefore(':').lowercase()) { "tel" -> Intent.ACTION_DIAL; "mailto", "sms", "smsto" -> Intent.ACTION_SENDTO; else -> Intent.ACTION_VIEW }
            intent = Intent(action, Uri.parse(link))
        } else {
            apps = withContext(Dispatchers.Default) {
                val launchers = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                service.packageManager.queryIntentActivities(launchers, 0).map { it.loadLabel(service.packageManager).toString() to ComponentName(it.activityInfo.packageName, it.activityInfo.name) }
                    .filter { it.second.packageName != service.packageName }
            }
            val best = Safety.bestApp(apps, what) ?: throw Problem("no installed app is called $what. Installed: ${apps.map { it.first }.distinct().sorted().take(90).joinToString(", ")}")
            name = best.first
            intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(best.second)
        }
        fun front() = service.rootInActiveWindow?.packageName?.toString()
        val home = service.packageManager.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)?.activityInfo?.packageName
        val wanted = intent.component?.packageName
        // On the way there the home screen can come by, which is not it yet.
        val before = setOf(last.app, front(), home, null)
        try { service.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)) }
        catch (_: ActivityNotFoundException) { throw Problem("nothing on this phone can open $what") }
        catch (_: SecurityException) { throw Problem("Android didn’t allow that") }
        // Wait for its window rather than for a fixed time.
        withTimeoutOrNull(5_000) { while (front().let { it in before && (it == null || it != wanted) }) delay(50) }
        return "opened $name"
    }

    private companion object {
        const val MOST = 300
        val SPACE = Regex("\\s+")
    }
}
