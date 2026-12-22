package com.dotmoon.moonwalk

import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class LiveTest {
    private val control = Control()
    private val told = mutableListOf<JSONObject>()
    private fun kinds() = told.map { it.optString("kind") }

    private class Pretend : Hands {
        val done = mutableListOf<String>()
        var screen = Screen("Home", "launcher", listOf(Element("button", "Phone"), Element("listitem", "YouTube")))
        override suspend fun look() = screen
        override suspend fun settle() = screen
        override suspend fun photograph() = Picture(byteArrayOf(1), 9, 16)
        override suspend fun act(step: Step): String {
            done += "${step.action} ${step.text ?: step.x?.let { "at $it ${step.y}" } ?: step.id}"
            if (step.action == "open") screen = Screen("YouTube", "youtube", listOf(Element("button", "Search"), Element("edit", "Search YouTube"), Element("button", "Send")))
            return "done"
        }
        override fun working(yes: Boolean) {}
        override fun rest() {}
    }

    /** Answers like the model would: `turns` holds what comes back each time it is its turn, and after each tool answer. */
    private inner class Model(vararg turns: List<JSONObject>) : Line {
        private val left = ArrayDeque(turns.toList())
        /** It hasn't finished what it was saying or doing. */
        private var middle = false
        override val messages = Channel<JSONObject>(Channel.UNLIMITED)
        override var open = true
        /** Everything it was sent, briefly: "(" and ")" around a recording, sound as its bytes. */
        val got = mutableListOf<String>()
        var pictures = 0
        override fun send(message: JSONObject) {
            message.optJSONObject("realtimeInput")?.let { m ->
                when (m.keys().next()) {
                    // Like the real one, it says so when you talk over it.
                    "activityStart" -> { got += "("; if (middle) { middle = false; messages.trySend(JSONObject().put("serverContent", JSONObject().put("interrupted", true).put("turnComplete", true))) } }
                    "text" -> got += m.getString("text")
                    "audio" -> got += "sound:" + String(java.util.Base64.getDecoder().decode(m.getJSONObject("audio").getString("data")))
                    "video" -> pictures++
                    "activityEnd" -> { got += ")"; next() }
                }
            }
            message.optJSONObject("toolResponse")?.let { got += "answer " + it.getJSONArray("functionResponses").let { a -> (0 until a.length()).joinToString(" + ") { i -> a.getJSONObject(i).let { it.getJSONObject("response").getString("result") + if (it.has("parts")) " (picture)" else "" } } }; next() }
        }
        fun next() {
            left.removeFirstOrNull()?.forEach {
                val content = it.optJSONObject("serverContent")
                middle = content?.optBoolean("turnComplete") != true && (middle || it.has("toolCall") || content?.has("modelTurn") == true)
                messages.trySend(it)
            }
        }
        override fun close() { open = false; messages.close() }
    }
    private fun content(key: String, value: Any) = JSONObject().put("serverContent", JSONObject().put(key, value))
    private val over = content("turnComplete", true)
    private fun heard(text: String) = content("inputTranscription", JSONObject().put("text", text))
    private fun says(text: String) = listOf(
        content("modelTurn", JSONObject().put("parts", JSONArray().put(JSONObject().put("inlineData", JSONObject().put("data", "c291bmQ="))))),
        content("outputTranscription", JSONObject().put("text", text)))
    private fun does(vararg calls: Pair<String, JSONObject>) = JSONObject().put("toolCall", JSONObject().put("functionCalls", JSONArray(calls.map { (name, args) -> JSONObject().put("id", name).put("name", name).put("args", args) })))
    private fun open(what: String) = "open" to JSONObject().put("text", what)
    private fun click(id: Int) = "click" to JSONObject().put("id", id)

    private fun TestScope.live(hands: Hands, line: Line) = Live(hands, line, control, told::add, now = { testScheduler.currentTime })
    private fun typed(line: String) = Talk(1).apply { write(line) }
    private fun spoken(sound: String) = Talk(1).apply { hear(sound.toByteArray(), true); breathe(); end() }
    private fun Talk.say(sound: String) = hear(sound.toByteArray(), true)

    @Test fun `does what you typed, and answers in its own voice`() = runTest {
        val hands = Pretend()
        val model = Model(listOf(does(open("YouTube"))), says("There you go. ") + over)
        assertEquals(Done("youtube please", "There you go.", true), live(hands, model).run(typed("youtube please")))
        assertEquals(listOf("open YouTube"), hands.done)
        assertEquals("(", model.got[0])
        assertTrue(model.got[1], model.got[1].startsWith("They typed: youtube please\n[finished]\nWindow: Home"))
        assertTrue(kinds().containsAll(listOf("doing", "sound", "saying")))
    }

    @Test fun `opens the app while you talk, and every word counts once`() = runTest {
        val hands = Pretend()
        val model = Model(listOf(heard("Open YouTube and"), does(open("YouTube"))), listOf(), listOf(heard("find a cat"), does("type" to JSONObject().put("id", 1).put("text", "cat"))), says("Meow.") + over)
        val talk = Talk(1)
        val work = async { live(hands, model).run(talk) }
        talk.say("open youtube and "); testScheduler.runCurrent()
        assertEquals(listOf("(", "sound:open youtube and "), model.got)
        talk.breathe(); testScheduler.advanceTimeBy(50)
        assertEquals("it didn't wait for the rest", listOf("open YouTube"), hands.done)
        assertTrue(model.got[2].startsWith("Window: Home"))
        talk.say("find a "); testScheduler.advanceTimeBy(50)
        assertEquals("only what is new", "sound:find a ", model.got.last())
        talk.say("cat"); talk.end()
        assertEquals(Done("Open YouTube and find a cat", "Meow.", true), work.await())
        assertEquals(listOf("open YouTube", "type cat"), hands.done)
        assertTrue("it saw the screen", model.pictures > 0)
    }

    @Test fun `settles nothing while you talk, and keeps its mouth shut`() = runTest {
        val hands = Pretend().apply { screen = Screen("Post", "app", listOf(Element("button", "Like"), Element("button", "Menu"))) }
        val model = Model(listOf(does(click(0))), listOf(does(click(1))), says("Now.") + over)
        val talk = Talk(1)
        val work = async { live(hands, model).run(talk) }
        talk.say("like"); talk.breathe(); testScheduler.advanceTimeBy(50)
        assertEquals(emptyList<String>(), hands.done)
        talk.say(" no, the menu"); talk.breathe(); testScheduler.advanceTimeBy(50)
        assertEquals("a menu is easy to take back", listOf("click 1"), hands.done)
        talk.end()
        assertEquals("Now.", work.await().said)
        assertEquals(listOf("click 1"), hands.done)
    }

    @Test fun `a step that is on its way isn't taken back by your next word`() = runTest {
        val hands = Pretend()
        val model = Model(listOf(), says("Now what?") + over)
        val talk = Talk(1)
        val work = async { live(hands, model).run(talk) }
        talk.say("youtube"); talk.breathe(); testScheduler.advanceTimeBy(100)
        talk.say("and it does"); testScheduler.advanceTimeBy(500)
        assertEquals("your words wait a blink", ")", model.got.last())
        model.messages.trySend(does(open("YouTube"), "scroll" to JSONObject().put("text", "down"))); testScheduler.advanceTimeBy(100)
        assertEquals("only the step it had decided on", listOf("open YouTube"), hands.done)
        assertEquals("sound:and it does", model.got.last())
        model.messages.trySend(over)
        talk.end()
        assertEquals("Now what?", work.await().said)
        assertTrue(model.got.any { it.startsWith("[already done: open {\"text\":\"YouTube\"}]") })
        assertFalse(model.got.any { it.startsWith("answer") })
    }

    @Test fun `stays out of what isn't meant for it, and is there for the next thing`() = runTest {
        val model = Model(listOf(heard("mum, dinner?"), does("let_them_talk" to JSONObject())), listOf(heard("youtube"), does(open("YouTube"))), says("There.") + over)
        val live = live(Pretend(), model)
        assertEquals(Done("mum, dinner?", "", false), live.run(spoken("mum, dinner?")))
        assertTrue(testScheduler.currentTime < 1000)
        assertEquals(listOf("thinking", "heard"), kinds())
        assertEquals(Done("youtube", "There.", true), live.run(spoken("youtube")))
    }

    @Test fun `what is left of an interrupted answer is thrown away`() = runTest {
        val model = Model(says("I think"), says("Right.") + over)
        val talk = Talk(1)
        val work = async { live(Pretend(), model).run(talk) }
        talk.say("so"); talk.breathe(); testScheduler.advanceTimeBy(50)
        talk.say(" anyway"); testScheduler.advanceTimeBy(2000); talk.end()
        assertEquals("Right.", work.await().said)
        assertEquals("(", 2, model.got.count { it == "(" })
    }

    @Test fun `a line you type joins in, and too late is too late`() = runTest {
        val model = Model(listOf(does("wait" to JSONObject())), listOf(), says("Both.") + over)
        val talk = typed("youtube")
        val work = async { live(Pretend(), model).run(talk) }
        testScheduler.advanceTimeBy(50)
        assertTrue(talk.write("and cats"))
        assertEquals(Done("youtube and cats", "Both.", true), work.await())
        assertTrue(model.got.any { it.startsWith("They typed: and cats") })
        assertFalse(talk.write("hello?"))
    }

    @Test fun `asks before it sends, and no ends it`() = runTest {
        for (yes in listOf(true, false)) {
            told.clear()
            val hands = Pretend().apply { screen = Screen("Chat", "chat", listOf(Element("button", "Send"))) }
            val live = live(hands, Model(listOf(does(click(0))), says("Sent.") + over))
            val work = async { try { live.run(typed("send it")).said } catch (e: Problem) { e.text } }
            testScheduler.runCurrent()
            assertEquals("Press “Send”?", told.last { it.optString("kind") == "ask" }.optString("text"))
            assertTrue(hands.done.isEmpty())
            control.answer(yes)
            assertEquals(if (yes) "Sent." else "declined", work.await())
            assertEquals(if (yes) 1 else 0, hands.done.size)
            assertEquals("after a no the next one starts fresh", yes, live.good)
        }
    }

    @Test fun `steps planned together find their controls again, or stop`() = runTest {
        val hands = Pretend()
        val model = Model(listOf(does(open("YouTube"), click(1))), says("Hm.") + over)
        live(hands, model).run(typed("go"))
        assertEquals(listOf("open YouTube"), hands.done)
        assertTrue(model.got.contains("answer done + not done: the screen changed"))
    }

    @Test fun `talks while it works, without being done`() = runTest {
        val hands = Pretend()
        val model = Model(says("Opening it.") + does(open("YouTube")), says("Now the search.") + does(click(0)), says("All there.") + over)
        assertEquals("All there.", live(hands, model).run(typed("find cats")).said)
        assertEquals(listOf("open YouTube", "click 0"), hands.done)
        assertEquals(listOf("saying", "doing", "saying", "doing", "saying"), kinds().filter { it == "saying" || it == "doing" })
        // When it only talked on the way, there is nothing left to show.
        assertEquals("", live(hands, Model(says("Opening it.") + does(open("YouTube")), listOf(over))).run(typed("find cats")).said)
    }

    @Test fun `updates only go forward`() {
        for (v in listOf("0.2.4", "0.10.0", "1.0")) assertTrue(v, newer(v, "0.2.3"))
        for (v in listOf("0.2.3", "0.2.2", "0.1.9", "", "soon")) assertFalse(v, newer(v, "0.2.3"))
    }

    @Test fun `shows it a picture when it wants to look`() = runTest {
        val hands = Pretend()
        fun at(x: Int, y: Int) = "click" to JSONObject().put("x", x).put("y", y)
        val model = Model(listOf(does(at(500, 500))), listOf(does("look" to JSONObject())), listOf(does(at(500, 1000), at(1000, 0))), listOf(does(click(0))), listOf(does("drag" to JSONObject().put("text", "0,0 500,1000; 250,0 1000,500"))),
            // Asked whether that was all, it does the rest. Asked again, it stays silent.
            says("Switching to the fill tool.") + over, listOf(does("drag" to JSONObject().put("text", "0,0 1000,1000"))), says("A cat.") + over, listOf(over))
        assertEquals("A cat.", live(hands, model).run(typed("what is this")).said)
        // It points in thousandths, and after pressing in a picture it sees what that did.
        assertEquals(listOf("click at 4.5 8.0", "click at 4.5 16.0", "click at 9.0 0.0", "click 0", "drag 0.0,0.0 4.5,16.0; 2.25,0.0 9.0,8.0", "drag 0.0,0.0 9.0,16.0"), hands.done)
        assertEquals(listOf("answer done (picture)", "answer here is the picture (picture)", "answer done + done (picture)", "answer done", "answer done (picture)", "answer done (picture)"), model.got.filter { it.startsWith("answer") })
    }

    @Test fun `when the line breaks, somebody else can carry on`() = runTest {
        val hands = Pretend()
        val line = object : Line {
            override val messages = Channel<JSONObject>(Channel.UNLIMITED)
            override var open = true
            override fun send(message: JSONObject) { if (message.has("toolResponse")) messages.close() else if (message.getJSONObject("realtimeInput").has("activityEnd")) messages.trySend(does(open("YouTube"))) }
            override fun close() { open = false; messages.close() }
        }
        val live = live(hands, line)
        try { live.run(typed("youtube")); fail() } catch (e: Gone) { assertEquals("done", e.history.getJSONObject(0).getJSONArray("results").getString(0)) }
        assertFalse(live.good)
    }

    @Test fun `silence means the line is broken, and a new one hears everything`() = runTest {
        val talk = Talk(1)
        val work = async { try { live(Pretend(), Model()).run(talk); null } catch (e: Gone) { e } }
        talk.say("how are"); talk.say(" you"); talk.breathe(); talk.end()
        assertEquals(0, work.await()!!.history.length())
        assertTrue("your words aren't lost", talk.hear(ByteArray(0), false))
        val second = Model(listOf(heard("How are you")) + says("Great!") + over)
        assertEquals("Great!", live(Pretend(), second).run(talk).said)
        assertTrue(second.got[1], second.got[1].startsWith("sound:how are you"))
    }

    @Test fun `takes its time when you have to say yes first`() = runTest {
        val hands = Pretend().apply { screen = Screen("Chat", "chat", listOf(Element("button", "Send"))) }
        val work = async { live(hands, Model(listOf(does(click(0))), says("Sent.") + over)).run(typed("send it")).said }
        delay(30_000); control.answer(true)
        assertEquals("Sent.", work.await())
    }

    @Test fun `writes a sound file others can read`() {
        val file = Talk(1).apply { hear(byteArrayOf(1, 2, 3, 4), true) }.wav()
        assertEquals(48, file.size)
        assertEquals("RIFF", String(file, 0, 4))
        assertEquals(4, file[40].toInt())
    }
}
