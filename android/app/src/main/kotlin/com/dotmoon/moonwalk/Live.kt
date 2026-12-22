package com.dotmoon.moonwalk

import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ReceiveChannel
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.Base64

/** One thing you say, while you are still saying it. The sound is 16-bit, 16,000 samples a second. */
class Talk(val id: Long) {
    private val sound = ByteArrayOutputStream()
    /** Goes up with everything that happens here. */
    val news = MutableStateFlow(0)
    /** You said something since the last time it was asked to act. */
    var fresh = false
    /** A good moment to act on what is there: a breath, or a long sentence. */
    var pause = false
    var ended = false
        private set
    /** All of it is there, and it has all been heard. */
    val settled get() = ended && !fresh
    val length get() = sound.size()

    fun hear(bytes: ByteArray, speech: Boolean) { sound.write(bytes); if (speech) fresh = true; news.value++ }
    fun breathe() { pause = true; news.value++ }
    fun end() { ended = true; news.value++ }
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
 * One conversation over an open line. It hears you while you talk, takes the steps that are already certain, and answers in
 * its own voice. When it acted before you finished, it hears the recording from its beginning again, so no word gets lost.
 */
class Live(private val hands: Hands, private val line: Line, private val control: Control, private val tell: (JSONObject) -> Unit, private val own: Own = { null }) {
    /** What it was last shown, so the same screen isn't sent twice. */
    private var shown = ""
    private val opened = System.nanoTime()
    var closed = false
        private set
    /** Its key works for a quarter of an hour, so it moves on a little before that. */
    val good get() = !closed && line.open && System.nanoTime() - opened < 11 * 60_000_000_000

    fun close() { closed = true; line.close() }

    /** Works on what you say, or what you typed, until it is done. Returns your words and the answer. Stopping it ends the conversation. */
    suspend fun run(talk: Talk?, typed: String?): Pair<String, String> {
        try {
            return Turn(talk, typed).run()
        } catch (e: Throwable) {
            // It may be in the middle of anything, so the next request starts a new conversation.
            close()
            throw e
        }
    }

