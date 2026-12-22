package com.dotmoon.moonwalk

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.util.Base64

/** What there is to see for something it keeps an eye on. */
interface Sight {
    /** Null while nobody can see the screen, such as on a locked phone. */
    suspend fun glance(): Screen?
    suspend fun glimpse(): Picture?
    /** The notifications that arrived while it was watching. */
    val notices: List<String>
    /** Waits until the phone is in use, so that nobody misses the news. */
    suspend fun present()
    fun now(): Long = System.nanoTime() / 1_000_000
}

/**
 * "Tell me when Ana writes back." Keeps an eye on the screen and on what arrives after the work is over, and speaks
 * up once it happened. Most looks stay on this phone. The AI only sees one when something changed, or when it said
 * it is worth looking again.
 */
class Watches(private val scope: CoroutineScope, private val sight: Sight, private val ask: suspend (JSONObject) -> JSONObject, private val tell: (JSONObject) -> Unit) {
    private val list = linkedMapOf<Int, String>()
    private var count = 0

    @Synchronized fun all(): List<String> = list.values.toList()
    @Synchronized fun stop(): Boolean = list.isNotEmpty().also { list.clear() }
    @Synchronized private fun what(id: Int) = list[id]
    @Synchronized private fun done(id: Int) = list.remove(id) != null
    @Synchronized private fun add(text: String): Int {
        val what = text.trim().split(Regex("\\s+")).joinToString(" ").take(300)
        if (what.isEmpty()) throw Problem("say what has to happen")
        list.entries.removeIf { it.value.equals(what, ignoreCase = true) }
        if (list.size >= MOST) throw Problem("already keeping an eye on $MOST things, which is all I can do; stop those first")
        list[++count] = what
        return count
    }

    /** `chat` shows which language they speak. */
    fun start(text: String, chat: JSONArray): String {
        val id = add(text)
        scope.launch {
            val news = keep(id, chat) ?: return@launch
            sight.present()
            // Told to stop in the meantime? Then it says nothing.
            if (done(id)) tell(Agent.event("news", news))
        }
        return "keeping an eye on it"
    }

    private suspend fun keep(id: Int, chat: JSONArray): String? {
        val started = sight.now()
        val pace = Pace()
        var sent = ""
        var failures = 0
        while (true) {
            delay(BLINK)
            val what = what(id) ?: return null
            if (sight.now() - started > TOO_LONG) return "I’ve been watching for twelve hours, so I stopped. Tell me if I should go on."
            val screen = sight.glance()
            val notices = sight.notices
            val shape = shape(screen, notices)
            if (!pace.due(shape, sight.now())) continue
            val page = screen?.let(Agent::describe) ?: "(The phone is locked.)"
            val blind = screen != null && screen.elements.count { it.name.isNotEmpty() } < 5
            val picture = if (blind) sight.glimpse()?.let { Base64.getEncoder().encodeToString(it.jpeg) } else null
            // Exactly the same as last time says nothing new.
            val now = "$page\n$notices\n$picture"
            if (now == sent) { pace.nothing(sight.now()); continue }
            val body = JSONObject().put("what", what).put("screen", page).put("notifications", JSONArray(notices)).put("chat", chat)
            if (picture != null) body.put("picture", JSONObject().put("jpeg", picture))
            sent = now
            try {
                val answer = ask(body)
                failures = 0
                if (answer.optBoolean("happened")) return answer.optString("say").trim().ifEmpty { "It’s done." }
                val next = answer.optLong("next", 60).coerceIn(15, 600) * 1000
                pace.asked(shape, if (blind) minOf(next, BLIND) else next, sight.now())
            } catch (e: Problem) {
                if (++failures >= MOST_FAILURES) return if (e.text == "offline") "I can’t keep an eye on it any more, because I can’t reach my AI." else e.text
                pace.asked(shape, 60_000, sight.now())
                // What it didn't get to see still counts as new.
                sent = ""
            }
        }
    }

    /** When to ask again. */
    class Pace {
        private var shape = ""
        private var asked: Long? = null
        private var next = 0L
        private var gap = SOON
        fun due(shape: String, now: Long): Boolean {
            val since = now - (asked ?: return true)
            return since >= next || shape != this.shape && since >= gap
        }
        fun asked(shape: String, next: Long, now: Long) {
            // Things that never sit still, like a chat, get asked about less and less.
            gap = if (asked != null && shape != this.shape) minOf(gap * 3 / 2, LATER) else SOON
            this.shape = shape; this.next = next; asked = now
        }
        fun nothing(now: Long) { asked = now }
    }

    companion object {
        const val MOST = 3
        /** How often it looks for itself. */
        const val BLINK = 3_000L
        /** The least time between two questions to the AI when things keep changing. It grows each time, up to the second. */
        const val SOON = 8_000L
        const val LATER = 60_000L
        /** A picture has no words to compare, so it asks at least this often. */
        const val BLIND = 120_000L
        const val TOO_LONG = 12 * 3_600_000L
        const val MOST_FAILURES = 10

        /** What there is apart from its numbers, so that counting up isn't news but "Done" is. */
        fun shape(screen: Screen?, notices: List<String>) =
            (screen?.elements.orEmpty().flatMap { listOf(it.name, it.value) } + screen?.title.orEmpty() + notices).joinToString("\n").filterNot(Char::isDigit)
    }
}
