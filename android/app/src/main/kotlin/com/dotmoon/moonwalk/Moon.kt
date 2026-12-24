package com.dotmoon.moonwalk

import android.Manifest.permission.ACCESS_COARSE_LOCATION
import android.Manifest.permission.RECORD_AUDIO
import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.location.LocationManager
import android.net.Uri
import android.os.Bundle
import android.os.CancellationSignal
import android.provider.Settings
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Base64
import kotlin.coroutines.resume

class MoonwalkApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Moon.wake(this)
    }
}

/** Whatever shows the page: the setup screen, or the island over everything. */
interface Host {
    val context: Context
    fun tell(event: JSONObject)
    fun solid(rects: JSONArray, modal: Boolean) {}
    suspend fun focus() {}
    fun unfocus() {}
    fun keyboard() {}
    suspend fun behind(width: Int, height: Int): ByteArray? = null
    /** The opening is over: from here on it lives around the camera. */
    fun home() {}
    fun quit() {}
}

/** Everything the page can ask for. The same words as in the Windows app. */
object Moon {
    private lateinit var app: Context
    private lateinit var file: File
    private lateinit var settings: JSONObject
    private lateinit var memory: Memory
    lateinit var net: Net private set
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val control = Control()
    private var chat = emptyList<JSONObject>()
    /** What you said since it last updated its notes. */
    private val unread = mutableListOf<String>()
    private var talk: Talk? = null
    /** The live conversation while it is being opened, and once it is there. */
    private var opening: Deferred<Live?>? = null
    private var line: Live? = null
    private var later: Job? = null
    private val turn = Mutex()
    /** How many live models failed a moment ago, and until when they are left alone. */
    private var skip = 0
    private var skipUntil = 0L
    private const val LIVE_MODELS = 2
    /** What it keeps an eye on. */
    val watches = Watches(scope, object : Sight {
        override suspend fun glance() = MoonService.now?.phone?.glance()
        override suspend fun glimpse() = MoonService.now?.phone?.glimpse()
        override val notices get() = MoonService.now?.notices.orEmpty()
        override suspend fun present() { while (MoonService.now?.absent != false) delay(1_000) }
    }, { net.watch(it) }, { MoonService.now?.tell(it) })

    fun wake(context: Context) {
        app = context
        file = File(app.filesDir, "settings.json")
        settings = JSONObject("""{"voice":true,"met":false,"wake":false,"memory":true,"weather":true,"side":"top","lang":"phone","mic":""}""")
        try { JSONObject(file.readText()).let { saved -> saved.keys().forEach { if (settings.has(it)) settings.put(it, saved.get(it)) } } } catch (_: Exception) {}
        memory = Memory(File(app.filesDir, "memory"))
        net = Net(BuildConfig.SERVER, BuildConfig.KEY, File(app.filesDir, "session"), ::browse, ::landing)
    }

    fun on(setting: String) = settings.optBoolean(setting)
    /** Follows the phone until you choose. The words are in app/ui/words.js. */
    private val portuguese get() = when (settings.optString("lang")) { "pt" -> true; "en" -> false; else -> BuildConfig.GIFT || java.util.Locale.getDefault().language == "pt" }
    /** Signed in, allowed and introduced: nothing left to set up. */
    val ready get() = MoonService.now != null && on("met") && net.saved() != null
    fun may(permission: String) = app.checkSelfPermission(permission) == PERMISSION_GRANTED

    private fun save() = file.writeText(settings.toString())
    fun set(name: String, value: Any) {
        if (!settings.has(name)) throw Problem("unknown setting")
        if (name == "memory") { unread.clear(); hangUp() }
        // The next conversation starts knowing whether anybody hears it.
        if (name == "voice") hangUp()
        settings.put(name, value)
        save()
    }

