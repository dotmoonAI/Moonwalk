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
        override val messages = Channel<JSONObject>(Channel.UNLIMITED)
        override var open = true
        /** Everything it was sent, briefly: "(" and ")" around a recording, sound as its bytes. */
        val got = mutableListOf<String>()
        override fun send(message: JSONObject) {
            message.optJSONObject("realtimeInput")?.let { m ->
                when (m.keys().next()) {
                    "activityStart" -> got += "("
                    "text" -> got += m.getString("text")
                    "audio" -> got += "sound:" + String(java.util.Base64.getDecoder().decode(m.getJSONObject("audio").getString("data")))
                    "video" -> got += "picture"
                    "activityEnd" -> { got += ")"; next() }
                }
            }
            message.optJSONObject("toolResponse")?.let { got += "answer " + it.getJSONArray("functionResponses").let { a -> (0 until a.length()).joinToString(" + ") { i -> a.getJSONObject(i).let { it.getJSONObject("response").getString("result") + if (it.has("parts")) " (picture)" else "" } } }; next() }
        }
        fun next() { left.removeFirstOrNull()?.forEach { messages.trySend(it) } }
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

    @Test fun `does what you typed, and answers in its own voice`() = runTest {
        val hands = Pretend()
        val model = Model(listOf(does(open("YouTube"))), says("There you go. ") + over)
        assertEquals("youtube please" to "There you go.", Live(hands, model, control, told::add).run(null, "youtube please"))
        assertEquals(listOf("open YouTube"), hands.done)
        assertEquals("(", model.got[0])
        assertTrue(model.got[1], model.got[1].startsWith("They typed: youtube please\n[finished]\nWindow: Home"))
        assertTrue(kinds().containsAll(listOf("doing", "sound", "saying")))
    }

    @Test fun `opens the app while you talk, then hears it all again from the start`() = runTest {
        val hands = Pretend()
        val model = Model(listOf(heard("Open YouTube and"), does(open("YouTube"))), listOf(over), listOf(heard("Open YouTube and find a cat"), does("type" to JSONObject().put("id", 1).put("text", "cat"))), says("Meow.") + over)
        val talk = Talk(1)
        val work = async { Live(hands, model, control, told::add).run(talk, null) }
        talk.hear("open youtube and ".toByteArray(), true); testScheduler.runCurrent()
        assertEquals(listOf("(", "sound:open youtube and "), model.got)
        talk.breathe(); testScheduler.runCurrent()
        assertEquals("it didn't wait for the rest", listOf("open YouTube"), hands.done)
        assertTrue(model.got[2].startsWith("[still talking]\nWindow: Home"))
        talk.hear("find a ".toByteArray(), true); testScheduler.runCurrent()
        assertEquals("sound:open youtube and find a ", model.got.last())
        talk.hear("cat".toByteArray(), true); talk.hear("...".toByteArray(), false); talk.end()
        assertEquals("Open YouTube and find a cat" to "Meow.", work.await())
        assertEquals(listOf("open YouTube", "type cat"), hands.done)
        assertTrue("the same screen isn't sent twice", model.got.contains("[finished]"))
    }

    @Test fun `presses nothing while you talk, and keeps quiet`() = runTest {
        val hands = Pretend()
        val model = Model(listOf(does(click(0))), says("Too early!") + over, listOf(does(click(0))), says("Now.") + over)
        val talk = Talk(1)
        val work = async { Live(hands, model, control, told::add).run(talk, null) }
        talk.hear("call".toByteArray(), true); talk.breathe(); testScheduler.runCurrent()
        assertEquals(emptyList<String>(), hands.done)
        assertTrue(model.got.contains("answer not done: they are still talking"))
        assertFalse("it kept its mouth shut", "sound" in kinds())
        talk.hear(" mum".toByteArray(), true); talk.end()
        assertEquals("Now.", work.await().second)
        assertEquals(listOf("click 0"), hands.done)
    }

    @Test fun `a breath at the end is enough`() = runTest {
        val model = Model(listOf(heard("How are you")) + says("Great!") + over)
        val talk = Talk(1)
        val work = async { Live(Pretend(), model, control, told::add).run(talk, null) }
        talk.hear("how are you".toByteArray(), true); talk.breathe(); testScheduler.runCurrent()
        assertFalse("sound" in kinds())
        talk.end()
        assertEquals("How are you" to "Great!", work.await())
        assertEquals("it was only asked once", 1, model.got.count { it == ")" })
    }

    @Test fun `what is left of an interrupted answer is thrown away`() = runTest {
        val model = Model(says("I think"), listOf(JSONObject().put("serverContent", JSONObject().put("interrupted", true)), over) + says("Right.") + over)
        val talk = Talk(1)
        val work = async { Live(Pretend(), model, control, told::add).run(talk, null) }
        talk.hear("so".toByteArray(), true); talk.breathe(); testScheduler.runCurrent()
        talk.hear(" anyway".toByteArray(), true); talk.end()
        assertEquals("Right.", work.await().second)
        assertEquals(1, kinds().count { it == "sound" })
    }

    @Test fun `asks before it sends, and no ends it`() = runTest {
        for (yes in listOf(true, false)) {
            told.clear()
            val hands = Pretend().apply { screen = Screen("Chat", "chat", listOf(Element("button", "Send"))) }
            val live = Live(hands, Model(listOf(does(click(0))), says("Sent.") + over), control, told::add)
            val work = async { try { live.run(null, "send it").second } catch (e: Problem) { e.text } }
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
        Live(hands, model, control, told::add).run(null, "go")
        assertEquals(listOf("open YouTube"), hands.done)
        assertTrue(model.got.contains("answer done + not done: the screen changed"))
    }

    @Test fun `talks while it works, without being done`() = runTest {
        val hands = Pretend()
        val model = Model(says("Opening it.") + does(open("YouTube")), says("Now the search.") + does(click(0)), says("All there.") + over)
        assertEquals("All there.", Live(hands, model, control, told::add).run(null, "find cats").second)
        assertEquals(listOf("open YouTube", "click 0"), hands.done)
        assertEquals(listOf("saying", "doing", "saying", "doing", "saying"), kinds().filter { it == "saying" || it == "doing" })
        // When it only talked on the way, there is nothing left to show.
        assertEquals("", Live(hands, Model(says("Opening it.") + does(open("YouTube")), listOf(over)), control, told::add).run(null, "find cats").second)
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
        assertEquals("A cat.", Live(hands, model, control, told::add).run(null, "what is this").second)
        // It points in thousandths, and after pressing in a picture it sees what that did. Without a picture there is no place to press.
        assertEquals(listOf("click null", "click at 4.5 16.0", "click at 9.0 0.0", "click 0", "drag 0.0,0.0 4.5,16.0; 2.25,0.0 9.0,8.0", "drag 0.0,0.0 9.0,16.0"), hands.done)
        assertEquals(listOf("answer done", "answer here is the picture (picture)", "answer done + done (picture)", "answer done", "answer done (picture)", "answer done (picture)"), model.got.filter { it.startsWith("answer") })
    }

    @Test fun `when the line breaks, somebody else can carry on`() = runTest {
        val hands = Pretend()
        val line = object : Line {
            override val messages = Channel<JSONObject>(Channel.UNLIMITED).apply { trySend(does(open("YouTube"))) }
            override var open = true
            override fun send(message: JSONObject) { if (message.has("toolResponse")) messages.close() }
            override fun close() { open = false; messages.close() }
        }
        val live = Live(hands, line, control, told::add)
        try { live.run(null, "youtube"); fail() } catch (e: Gone) { assertEquals("done", e.history.getJSONObject(0).getJSONArray("results").getString(0)) }
        assertFalse(live.good)
    }

    @Test fun `silence means the line is broken, and a new one hears everything`() = runTest {
        val talk = Talk(1)
        val work = async { try { Live(Pretend(), Model(), control, told::add).run(talk, null); null } catch (e: Gone) { e } }
        talk.hear("how are".toByteArray(), true); talk.breathe(); testScheduler.runCurrent()
        repeat(20) { delay(500); talk.hear(" you".toByteArray(), it < 3) }
        talk.end()
        assertEquals("still talking doesn't hide the silence", 0, work.await()!!.history.length())
        val second = Model(listOf(heard("How are you")) + says("Great!") + over)
        assertEquals("Great!", Live(Pretend(), second, control, told::add).run(talk, null).second)
        assertTrue(second.got[1], second.got[1].startsWith("sound:how are you you"))
    }

    @Test fun `takes its time when you have to say yes first`() = runTest {
        val hands = Pretend().apply { screen = Screen("Chat", "chat", listOf(Element("button", "Send"))) }
        val work = async { Live(hands, Model(listOf(does(click(0))), says("Sent.") + over), control, told::add).run(null, "send it").second }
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
