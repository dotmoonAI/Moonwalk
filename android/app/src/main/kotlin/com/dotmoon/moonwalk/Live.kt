package com.dotmoon.moonwalk

import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ReceiveChannel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.selects.onTimeout
import kotlinx.coroutines.selects.select
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.Base64

/** One thing you want, while you are still saying it. The sound is 16-bit, 16,000 samples a second. */
class Talk(val id: Long) {
    private val sound = ByteArrayOutputStream()
    /** What you typed in between. */
    val typed = mutableListOf<String>()
    /** Goes up with everything that happens here. */
    val news = MutableStateFlow(0)
    /** You are making words right now. */
    var speaking = false
        private set
    /** You said something since the last time it was its turn. */
    var fresh = false
    /** A little pause: its turn. */
    var pause = false
    /** You have been quiet long enough to mean it. */
    var still = false
        private set
    /** Goes up with everything you say, so whoever waits for you to finish can't miss it. */
    var said = 0
        private set
    /** Nothing more is added to this one. */
    var closed = false
        private set
    val length get() = sound.size()

    /** Says whether it was in time. Afterwards it belongs to the next thing you want. */
    private fun change(how: () -> Unit): Boolean { if (closed) return false; how(); news.value++; return true }
    fun hear(bytes: ByteArray, speech: Boolean) = change { sound.write(bytes); if (speech) { said++; speaking = true; fresh = true; pause = false; still = false } }
    fun breathe() = change { speaking = false; if (fresh) pause = true }
    /** That was all, for now. */
    fun end() = change { speaking = false; still = true; if (fresh) pause = true }
    fun write(line: String) = change { typed += line; speaking = false; still = true; if (fresh) pause = true }
    /** Nothing is left to do about it. If you just said something more, it goes on after all. */
    fun close(): Boolean { closed = !fresh && !speaking; return closed }
    fun shut() { closed = true }
    /** You went on, or you have been quiet long enough. Says whether you are quiet. */
    suspend fun quiet(since: Int): Boolean = withTimeoutOrNull(3_000) {
        news.first { said != since || speaking || still }
        said == since && !speaking
    } ?: true
    fun from(start: Int): ByteArray = sound.toByteArray().let { it.copyOfRange(start.coerceAtMost(it.size), it.size) }
    /** The same sound as a file. */
    fun wav(): ByteArray {
        val data = sound.toByteArray()
        val head = java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        head.put("RIFF".toByteArray()).putInt(36 + data.size).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(1)
            .putInt(16_000).putInt(32_000).putShort(2).putShort(16).put("data".toByteArray()).putInt(data.size)
        return head.array() + data
    }
}

/** What came of it. Nothing said and nothing done means it wasn't meant for Moonwalk. */
data class Done(val words: String, val said: String, val acted: Boolean)

/** An open line to a model that hears, thinks and talks at the same time. */
interface Line {
    fun send(message: JSONObject)
    /** Closes when the line does. */
    val messages: ReceiveChannel<JSONObject>
    val open: Boolean
    fun close()
}

/** The live line is gone, or was never there. Whoever takes over gets what was already done. */
class Gone(val history: JSONArray) : Exception()

/**
 * One conversation over an open line, both ways at once. It hears you while it works and talks, sees the screen as it changes,
 * and gets a turn at every little pause you take. The same as in app/src/live.rs.
 */
