package com.dotmoon.moonwalk

import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import org.json.JSONArray
import org.json.JSONObject
import java.util.Base64

/** Something to tell the user, in words they can read. */
class Problem(message: String) : Exception(message) { val text = message }

class Element(
    val role: String, val name: String = "", val value: String = "", val state: String = "", val password: Boolean = false,
    /** Left, top, right, bottom on the screen. */
    val box: IntArray = IntArray(4),
)

class Screen(val title: String, val app: String, val elements: List<Element>)

data class Step(val action: String, val id: Int? = null, val text: String? = null, val x: Double? = null, val y: Double? = null, val ask: String? = null) {
    fun json(): JSONObject = JSONObject().put("do", action).put("id", id ?: JSONObject.NULL).put("text", text ?: JSONObject.NULL)
        .put("x", x ?: JSONObject.NULL).put("y", y ?: JSONObject.NULL).put("ask", ask ?: JSONObject.NULL)
}

class Picture(val jpeg: ByteArray, val width: Int, val height: Int)

/** Eyes and hands. The real ones are in Phone.kt. */
interface Hands {
    suspend fun look(): Screen
    /** Waits until the screen stops changing, so the next look is worth having. */
    suspend fun settle(): Screen
    suspend fun photograph(): Picture?
    suspend fun act(step: Step): String
    /** Whether a touch by the user should count as taking over. */
    fun working(yes: Boolean)
    /** What the enter key would do right now: "send", "search", or empty when nobody can tell. */
    fun enter(): String = ""
    fun rest()
}

enum class Why { Asked, Grabbed }

/** What the user wants, which can still be growing: work starts while they are talking. */
data class Words(
    val id: Long = 0, val text: String = "", val done: Boolean = false,
    /** How many times they added something while it was already working. */
    val asides: Int = 0,
)

/** Shared by the running task and the buttons that can stop or answer it. */
class Control {
    val words = MutableStateFlow(Words())
    private var stop: CompletableDeferred<Why>? = null
    private var answer: CompletableDeferred<Boolean>? = null

    /** What they asked, and what was done for it so far, so that it can be undone or repeated later, even when it was stopped halfway. */
    var asked = ""
    private var did = listOf<String>()
    @Synchronized fun did(step: Step, before: Screen, result: String) {
        if (!result.startsWith("failed")) Agent.deed(step, before)?.let { did = (did + it).takeLast(60) }
    }
    @Synchronized fun takeDid(): List<String> = did.also { did = emptyList() }

    /** Takes the words so far. No words means never mind. Once a request is done, or replaced, it stays that way. */
    fun hear(id: Long, text: String, done: Boolean) = words.update {
        if (id > it.id || (id == it.id && !it.done)) Words(id, text.trim().take(4000), done) else it
    }
    /** Something they said while it worked, such as "no, the other one". */
    fun aside(id: Long, text: String) = words.update {
        if (id == it.id && it.done && text.isNotBlank()) it.copy(text = it.text + "\nWhile you worked, they said: " + text.trim().take(1000), asides = it.asides + 1) else it
    }
    /** The first words of a request, unless newer ones got here before them. */
    fun begin(id: Long, text: String, done: Boolean) { if (words.value.id < id) hear(id, text, done) }

    @Synchronized private fun started(): CompletableDeferred<Why> {
        stop?.complete(Why.Asked)
        return CompletableDeferred<Why>().also { stop = it }
    }
    @Synchronized fun stop(why: Why) { stop?.complete(why) }
    @Synchronized fun answer(yes: Boolean) { answer?.complete(yes) }
    @Synchronized private fun asking() = CompletableDeferred<Boolean>().also { answer = it }

    /** Does something until it is done, they stop it, or they touch the screen. */
    suspend fun <T> during(hands: Hands, work: suspend () -> T): T {
        val stopped = started()
        try {
            return supervisorScope {
                val job = async { work() }
                val watch = launch { stopped.await(); job.cancel() }
                try {
                    job.await()
                } catch (e: CancellationException) {
                    ensureActive()
                    throw Problem(if (stopped.isCompleted && stopped.await() == Why.Grabbed) "grabbed" else "stopped")
                } finally {
                    watch.cancel()
                }
            }
        } finally {
            hands.working(false)
            hands.rest()
        }
    }

