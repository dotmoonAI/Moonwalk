package com.dotmoon.moonwalk

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager
import android.window.OnBackInvokedDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

/** What the icon opens. Once everything is set up there is nothing to open: it just calls the island. */
class OpenActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (Moon.ready) MoonService.now?.summon()
        else startActivity(Intent(this, SetupActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        finish()
    }
}

/** Asks Android's own question about the microphone or the location. */
class AllowActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (state == null) requestPermissions(arrayOf(intent.getStringExtra("what") ?: return finish()), 1)
    }
    override fun onRequestPermissionsResult(code: Int, names: Array<out String>, results: IntArray) {
        val news = JSONObject().put("kind", "allowed").put("allowed", Moon.allowed())
        // Said no twice? Then Android stops asking, and only its settings can change it.
        if (names.any { !Moon.may(it) && !shouldShowRequestPermissionRationale(it) }) news.put("blocked", true)
        SetupActivity.now?.tell(news)
        MoonService.now?.tell(news)
        finish()
    }
}

/** The opening: signing in, letting it use the screen, and the introduction. */
class SetupActivity : Activity(), Host {
    override val context: Context get() = this
    private var page: Page? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        now = this
        window.setDecorFitsSystemWindows(false)
        window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS }
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { moveTaskToBack(true) }
        open()
    }
    private fun open() {
        page?.destroy()
        val facts = MoonService.facts(windowManager.maximumWindowMetrics, resources.displayMetrics.density, true).put("intro", intent.getBooleanExtra("intro", false))
        page = Page(this, facts) { page = null; finish() }.also { setContentView(it, android.view.ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT)) }
    }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Coming back from the browser changes nothing here: the sign-in finishes by itself.
        if (intent.action != Intent.ACTION_VIEW) { setIntent(intent); open() }
    }
    override fun onResume() {
        super.onResume()
        page?.onResume()
        tell(JSONObject().put("kind", "allowed").put("allowed", Moon.allowed()))
    }
    override fun onPause() { page?.onPause(); super.onPause() }
    override fun onDestroy() { if (now == this) now = null; page?.destroy(); super.onDestroy() }

    /** Android just let it use the screen, so it comes back from the settings by itself. */
    fun permitted() {
        startActivity(Intent(this, SetupActivity::class.java).setAction(Intent.ACTION_VIEW).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP))
    }

    override fun tell(event: JSONObject) { page?.tell(event) }
    override fun home() {
        MoonService.now?.appear(hello = true)
        Moon.scope.launch { delay(700); quit() }
    }
    @Suppress("DEPRECATION")
    override fun quit() { finishAndRemoveTask(); overridePendingTransition(0, android.R.anim.fade_out) }

    companion object { var now: SetupActivity? = null; private set }
}