    private inner class Turn(private val talk: Talk?, private val typed: String?) {
        private val history = JSONArray()
        private var screen = Screen("", "", emptyList())
        private var words = typed.orEmpty()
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
        /** Your recording is on its way to it, up to `sent`. */
        private var open = false
        private var sent = 0
        /** It is thinking or working. */
        private var busy = false
        /** What still comes belongs to something it was interrupted in. */
        private var stale = false
        private var told = false
        private var steps = 0
        /** A picture it should get with the next answer. */
        private var shot: Picture? = null
        /** The last picture it got. */
        private var seen: Picture? = null
        /** It pressed somewhere in a picture, so it wants to see what that did. */
        private var poked = false
        private var quiet: Job? = null
        private var watch = {}

        /** Nothing that comes after this can change what they want. */
        private val sure get() = talk == null || talk.settled

        suspend fun run(): Pair<String, String> = coroutineScope {
            screen = hands.look()
            val news = Channel<JSONObject?>(Channel.UNLIMITED)
            val ears = launch {
                try { for (message in line.messages) news.trySend(message) } finally { news.close() }
            }
            // Once it is its turn, silence means something broke.
            watch = { quiet?.cancel(); quiet = if (busy) launch { delay(if (steps > 0 && !checking) 2 * QUIET else QUIET); news.close() } else null }
            // A line that broke may have heard some of this already. This one hasn't.
            talk?.run { if (length > 0) fresh = true }
            val mouth = talk?.let { launch { it.news.collect { news.trySend(null) } } }
            try {
                tell(Agent.event("thinking"))
                while (!next()) {
                    val message = withTimeoutOrNull(60_000) { news.receiveCatching() }
                    if (message == null || message.isClosed) { if (spoke || checks > 0) break else throw Gone(history) }
                    message.getOrNull()?.let { quiet?.cancel(); hear(it); watch() }
                }
                words to if (lineOver) kept else said.trim()
            } finally {
                quiet?.cancel()
                ears.cancel()
                mouth?.cancel()
            }
        }

        /** Sends whatever it is time for. Says whether everything is done. */
        private fun next(): Boolean {
            if (sure) release()
            if (busy) {
                // It answered half a sentence, and you went on.
                if (held.isEmpty() || talk == null || !talk.fresh) return false
                stale = true
                rest()
                forget()
            }
            if (talk == null) {
                if (told) return !check()
                begin()
                hand("finished", "They typed: $typed")
                return false
            }
            if (!open && talk.fresh) { begin(); sent = 0 }
            if (open) {
                flow(talk)
                if (talk.ended) hand("finished") else if (talk.pause) hand("still talking")
                return false
            }
            if (!talk.ended) return false
            if (told || spoke) return !check()
            begin()
            hand("finished")
            return false
        }

        /** Asks whether all of it is there, after work that only a picture can show. Says whether it asked. */
        private fun check(): Boolean {
            if (!drew || checks == MOST_CHECKS || said.trimEnd().endsWith('?')) return false
            val last = if (lineOver) "" else said.trim()
            begin()
            hand("check", CHECK)
            // Whatever it says now is new, and if it stays silent the last words were the answer.
            drew = false; checking = true; told = true; lineOver = true; kept = last
            checks++
            watch()
            return true
        }

        private fun begin() { open = true; line.send(input("activityStart", JSONObject())) }

        private fun flow(talk: Talk) {
            val sound = talk.from(sent)
            // Long recordings go in pieces of a second.
            for (at in sound.indices step 32_000) line.send(input("audio", blob("audio/pcm;rate=16000", sound.copyOfRange(at, minOf(at + 32_000, sound.size)))))
            sent += sound.size
        }

        /** Its turn. */
        private fun hand(tag: String, text: String = "") {
            val now = Agent.describe(screen).take(MOST)
            line.send(input("text", listOf(text, "[$tag]", if (now == shown) "" else now).filter { it.isNotEmpty() }.joinToString("\n")))
            line.send(input("activityEnd", JSONObject()))
            shown = now
            open = false
            busy = true
            told = tag == "finished"
            talk?.run { fresh = false; pause = false }
            forget()
            watch()
            // From here on a touch means stop.
            if (sure) hands.working(true)
        }

        /** Its turn is over. A breath you took during it says nothing about now. */
        private fun rest() { busy = false; talk?.pause = false }
        private fun forget() { said = ""; held.clear() }

        /** You are done, so it may talk. */
        private fun release() {
            if (held.isEmpty()) return
            held.forEach(::play)
            held.clear()
            if (said.isNotEmpty()) tell(Agent.event("saying", said))
        }
        private fun play(sound: String) { spoke = true; tell(JSONObject().put("kind", "sound").put("bytes64", sound)) }

        private suspend fun hear(message: JSONObject) {
            val content = message.optJSONObject("serverContent")
            if (stale) { if (content?.optBoolean("turnComplete") == true) stale = false; return }
            message.optJSONObject("toolCall")?.optJSONArray("functionCalls")?.let { work(it) }
            if (content == null) return
            content.optJSONObject("inputTranscription")?.optString("text")?.takeIf { it.isNotBlank() }?.let {
                words = it.trim()
                control.asked = words
                tell(Agent.event("heard", words))
            }
            content.optJSONObject("modelTurn")?.optJSONArray("parts")?.let { parts ->
                for (i in 0 until parts.length()) {
                    val sound = parts.optJSONObject(i)?.optJSONObject("inlineData")?.optString("data").orEmpty()
                    if (sound.isNotEmpty()) if (sure) play(sound) else held += sound
                }
            }
            content.optJSONObject("outputTranscription")?.optString("text")?.takeIf { it.isNotEmpty() }?.let {
                if (lineOver) { lineOver = false; said = "" }
                said += it
                if (sure) tell(Agent.event("saying", said.trim()))
            }
            if (content.optBoolean("turnComplete")) { rest(); said = said.trim() }
        }

        /** Does what it asked for, one thing after the other, and tells it how that went. */
        private suspend fun work(calls: JSONArray) {
            // It talked while working, so it isn't done.
            spoke = false
            lineOver = true
            checking = false
            kept = ""
            val answers = JSONArray()
            val before = screen
            for (i in 0 until calls.length()) {
                val call = calls.getJSONObject(i)
                val result = JSONObject().put("result", carryOut(call, before))
                val now = Agent.describe(screen).take(MOST)
                if (i == calls.length() - 1 && now != shown) { result.put("screen", now); shown = now }
                if (i == calls.length() - 1 && poked) { poked = false; if (shot == null) photograph() }
                val answer = JSONObject().put("id", call.opt("id")).put("name", call.optString("name")).put("response", result)
                // Only as part of an answer does it really see a picture. Sent by itself between turns, it is ignored without a word.
                shot?.let { answer.put("parts", JSONArray().put(JSONObject().put("inlineData", blob("image/jpeg", it.jpeg)))) }
                shot = null
                answers.put(answer)
            }
            line.send(JSONObject().put("toolResponse", JSONObject().put("functionResponses", answers)))
            tell(Agent.event("thinking"))
        }

        private suspend fun photograph(): Boolean {
            shot = hands.photograph()?.also { seen = it }
            return shot != null
        }

        private suspend fun carryOut(call: JSONObject, before: Screen): String {
            if (++steps > MOST_STEPS) throw Problem("That took too many steps, so I stopped. Try a smaller piece of it.")
            var step = Agent.step((call.optJSONObject("args") ?: JSONObject()).put("do", call.optString("name")))
            // It points in thousandths of the picture.
            step = step.copy(x = step.x?.let { x -> seen?.let { x * it.width / 1000 } }, y = step.y?.let { y -> seen?.let { y * it.height / 1000 } })
            if (step.action == "drag") {
                val size = seen ?: return "failed: look first, and drag in that picture"
                val lines = try { Agent.strokes(step.text.orEmpty()) } catch (e: Problem) { return "failed: ${e.text}" }
                step = step.copy(text = lines.joinToString("; ") { line -> line.joinToString(" ") { (x, y) -> "${x * size.width / 1000},${y * size.height / 1000}" } })
            }
            // Several steps at once were all planned for the first screen, so each finds its control again.
            if (step.id != null && screen !== before) step = step.copy(id = find(before.elements.getOrNull(step.id), step.id) ?: return "not done: the screen changed")
            val element = step.id?.let { screen.elements.getOrNull(it) ?: return "failed: there is no $it on this screen" }
            // Half a sentence is enough to open something, but not to change anything.
            if (!sure && !Safety.early(step, element, screen.app)) return "not done: they are still talking"
            tell(Agent.event("doing", Agent.label(step, screen)))
            if (step.action == "look") {
                return if (photograph()) "here is the picture" else "could not take a picture"
            }
            control.allow(step, element, screen, hands, tell)
            if (sure) hands.working(true)
            val result = try { own(step) ?: hands.act(step) } catch (e: Problem) { "failed: ${e.text}" }
            control.did(step, screen, result)
            screen = hands.settle()
            if (step.action == "drag" || step.id == null && step.x != null) { poked = true; drew = true }
            history.put(JSONObject().put("say", "").put("steps", JSONArray().put(step.json())).put("results", JSONArray().put(result)))
            return result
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
        /** It sometimes stops in the middle of a drawing, so it is asked once it goes quiet. */
        const val CHECK = "Compare the newest picture with what they asked for. If a part is still missing or went wrong, carry on right now with the next tool call. If all of it is there, stay completely silent."
        const val MOST_CHECKS = 3
        /** The most of a screen it reads, in letters. */
        const val MOST = 16_000

        private fun input(what: String, value: Any) = JSONObject().put("realtimeInput", JSONObject().put(what, value))
        private fun blob(type: String, bytes: ByteArray) = JSONObject().put("mimeType", type).put("data", Base64.getEncoder().encodeToString(bytes))
    }
}