    /** Some steps need a yes first. A no ends it. */
    suspend fun allow(step: Step, element: Element?, screen: Screen, hands: Hands, tell: (JSONObject) -> Unit) {
        val question = Safety.question(step, element, screen.app, if (Safety.isEnter(step)) hands.enter() else "") ?: return
        hands.working(false) // the user needs to touch the answer
        val answer = asking()
        tell(Agent.event("ask", question))
        if (withTimeoutOrNull(120_000) { answer.await() } != true) throw Problem("declined")
    }
}

class Request(
    val id: Long, val text: String, val done: Boolean, val chat: JSONArray, val notes: Notes,
    /** The time, the battery, and roughly where they are. */
    val around: JSONObject,
    /** What was already done for it, by a live conversation that broke off. */
    val history: JSONArray = JSONArray(),
    /** What they taught it, and what it is keeping an eye on. */
    val routines: List<String> = emptyList(), val watching: List<String> = emptyList(),
)

/** The jobs only Moonwalk itself can do, such as remembering a routine. Null means it is one for its hands. */
typealias Own = (Step) -> String?

/**
 * Looks, thinks and acts at the same time. Each step runs as soon as it is written, while the rest of
 * the plan is still on its way, and whatever you say in the meantime goes straight in.
 * `think` gives the plan in pieces: {"say"}, then {"step"} for each step, then {"finished"}.
 */
class Agent(private val hands: Hands, private val think: (JSONObject) -> Flow<JSONObject>, private val control: Control, private val own: Own = { null }, private val tell: (JSONObject) -> Unit) {

    /** Runs one request to the end. Returns everything they asked, and the answer. */
    suspend fun run(request: Request): Pair<String, String> {
        control.begin(request.id, request.text, request.done)
        return control.during(hands) { work(request) }
    }

    /** Whether they still want what a plan was made for. */
    private fun stands(plan: Words) = control.words.value.let { it.id == plan.id && it.asides == plan.asides && continues(plan.text, it.text) }

    private suspend fun work(request: Request): Pair<String, String> {
        val history = request.history
        var picture: Picture? = null
        var screen = hands.look()
        var said = ""
        var turns = 0
        var early = 0

        while (true) {
            val now = control.words.value
            if (now.id != request.id || now.text.isEmpty()) throw Problem("stopped")
            control.asked = now.text
            val talking = !now.done
            if (talking && ++early > EARLY_TURNS) { more(now); continue }
            if (!talking && ++turns > MAX_TURNS) throw Problem("That took too many steps, so I stopped. Try a smaller piece of it.")

            // From the first thought on, a touch means stop: what it is planning for may be gone after it.
            if (!talking) hands.working(true)
            tell(event("thinking"))
            // Games, maps and drawings don't describe themselves, so it gets to see them.
            if (picture == null && screen.elements.count { it.name.isNotEmpty() } < 5) picture = hands.photograph()
            val body = JSONObject().put("device", "android").put("live", true).put("sees", true).put("routines", JSONArray(request.routines)).put("watching", JSONArray(request.watching)).put("goal", now.text).put("talking", talking)
                .put("soul", JSONArray(request.notes.soul)).put("memory", JSONArray(request.notes.memory))
                .put("chat", request.chat).put("history", history).put("screen", describe(screen))
            picture?.let { body.put("picture", JSONObject().put("jpeg", Base64.getEncoder().encodeToString(it.jpeg)).put("width", it.width).put("height", it.height)) }
            for (key in listOf("time", "battery", "place")) request.around.opt(key)?.let { body.put(key, it) }
            picture = null

            val turn = carryOut(body, now, screen)
            if (turn.say.isNotEmpty() && !talking) said = turn.say
            picture = turn.picture
            if (turn.steps.length() > 0) {
                history.put(JSONObject().put("say", turn.say).put("steps", turn.steps).put("results", turn.results))
            }
            // "Open Spotify. No wait, Discord." The rest of that plan is for something they no longer want.
            if (turn.dropped) { screen = hands.look(); continue }
            if (talking) {
                if (turn.steps.length() == 0 || turn.held || turn.finished) more(now)
            } else if (turn.steps.length() == 0 || (turn.finished && picture == null && !turn.failed)) {
                if (stands(now)) return now.text to said
            }
            screen = if (turn.steps.length() == 0) hands.look() else hands.settle()
        }
    }