    /** Opens the browser as a sheet over Moonwalk. */
    private fun browse(link: String) {
        val sheet = Bundle().apply { putBinder("android.support.customtabs.extra.SESSION", null) }
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(link)).putExtras(sheet).putExtra("android.support.customtabs.extra.COLOR_SCHEME", 2)
        try { (SetupActivity.now ?: throw Problem("Open Moonwalk to sign in.")).startActivity(intent) }
        catch (_: android.content.ActivityNotFoundException) { throw Problem("I need a web browser to sign you in.") }
    }

    /** The page the browser shows after signing in. Everything it needs travels inside it. */
    private fun landing(worked: Boolean): ByteArray {
        fun bytes(name: String) = app.assets.open(name).use { it.readBytes() }
        fun base64(name: String) = Base64.getEncoder().encodeToString(bytes(name))
        val back = """<style>#back{position:fixed;inset:auto 0 max(3vh,24px);margin:auto;width:fit-content;padding:14px 26px;border-radius:99px;background:#fff;color:#000;font-weight:600;text-decoration:none}main{bottom:max(16vh,120px)}</style><a id="back" href="moonwalk://back">{{back}}</a><script>setTimeout(() => { location.href = 'moonwalk://back'; }, 2600)</script>"""
        val pt = portuguese
        val (title, text) = when {
            pt && worked -> "Pronto, entrou." to "O Moonwalk acordou. Voltando para ele."
            pt -> "Não deu certo." to "Volte para o Moonwalk e tente de novo."
            worked -> "You’re in." to "Moonwalk is awake. Taking you back."
            else -> "That didn’t work." to "Go back to Moonwalk and try again."
        }
        return (String(bytes("landing.html")) + back)
            .replace("/*MOON*/", String(bytes("moon.js")).replace("export ", ""))
            .replace("{{surface}}", base64("moon.webp"))
            .replace("{{font}}", base64("hanken-latin.woff2"))
            .replace("{{state}}", if (worked) "in" else "out")
            .replace("{{lang}}", if (pt) "pt-BR" else "en")
            .replace("{{title}}", title)
            .replace("{{text}}", text)
            .replace("{{by}}", if (pt) "Moonwalk, feito pela DotMoon" else "Moonwalk, made by DotMoon")
            .replace("{{back}}", if (pt) "Voltar ao Moonwalk" else "Back to Moonwalk")
            .toByteArray()
    }

    suspend fun invoke(host: Host, name: String, a: JSONObject): Any? = when (name) {
        "gift" -> if (!BuildConfig.GIFT) null else if (portuguese) "pt" else "en"
        "start" -> start(host)
        "sign_in" -> net.signIn(a.getString("provider")).json()
        "sign_out" -> { control.stop(Why.Asked); watches.stop(); forget(); net.signOut() }
        "ask" -> ask(host, a)
        "more" -> if (a.optBoolean("aside")) control.aside(a.getLong("id"), a.getString("text")) else control.hear(a.getLong("id"), a.getString("text"), a.getBoolean("done"))
        "answer" -> control.answer(a.getBoolean("yes"))
        "stop" -> control.stop(Why.Asked)
        "warm" -> warm(host, a)
        "talk" -> talk(a)
        "speak" -> net.speak(a.getString("text"))
        "listen" -> net.listen(Base64.getDecoder().decode(a.getString("bytes64")))
        "usage" -> net.usage()
        "set" -> set(a.getString("name"), a.get("value"))
        "notes" -> memory.read(who()).first.json().put("routines", JSONArray(memory.routines(who())))
        "forget" -> { hangUp(); memory.forgetRoutine(who(), a.getString("name")) }
        "watching" -> JSONArray(watches.all())
        "look_away" -> watches.stop()
        "erase" -> { forget(); memory.erase(who()) }
        "place" -> place()
        "solid" -> host.solid(a.getJSONArray("rects"), a.optBoolean("modal"))
        "focus" -> host.focus()
        "unfocus" -> host.unfocus()
        "keyboard" -> host.keyboard()
        "behind" -> host.behind(a.getInt("width"), a.getInt("height")) ?: throw Problem("no picture")
        "stage" -> if (a.optString("size") == "home") host.home() else Unit
        "setup" -> host.context.startActivity(Intent(app, SetupActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("intro", a.optBoolean("intro")))
        "allow" -> allow(host, a.getString("what"))
        "allowed" -> allowed()
        "newest" -> net.newest()?.first
        // Android installs it from the download, after asking.
        "update" -> net.newest()?.let { (_, link) -> host.context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        // The page of another DotMoon app.
        "visit" -> mapOf("pallow" to "pallow", "manilla" to "manilla", "something" to "discover#something")[a.getString("name")]?.let { host.context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://dotmoon.vercel.app/$it")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        "quit" -> host.quit()
        else -> throw Problem("unknown command $name")
    }

    /** The jobs its hands have nothing to do with: routines, and keeping an eye on things. */
    private fun own(step: Step): String? = when (step.action) {
        "save_routine" -> memory.saveRoutine(who(), step.text.orEmpty())
        "forget_routine" -> memory.forgetRoutine(who(), step.text.orEmpty())
        "tell_me_when" -> watches.start(step.text.orEmpty(), JSONArray(chat))
        "stop_watching" -> if (watches.stop()) "stopped" else throw Problem("there was nothing being watched")
        else -> null
    }
    private fun routines() = net.saved()?.email?.let(memory::routines).orEmpty()

    private fun who() = net.saved()?.email ?: throw Problem(SIGNED_OUT)
    fun allowed(): JSONObject = JSONObject().put("screen", MoonService.now != null).put("mic", may(RECORD_AUDIO)).put("place", may(ACCESS_COARSE_LOCATION))

    private suspend fun start(host: Host): JSONObject {
        val all = JSONObject().put("settings", JSONObject(settings.toString())).put("portuguese", portuguese).put("version", BuildConfig.VERSION_NAME).put("allowed", allowed())
        // The island doesn't wait for the internet to show up.
        if (host is MoonService) return all.put("user", net.saved()?.json())
        return try {
            net.restore()?.let { all.put("user", it.json()) } ?: all.put("providers", JSONArray(net.providers()))
        } catch (e: Problem) { all.put("providers", JSONArray()).put("error", e.text) }
    }

    private fun allow(host: Host, what: String) {
        when (what) {
            "screen" -> {
                // Lands on Moonwalk's row, and lights it up where the phone knows how.
                val us = "${app.packageName}/${MoonService::class.java.name}"
                val spot = Bundle().apply { putString(":settings:fragment_args_key", us) }
                host.context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).putExtra(":settings:fragment_args_key", us).putExtra(":settings:show_fragment_args", spot))
            }
            "info" -> host.context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", app.packageName, null)))
            "mic", "place" -> host.context.startActivity(Intent(app, AllowActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("what", if (what == "mic") RECORD_AUDIO else ACCESS_COARSE_LOCATION))
        }
    }

    private fun forget() { chat = emptyList(); unread.clear(); hangUp() }

    // ---------- live: one open line that hears you while you talk ----------

    private fun hangUp() {
        val old = opening
        opening = null
        line = null
        old?.let { scope.launch { it.await()?.close() } }
    }

    /** Opens the line early, so it is there by the time you are done. Nothing you say or do goes over it yet. */
    private fun warm(host: Host, a: JSONObject) {
        later?.cancel()
        if (opening?.isActive == true || line?.good == true) return settle()
        hangUp()
        val service = MoonService.now ?: return
        if (System.currentTimeMillis() > skipUntil) skip = 0
        val notes = if (on("memory")) net.saved()?.email?.let { memory.read(it).first } ?: Notes() else Notes()
        val body = JSONObject().put("sees", true).put("open", true).put("aloud", on("voice")).put("soul", JSONArray(notes.soul)).put("memory", JSONArray(notes.memory)).put("chat", JSONArray(chat)).put("routines", JSONArray(routines())).put("watching", JSONArray(watches.all()))
        a.optJSONObject("around")?.let { around -> around.keys().forEach { body.put(it, around.get(it)) } }
        opening = scope.async {
            var new: Live? = null
            while (new == null && skip < LIVE_MODELS) {
                try { new = Live(service.phone, net.live(body.put("skip", skip)), control, host::tell, ::own) } catch (_: Problem) { failed() }
            }
            new.also { line = it }
        }
        settle()
    }
    /** After a while of nothing, it hangs up. */
    private fun settle() {
        later?.cancel()
        later = scope.launch { delay(90_000); hangUp() }
    }
    private fun failed() { skip++; skipUntil = System.currentTimeMillis() + 60_000 }

    /** What you are saying under this number. An older one is over. */
    private fun talk(id: Long): Talk {
        val now = talk
        return if (now?.id == id) now else Talk(id).also { if (now != null && now.id > id) it.shut() else talk = it }
    }
    /** What the microphone hears, piece by piece, and what you type in between. Says whether it was in time. */
    private fun talk(a: JSONObject): Boolean {
        val now = talk(a.getLong("id"))
        var taken = true
        a.optString("bytes64").takeIf { it.isNotEmpty() }?.let { taken = now.hear(Base64.getDecoder().decode(it), a.optBoolean("speech")) }
        if (a.optBoolean("breath")) taken = now.breathe() && taken
        if (a.optBoolean("end")) taken = now.end() && taken
        a.optString("text").takeIf { it.isNotBlank() }?.let { taken = now.write(it) && taken }
        return taken
    }

    /** Does it over the live line. Null when there is none; `history` then holds what got done before it broke off. */
    private suspend fun talkLive(host: Host, hands: Hands, a: JSONObject, talk: Talk, history: JSONArray) = control.during(hands) {
        // The one before this has to let go of the line first.
        turn.withLock {
            repeat(LIVE_MODELS) {
                warm(host, a)
                val line = withTimeoutOrNull(5_000) { opening?.await() } ?: return@withLock null
                later?.cancel()
                try { return@withLock line.run(talk) }
                catch (e: Gone) {
                    failed()
                    for (i in 0 until e.history.length()) history.put(e.history.get(i))
                    // Another line can start over, but only while nothing has been done yet.
                    if (history.length() > 0) return@withLock null
                } finally { settle() }
            }
            null
        }
    }

    /** Without a live line, what you say becomes text first. The words keep coming while the work goes on. */
    private suspend fun write(talk: Talk) {
        while (true) {
            val news = talk.news.value
            if (talk.still) {
                talk.shut()
                val words = net.listen(talk.wav())
                if (words.isEmpty()) throw Problem("unheard")
                return control.hear(talk.id, words, true)
            }
            if (talk.pause) {
                talk.pause = false
                try { net.listen(talk.wav()).takeIf { it.isNotEmpty() }?.let { control.hear(talk.id, it, false) } } catch (_: Problem) { /* all of it follows at the end */ }
            }
            talk.news.first { it != news }
        }
    }

    private suspend fun ask(host: Host, a: JSONObject): JSONObject {
        val service = MoonService.now ?: throw Problem("I can’t reach the screen. Open Moonwalk and let me in again.")
        val person = if (on("memory")) net.saved()?.email else null
        val (notes, since) = person?.let(memory::read) ?: (Notes() to 0)
        val before = chat
        val id = a.getLong("id")
        val typed = a.optString("text").takeIf { it.isNotBlank() }
        val talk = talk(id)
        typed?.let(talk::write)
        control.takeDid()
        control.asked = typed.orEmpty()
        val (goal, answer, acted) = try { work(host, service, a, talk, typed, before, notes) } catch (e: Problem) {
            // Stopped halfway, it still has to know what to undo.
            val did = control.takeDid()
            if (did.isNotEmpty()) keep(control.asked, "(I was stopped before I was done.)", did)
            throw e
        }
        // Somebody was talking, but not to Moonwalk. That is none of its business, so nothing of it is kept.
        if (typed == null && !acted && answer.isEmpty()) return JSONObject().put("said", "").put("silent", true)
        keep(goal, answer, control.takeDid())
        // It takes notes now and then, or right away when you tell it something about yourself.
        if (person != null) {
            unread += goal
            if (unread.size >= 4 || Memory.worthNoting(goal)) {
                val body = JSONObject().put("said", unread.joinToString("\n")).put("before", JSONArray(before.map { it.optString("user") })).put("soul", JSONArray(notes.soul)).put("memory", JSONArray(notes.memory))
                unread.clear()
                scope.launch { try { note(person, net.remember(body), since) } catch (_: Problem) { /* it will notice again */ } }
            }
        }
        return JSONObject().put("said", answer)
    }

    /** Adds to the conversation so far. Only the newest work is kept in detail, because that is what "undo that" is about. */
    private fun keep(asked: String, said: String, did: List<String>) {
        val turn = JSONObject().put("user", asked).put("moonwalk", said)
        if (did.isNotEmpty()) { chat.forEach { it.remove("did") }; turn.put("did", JSONArray(did)) }
        chat = (chat + turn).takeLast(8)
    }

    private suspend fun work(host: Host, service: MoonService, a: JSONObject, talk: Talk, typed: String?, before: List<JSONObject>, notes: Notes): Done {
        val history = JSONArray()
        talkLive(host, service.phone, a, talk, history)?.let { return it }
        return coroutineScope {
            val writer = if (typed == null) launch { write(talk) } else null.also { talk.shut() }
            val words = if (typed != null) Words(talk.id, typed, true) else control.during(service.phone) { control.words.first { it.id == talk.id && it.text.isNotEmpty() } }
            val request = Request(talk.id, words.text, words.done, JSONArray(before), notes, a.optJSONObject("around") ?: JSONObject(), history, routines(), watches.all())
            val (asked, said) = Agent(service.phone, net::think, control, ::own, host::tell).run(request)
            writer?.cancel()
            Done(asked, said, true)
        }
    }

    private fun note(person: String, answer: JSONObject, since: Int) {
        if (!on("memory")) return
        val list = answer.optJSONArray("notes") ?: return
        memory.edit(person, (0 until list.length()).mapNotNull { list.optJSONObject(it) }.map {
            Edit(it.optString("file"), if (it.isNull("line")) null else it.optInt("line"), if (it.isNull("text")) null else it.optString("text"))
        }, since)
    }

    /** Roughly where the phone is. The page rounds it to about ten kilometres before it goes anywhere. */
    private suspend fun place(): JSONObject {
        if (!may(ACCESS_COARSE_LOCATION)) throw Problem("not allowed")
        val finder = app.getSystemService(LocationManager::class.java)
        val ways = finder.getProviders(true)
        val known = ways.mapNotNull { try { finder.getLastKnownLocation(it) } catch (_: SecurityException) { null } }.maxByOrNull { it.time }
        val spot = known?.takeIf { System.currentTimeMillis() - it.time < 3 * 3_600_000 } ?: withTimeoutOrNull(10_000) {
            val way = ways.firstOrNull { it == LocationManager.NETWORK_PROVIDER } ?: ways.firstOrNull() ?: return@withTimeoutOrNull null
            suspendCancellableCoroutine { waiting ->
                val cancel = CancellationSignal().also { c -> waiting.invokeOnCancellation { c.cancel() } }
                try { finder.getCurrentLocation(way, cancel, app.mainExecutor) { if (waiting.isActive) waiting.resume(it) } }
                catch (_: SecurityException) { waiting.resume(null) }
            }
        } ?: known ?: throw Problem("no place")
        return JSONObject().put("lat", spot.latitude).put("lon", spot.longitude)
    }
}