class Live(
    private val hands: Hands, private val line: Line, private val control: Control, private val tell: (JSONObject) -> Unit, private val own: Own = { null },
    /** In thousandths of a second. */
    private val now: () -> Long = { System.nanoTime() / 1_000_000 },
) {
    /** What it was last shown, so the same screen isn't sent twice. */
    private var shown = ""
    /** It chose to stay quiet and nobody answered that, so the end of that turn comes when somebody talks again. */
    private var owes = false
    private val opened = now()
    var closed = false
        private set
    /** Its key works for a quarter of an hour, so it moves on a little before that. */
    val good get() = !closed && line.open && now() - opened < 11 * 60_000

    fun close() { closed = true; line.close() }

    /** Works on what you want until it is done and you are quiet. Stopping it ends the conversation. */
    suspend fun run(talk: Talk): Done {
        try {
            return Turn(talk).run()
        } catch (e: Throwable) {
            // It may be in the middle of anything, so the next request starts a new conversation.
            close()
            throw e
        }
    }

    /** What its hands or eyes were busy with. */
    private sealed class Came {
        class Did(val step: Step, val result: String, val screen: Screen) : Came()
        class Not(val why: String) : Came()
        class Look(val shot: Picture?) : Came()
        class Glance(val screen: Screen?, val shot: Picture?) : Came()
        class After(val shot: Picture?) : Came()
    }
    /** Steps it asked for in one go. They are answered together. */
    private class Batch(val calls: ArrayDeque<JSONObject>) {
        var now: JSONObject? = null
        val answers = mutableListOf<Pair<JSONObject, String>>()
        /** It pressed somewhere in a picture, so it wants to see what that did. */
        var poked = false
        /** You talked over it, so nobody waits for the answer. */
        var off = false
    }

    private inner class Turn(private val talk: Talk) {
        private val history = JSONArray()
        private var screen = Screen("", "", emptyList())
        /** The controls as it knows them, by their ids. */
        private var plan = emptyList<Element>()
        private val words = mutableListOf<String>()
        private var said = ""
        /** Its voice, kept back until you are done talking. */
        private val held = mutableListOf<String>()
        private var spoke = false
        /** What it said was on the way to something. What it says next is a new line. */
        private var lineOver = false
        /** It worked by picture since it was last asked whether all of it is there. */
        private var drew = false
        private var checks = 0
        private var checking = false
        /** What it had said before it was asked. */
        private var kept = ""
        /** You have the word. Your recording is on its way to it, up to `sent`. */
        private var open = false
        private var sent = 0
        private var read = 0
        /** It is its turn, since `handed`. */
        private var busy = false
        private var handed = now()
        private var reacted = true
        /** It showed some sign of life in this turn. */
        private var alive = false
        /** It has said or done something in this turn. */
        private var answered = false
        /** What still comes belongs to something it was interrupted in. Whether it was answering back then. */
        private var stale: Boolean? = null
        /** Steps that went through while you talked over it. */
        private val lost = mutableListOf<String>()
        private val batches = ArrayDeque<Batch>()
        private var blink = now()
        private var blind = false
        private var steps = 0
        /** A picture it should get with the next answer. */
        private var shot: Picture? = null
        /** The last picture it got. */
        private var seen: Picture? = null
        /** Until when it may say nothing at all. */
        private var quiet: Long? = null
        private var last = now()

        @OptIn(ExperimentalCoroutinesApi::class)
        suspend fun run(): Done = coroutineScope {
            // What came after the last one was over is about nothing any more.
            while (line.messages.tryReceive().isSuccess) { /* gone */ }
            screen = hands.look()
            plan = screen.elements
            // A line that broke may have heard some of this already. This one hasn't.
            talk.run { if (length > 0) fresh = true; pause = fresh && !speaking }
            val news = Channel<Unit>(Channel.CONFLATED)
            val ears = launch { talk.news.collect { news.trySend(Unit) } }
            var job: Deferred<Came>? = null
            try {
                tell(Agent.event("thinking"))
                while (true) {
                    if (next(job != null) && talk.close()) break
                    if (job == null) job = start()?.let { async { it() } }
                    val working = job
                    var gone = false
                    select<Unit> {
                        line.messages.onReceiveCatching { if (it.isSuccess) { hear(it.getOrThrow()); watch() } else gone = true }
                        news.onReceive { last = now() }
                        working?.onAwait?.invoke { job = null; finish(it) }
                        onTimeout((wakes(working != null) - now()).coerceAtLeast(0)) { gone = overdue(working != null) }
                    }
                    if (gone) { if (spoke || checks > 0) { talk.shut(); break } else throw Gone(history) }
                }
                Done(words.joinToString(" "), if (lineOver) kept else said.trim(), history.length() > 0)
            } finally {
                ears.cancel()
                job?.cancel()
                hands.working(false)
            }
        }

        /** Once it is working, it may think a little longer about what is next. */
        private fun watch() { quiet = if (busy) now() + (if (steps > 0 && !checking) 2 * QUIET else QUIET) else null }
        /** It has begun to answer, so its step is on the way. Your words wait a little for it, because they would take it back. */
        private val grace get() = if (said.isEmpty()) GRACE else STEP
        /** Somebody is talking or working, so the screen matters. */
        private val awake get() = !blind && (open || busy)

        /** When to look up again even if nothing happens. */
        private fun wakes(working: Boolean) = listOfNotNull(
            quiet.takeIf { !working } ?: (now() + PATIENCE),
            (handed + grace).takeIf { busy && !reacted && talk.fresh },
            blink.takeIf { !working && awake },
        ).min()
        /** It has been silent for too long. */
        private fun overdue(working: Boolean): Boolean {
            if (working) return false
            if (now() - last >= PATIENCE) return true
            if (now() < (quiet ?: return false)) return false
            // It heard you, and chose to say nothing: that wasn't meant for it.
            if (alive && !spoke && batches.isEmpty()) { busy = false; quiet = null; return false }
            return true
        }

        /** Sends whatever it is time for. Says whether everything is done. */
        private fun next(working: Boolean): Boolean {
            if (!talk.speaking) release()
            if (talk.fresh) {
                if (!open) {
                    if (busy && !reacted && now() - handed < grace) return false
                    begin()
                }
                flow()
                if (talk.pause) hand()
                return false
            }
            if (open) { flow(); return false }
            talk.typed.getOrNull(read)?.let {
                read++
                words += it
                control.asked = words.joinToString(" ")
                begin()
                hand("finished", "They typed: $it")
                return false
            }
            return !busy && !working && batches.isEmpty() && talk.still && !check()
        }

        /** Asks whether all of it is there, after work that only a picture can show. Says whether it asked. */
        private fun check(): Boolean {
            if (!drew || checks == MOST_CHECKS || said.trimEnd().endsWith('?')) return false
            val last = if (lineOver) "" else said.trim()
            begin()
            hand("check", CHECK)
            // Whatever it says now is new, and if it stays silent the last words were the answer.
            drew = false; checking = true; lineOver = true; kept = last
            checks++
            watch()
            return true
        }

        /** You start. Whatever it was in the middle of is over. */
        private fun begin() {
            open = true
            if (owes) { owes = false; stale = true } else if (busy) stale = answered
            busy = false; quiet = null
            held.clear()
            // The step it had just decided on still goes through, and it hears about that. What it planned after it is off.
            batches.forEachIndexed { i, batch ->
                batch.off = true
                while (batch.calls.size > if (i == 0 && batch.now == null) 1 else 0) batch.calls.removeLast()
            }
            // From here on it may be you who touches the screen.
            if (talk.speaking) hands.working(false)
            blink = now()
            line.send(input("activityStart", JSONObject()))
        }

        private fun flow() {
            val sound = talk.from(sent)
            // Long recordings go in pieces of a second.
            for (at in sound.indices step 32_000) line.send(input("audio", blob("audio/pcm;rate=16000", sound.copyOfRange(at, minOf(at + 32_000, sound.size)))))
            sent += sound.size
        }

        /** Its turn. */
        private fun hand(tag: String = "", text: String = "") {
            val page = page()
            val done = if (lost.isEmpty()) "" else "[already done: ${lost.joinToString("; ")}]"
            lost.clear()
            val parts = listOf(done, text, if (tag.isEmpty()) "" else "[$tag]", if (page == shown) "" else page).filter { it.isNotEmpty() }
            if (parts.isNotEmpty()) line.send(input("text", parts.joinToString("\n")))
            line.send(input("activityEnd", JSONObject()))
            shown = page
            plan = screen.elements
            talk.fresh = false; talk.pause = false
            last = now()
            open = false; busy = true; answered = false; reacted = false; alive = false; handed = now()
            if (lineOver) kept = ""
            spoke = false; lineOver = false
            said = ""
            held.clear()
            watch()
        }
        private fun page() = Agent.describe(screen).take(MOST)

        /** You are quiet, so it may talk. */
        private fun release() {
            if (held.isEmpty()) return
            held.toList().also { held.clear() }.forEach(::play)
            if (said.isNotEmpty()) tell(Agent.event("saying", said.trim()))
        }
        private fun play(sound: String) { spoke = true; tell(JSONObject().put("kind", "sound").put("bytes64", sound)) }

        private fun hear(message: JSONObject) {
            val content = message.optJSONObject("serverContent")
            val over = content?.optBoolean("turnComplete") == true
            val yours = content?.optJSONObject("inputTranscription")?.optString("text")?.trim()?.takeIf { it.isNotEmpty() }
            if (yours != null) {
                words += yours
                control.asked = words.joinToString(" ")
                tell(Agent.event("heard", control.asked))
            }
            stale?.let { answering ->
                // The end of the turn you talked over can still come after your new words. That isn't the answer to them.
                if (over) { stale = null; return }
                // Had it said nothing yet back then? Then there may be no such end, and this is about the new words already.
                if (open || content?.optBoolean("interrupted") == true || answering && yours == null) return
                stale = null
            }
            // Nothing is its turn while you have the word.
            if (open) return
            alive = true
            val calls = message.optJSONObject("toolCall")?.optJSONArray("functionCalls")?.let { a -> List(a.length(), a::getJSONObject) }
            if (calls != null || content?.has("modelTurn") == true || content?.has("outputTranscription") == true) answered = true
            last = now()
            if (calls != null && calls.all { it.optString("name") == "let_them_talk" }) {
                // That wasn't meant for it, or you aren't done yet.
                owes = true
                busy = false; reacted = true; quiet = null
                return
            }
            if (calls != null) {
                // It talked while working, so it isn't done.
                spoke = false; lineOver = true; checking = false; reacted = true
                kept = ""
                batches += Batch(ArrayDeque(calls))
            }
            if (content == null) return
            content.optJSONObject("modelTurn")?.optJSONArray("parts")?.let { parts ->
                for (i in 0 until parts.length()) {
                    val sound = parts.optJSONObject(i)?.optJSONObject("inlineData")?.optString("data").orEmpty()
                    if (sound.isNotEmpty()) if (talk.speaking) held += sound else play(sound)
                }
            }
            content.optJSONObject("outputTranscription")?.optString("text")?.takeIf { it.isNotEmpty() }?.let {
                if (lineOver) { lineOver = false; said = "" }
                said += it
                tell(Agent.event("saying", said.trim()).put("held", talk.speaking))
            }
            if (over) { busy = false; reacted = true; quiet = null }
        }

        // ---------- its hands and eyes ----------

        /** The next thing for its hands, or for its eyes when those are free. */
        private fun start(): (suspend () -> Came)? {
            while (true) {
                val batch = batches.firstOrNull() ?: break
                val call = batch.calls.removeFirstOrNull()
                if (call != null) {
                    batch.now = call
                    val (job, why) = prepare(call)
                    if (job != null) return job
                    batch.answers += call to why
                } else if (batch.poked && shot == null && !batch.off) {
                    batch.poked = false
                    return { Came.After(hands.photograph()) }
                } else reply()
            }
            if (!awake || now() < blink) return null
            blink = now() + BLINK
            // Reading all the controls takes longer than a picture, so that is for when you have the word.
            val reads = open
            return { Came.Glance(if (reads) hands.look() else null, hands.photograph()) }
        }

        /** Tells it how that went. */
        private fun reply() {
            val batch = batches.removeFirst()
            if (batch.off) return
            val page = page()
            val answers = JSONArray()
            batch.answers.forEachIndexed { i, (call, text) ->
                val result = JSONObject().put("result", text)
                val answer = JSONObject().put("id", call.opt("id")).put("name", call.optString("name")).put("response", result)
                if (i == batch.answers.size - 1) {
                    if (page != shown) { result.put("screen", page); shown = page }
                    shot?.let { answer.put("parts", JSONArray().put(JSONObject().put("inlineData", blob("image/jpeg", it.jpeg)))); seen = it }
                    shot = null
                }
                answers.put(answer)
            }
            plan = screen.elements
            line.send(JSONObject().put("toolResponse", JSONObject().put("functionResponses", answers)))
            // From here on silence is no choice any more: it has to say how it went, or that it is done.
            alive = false
            watch()
            tell(Agent.event("thinking"))
        }

        /** Gets a step ready to be done, or says why it can't be. */
        private fun prepare(call: JSONObject): Pair<(suspend () -> Came)?, String> {
            if (++steps > MOST_STEPS) throw Problem("That took too many steps, so I stopped. Try a smaller piece of it.")
            var step = Agent.step(JSONObject(call.optJSONObject("args")?.toString() ?: "{}").put("do", call.optString("name")))
            // It points in thousandths of the picture.
            step = step.copy(x = step.x?.let { x -> seen?.let { x * it.width / 1000 } }, y = step.y?.let { y -> seen?.let { y * it.height / 1000 } })
            if (step.action == "drag") {
                val size = seen ?: return null to "failed: look first, and drag in that picture"
                val lines = try { Agent.strokes(step.text.orEmpty()) } catch (e: Problem) { return null to "failed: ${e.text}" }
                step = step.copy(text = lines.joinToString("; ") { line -> line.joinToString(" ") { (x, y) -> "${x * size.width / 1000},${y * size.height / 1000}" } })
            }
            // The screen may have moved on since it was told, so each step finds its control again.
            step.id?.let { id ->
                if (id !in plan.indices) return null to "failed: there is no $id on this screen"
                step = step.copy(id = find(plan[id], id) ?: return null to "not done: the screen changed")
            }
            val before = screen
            val element = step.id?.let { before.elements[it] }
            tell(Agent.event("doing", Agent.label(step, before)))
            if (step.action == "look") return suspend { Came.Look(hands.photograph()) } to ""
            // Half a sentence is enough for most things, but not for what is hard to take back.
            val sure = Safety.early(step, element, before.app)
            val since = talk.said
            return suspend {
                if (!sure && !talk.quiet(since)) Came.Not("not done: they went on talking")
                else {
                    control.allow(step, element, before, hands, tell)
                    if (!talk.speaking) hands.working(true)
                    val result = try { own(step) ?: hands.act(step) } catch (e: Problem) { "failed: ${e.text}" }
                    Came.Did(step, result, hands.settle())
                }
            } to ""
        }

        /** Something its hands or eyes were busy with is over. */
        private fun finish(came: Came) {
            if (came !is Came.Glance) { last = now(); watch() }
            val result = when (came) {
                is Came.Glance -> {
                    came.screen?.let { screen = it }
                    val new = came.shot
                    if (new == null) blind = true
                    else if (seen?.jpeg?.contentEquals(new.jpeg) != true) { line.send(input("video", blob("image/jpeg", new.jpeg))); seen = new }
                    return
                }
                is Came.After -> { shot = came.shot; came.shot?.let { seen = it }; return }
                is Came.Look -> { shot = came.shot; came.shot?.let { seen = it }; if (shot != null) "here is the picture" else "could not take a picture" }
                is Came.Not -> came.why
                is Came.Did -> {
                    control.did(came.step, screen, came.result)
                    screen = came.screen
                    val byPicture = came.step.action == "drag" || came.step.id == null && came.step.x != null
                    if (byPicture) drew = true
                    batches.firstOrNull()?.let {
                        if (byPicture) it.poked = true
                        if (it.off) lost += "${it.now?.optString("name")} ${it.now?.opt("args") ?: "{}"}"
                    }
                    history.put(JSONObject().put("say", "").put("steps", JSONArray().put(came.step.json())).put("results", JSONArray().put(came.result)))
                    came.result
                }
            }
            batches.firstOrNull()?.let { batch -> batch.now?.let { batch.answers += it to result } }
        }

        private fun find(wanted: Element?, id: Int): Int? {
            fun same(e: Element?) = e != null && wanted != null && e.role == wanted.role && e.name == wanted.name
            return if (same(screen.elements.getOrNull(id))) id else screen.elements.indices.singleOrNull { same(screen.elements[it]) }
        }
    }

    companion object {
        const val MOST_STEPS = 150
        /** How long it may say nothing at all when it is its turn. Normally the first sign comes within a second. */
        const val QUIET = 6_000L
        /** Your next words wait this long for its first sign, because they would take its answer back. */
        const val GRACE = 800L
        const val STEP = 1_800L
        /** While you talk or it works, it sees the screen this often. */
        const val BLINK = 1_000L
        const val PATIENCE = 60_000L
        /** It sometimes stops in the middle of a drawing, so it is asked once it goes quiet. */
        const val CHECK = "Compare the newest picture with what they asked for. If a part is still missing or went wrong, carry on right now with the next tool call. If all of it is there, stay completely silent."
        const val MOST_CHECKS = 3
        /** The most of a screen it reads, in letters. */
        const val MOST = 16_000

        private fun input(what: String, value: Any) = JSONObject().put("realtimeInput", JSONObject().put(what, value))
        private fun blob(type: String, bytes: ByteArray) = JSONObject().put("mimeType", type).put("data", Base64.getEncoder().encodeToString(bytes))
    }
}