    private class Turn {
        var say = ""
        val steps = JSONArray()
        val results = JSONArray()
        var picture: Picture? = null
        var finished = false
        var held = false
        var failed = false
        var dropped = false
    }

    /** Does each step of a plan as it arrives. */
    private suspend fun carryOut(body: JSONObject, now: Words, screen: Screen): Turn = coroutineScope {
        val turn = Turn()
        val talking = !now.done
        val pieces = Channel<JSONObject>(Channel.UNLIMITED)
        val thought = launch {
            try { think(body).collect { pieces.send(it) }; pieces.close() }
            catch (e: Problem) { pieces.close(e) }
        }
        // Changed their mind? It stops thinking about the old thing at once.
        val ears = launch { control.words.first { !stands(now) }; turn.dropped = true; thought.cancel(); pieces.close() }
        try {
            for (piece in pieces) {
                if (turn.dropped) break
                piece.optString("error").takeIf { it.isNotEmpty() }?.let { throw Problem(it) }
                if (piece.has("say")) {
                    turn.say = piece.optString("say")
                    // It doesn't talk over them.
                    if (turn.say.isNotEmpty() && !talking) tell(event("say", turn.say))
                }
                if (piece.has("finished")) turn.finished = piece.optBoolean("finished")
                val step = piece.optJSONObject("step")?.let(::step) ?: continue
                turn.steps.put(step.json())
                if (!carryOut(step, turn, talking, screen)) break
            }
            // Later steps were planned for a screen that isn't there any more.
            turn
        } finally {
            ears.cancel()
            thought.cancel()
        }
    }

    /** Does one step, and says whether to go on with the next. */
    private suspend fun carryOut(step: Step, turn: Turn, talking: Boolean, screen: Screen): Boolean {
        val element = step.id?.let { screen.elements.getOrNull(it) }
        // Half a sentence is enough to open something, but not to change anything.
        if (talking && !Safety.early(step, element, screen.app)) {
            turn.results.put("not done: they are still talking")
            turn.held = true
            return false
        }
        tell(event("doing", label(step, screen)))
        if (step.action == "look") {
            turn.picture = hands.photograph()
            turn.results.put(if (turn.picture != null) "picture attached" else "could not take a picture")
            return false
        }
        control.allow(step, element, screen, hands, tell)
        if (turn.dropped) { turn.results.put("not done: they changed their mind"); return false }
        hands.working(true)
        try {
            val result = own(step) ?: hands.act(step)
            control.did(step, screen, result)
            turn.results.put(result)
        } catch (e: Problem) {
            turn.results.put("failed: ${e.text}")
            turn.failed = true
            return false
        }
        delay(30)
        return true
    }

    /** Waits until they say more, or finish. */
    private suspend fun more(before: Words) {
        withTimeoutOrNull(60_000) { control.words.first { it != before } } ?: throw Problem("stopped")
    }

    companion object {
        const val MAX_TURNS = 100
        /** How often it thinks before you finish talking. Each time uses up a request. */
        const val EARLY_TURNS = 3

        fun event(kind: String, text: String? = null): JSONObject = JSONObject().put("kind", kind).put("text", text)

        fun step(json: JSONObject): Step {
            fun word(key: String) = if (json.isNull(key)) null else json.optString(key)
            fun number(key: String) = if (json.isNull(key)) null else json.optDouble(key).takeIf { !it.isNaN() }
            return Step(json.optString("do"), number("id")?.toInt(), word("text"), number("x"), number("y"), word("ask"))
        }

        /** Lines to drag along, written as "x,y x,y; x,y x,y". */
        fun strokes(text: String): List<List<Pair<Double, Double>>> {
            val lines = text.split(';', '\n').mapNotNull { line ->
                val numbers = Regex("-?\\d+(\\.\\d+)?").findAll(line).map { it.value.toDouble() }.toList()
                if (numbers.isEmpty()) return@mapNotNull null
                if (numbers.size < 4 || numbers.size % 2 == 1) throw Problem("a drag goes from one x,y to another, not ${line.trim()}")
                numbers.chunked(2) { it[0] to it[1] }
            }
            if (lines.isEmpty()) throw Problem("a drag needs where it starts and ends, such as 100,200 400,200")
            if (lines.sumOf { it.size } > 1500) throw Problem("that is too much for one drag; split it up")
            return lines
        }

        /** What the model reads. One short line per element keeps it quick and cheap. */
        fun describe(screen: Screen) = buildString {
            append("Window: ${screen.title} (${screen.app})\n")
            screen.elements.forEachIndexed { id, e ->
                append("$id ${e.role} \"${e.name.replace('"', '\'')}\"")
                if (e.value.isNotEmpty()) append(" = \"${e.value.replace('"', '\'')}\"")
                if (e.password) append(" [password]")
                if (e.state.isNotEmpty()) append(" [${e.state}]")
                append('\n')
            }
        }

        /** What a step did, in words that are enough to undo it or do it again. */
        fun deed(step: Step, before: Screen): String? {
            fun cut(s: String) = if (s.length > 150) s.take(150) + "…" else s
            val said = cut(step.text.orEmpty())
            val element = step.id?.let { before.elements.getOrNull(it) }
            val on = element?.let { "${it.role} \"${cut(it.name)}\"" }
            val place = "in ${before.title.ifEmpty { before.app }}"
            return when (step.action) {
                "click", "double_click", "long_press" -> {
                    val was = element?.state.orEmpty().let { if (it.isEmpty()) "" else ", which was [$it]" }
                    "${step.action.replace('_', ' ')} ${on ?: "a spot in the picture"}$was $place"
                }
                "type" -> when {
                    element?.password == true -> null
                    element != null -> "typed \"$said\" into $on, which said \"${cut(element.value)}\" before, $place"
                    else -> "typed \"$said\" $place"
                }
                "keys" -> "pressed $said $place"
                "drag" -> "dragged along $said $place"
                "open" -> "opened $said, coming from ${before.title}"
                "save_routine" -> "saved the routine $said"
                "forget_routine" -> "forgot the routine $said"
                "tell_me_when" -> "started watching for: $said"
                "stop_watching" -> "stopped watching"
                else -> null
            }
        }

        /** A few words for the island while a step runs. */
        fun label(step: Step, screen: Screen): String {
            fun short(s: String) = if (s.length > 28) s.take(28) + "…" else s
            val name = step.id?.let { screen.elements.getOrNull(it) }?.name?.substringBefore(", ").orEmpty()
            return when (step.action) {
                "click", "double_click", "long_press" -> if (name.isEmpty()) "Tapping" else "Tapping ${short(name)}"
                "type" -> "Typing"
                "keys" -> when (step.text) { "back" -> "Going back"; "home" -> "Going home"; "enter" -> "Pressing enter"; else -> "Opening ${step.text}" }
                "scroll" -> "Scrolling"
                "drag" -> "Dragging"
                "open" -> "Opening " + when (step.text.orEmpty().substringBefore(':', "").lowercase()) {
                    "sms", "smsto" -> "Messages"; "tel" -> "Phone"; "mailto" -> "Mail"; "geo" -> "Maps"
                    else -> short(step.text.orEmpty().removePrefix("https://").removePrefix("www."))
                }
                "look" -> "Looking"
                "save_routine" -> "Learning it"
                "forget_routine" -> "Forgetting it"
                "tell_me_when" -> "Keeping an eye on it"
                "stop_watching" -> "Looking away"
                else -> "Waiting"
            }
        }

        /** Whether they only kept talking, or changed what they said. The last word may have been cut off. */
        fun continues(before: String, now: String): Boolean {
            fun words(s: String) = s.lowercase().split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }
            val start = words(before).dropLast(1)
            return words(now).take(start.size) == start
        }
    }
}
