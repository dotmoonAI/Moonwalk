package com.dotmoon.moonwalk

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.nio.file.Files

class SafetyTest {
    private fun button(name: String) = Element("button", name)
    private fun click(ask: String? = null) = Step("click", 0, ask = ask)

    @Test fun `asks before things you cannot undo`() {
        for (name in listOf("Send", "Delete forever", "Pay now", "Call Bea", "Enviar", "Excluir conversa", "Ligar")) assertNotNull(name, Safety.question(click(), button(name), "app"))
        for (name in listOf("Save", "Next", "Sender details", "Settings", "Calls")) assertNull(name, Safety.question(click(), button(name), "app"))
        assertEquals("Send it to Bea?", Safety.question(click("Send it to Bea?"), null, "app"))
    }

    @Test fun `enter can be a send button too`() {
        val enter = Step("keys", text = "enter")
        assertEquals("Send it?", Safety.question(enter, null, "chat", "send"))
        assertEquals("Press Enter?", Safety.question(enter, null, "chat"))
        assertNull(Safety.question(enter, null, "browser", "search"))
        assertNull(Safety.question(enter.copy(ask = "Search for it?"), null, "browser", "search"))
        assertNull(Safety.question(Step("keys", text = "back"), null, "chat"))
        for (box in listOf("Search settings", "url_bar", "searchBox", "Pesquisar no YouTube")) assertTrue(box, Safety.looksUp(box))
        for (box in listOf("Message", "Research notes", "entry")) assertFalse(box, Safety.looksUp(box))
    }

    @Test fun `a chat about sending is not a send button`() {
        assertNull(Safety.question(click(), Element("listitem", "Bea, Did you send it?, 14:02"), "chat"))
        assertNotNull(Safety.question(click(), Element("listitem", "Delete all data, Factory reset"), "settings"))
    }

    @Test fun `never answers a permission question by itself`() {
        assertNotNull(Safety.question(click(), button("While using the app"), "com.google.android.permissioncontroller"))
        assertNotNull(Safety.question(Step("click", x = 1.0, y = 1.0), null, "com.google.android.packageinstaller"))
    }

    @Test fun `changes nothing while you are still talking`() {
        assertTrue(Safety.early(Step("open", text = "Spotify"), null, "app"))
        assertTrue(Safety.early(click(), Element("tab", "Search"), "app"))
        assertTrue(Safety.early(Step("type", 1, "jazz"), Element("edit"), "app"))
        for ((step, element) in listOf(click() to button("Like"), click() to Element("link", "Unsubscribe"), click() to null, Step("type", text = "hi") to null, Step("keys", text = "enter") to null))
            assertFalse("$step", Safety.early(step, element, "app"))
    }

    @Test fun `only opens addresses that get things ready`() {
        for (good in listOf("https://dotmoon.vercel.app", "tel:123", "geo:0,0?q=cafe", "mailto:a@b.c")) assertEquals(good, Safety.link(good))
        for (bad in listOf("intent://x#Intent;end", "file:///data", "javascript:alert(1)", "content://x", "Spotify", "market://x")) assertNull(bad, Safety.link(bad))
    }

    @Test fun `finds the app you meant`() {
        val apps = listOf("Discord", "Google Chrome", "Clock", "Clock Widgets", "YouTube Music", "YouTube").map { it to it }
        assertEquals("Google Chrome", Safety.bestApp(apps, "chrome")?.first)
        assertEquals("Clock", Safety.bestApp(apps, "clock")?.first)
        assertEquals("YouTube", Safety.bestApp(apps, " youtube ")?.first)
        assertNull(Safety.bestApp(apps, "photoshop"))
        assertNull(Safety.bestApp(apps, " "))
    }
}

class MemoryTest {
    @Test fun `remembers, changes and forgets`() {
        val memory = Memory(Files.createTempDirectory("memory").toFile())
        val since = memory.read("a@b.c").second
        memory.edit("a@b.c", listOf(Edit("memory", null, "Their dentist is\n Dr. Sousa"), Edit("soul", null, "They swear, so swear back")), since)
        memory.edit("a@b.c", listOf(Edit("memory", 0, "Their dentist is Dr. Lima"), Edit("memory", null, "Likes jazz")), since)
        assertEquals(Notes(), memory.read("other@b.c").first)
        assertEquals(Notes(listOf("They swear, so swear back"), listOf("Their dentist is Dr. Lima", "Likes jazz")), memory.read("A@b.c").first)
        memory.edit("a@b.c", listOf(Edit("memory", 1, null), Edit("memory", 9, "nowhere")), since)
        assertEquals(listOf("Their dentist is Dr. Lima"), memory.read("a@b.c").first.memory)
        memory.erase("a@b.c")
        memory.edit("a@b.c", listOf(Edit("memory", null, "too late")), since)
        assertEquals(Notes(), memory.read("a@b.c").first)
    }

    @Test fun `never writes down secrets, and stays small`() {
        for (text in listOf("Card 4111 1111 1111 1111", "My password is moon", "sk-abc123")) assertTrue(text, Memory.apply(emptyList(), listOf(Edit("memory", null, text))).isEmpty())
        assertEquals(1, Memory.apply(emptyList(), listOf(Edit("memory", null, "Born on 12/04/2001"))).size)
        assertEquals("fact 20", Memory.apply((0 until 60).map { "fact $it" }, emptyList()).first())
        assertTrue(Memory.worthNoting("Hey, call me Max.") && Memory.worthNoting("Lembra que eu gosto de jazz") && Memory.worthNoting("Don’t say sorry"))
        assertFalse(Memory.worthNoting("Open Spotify") || Memory.worthNoting("Tap the remembered one"))
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class AgentTest {
    private val control = Control()
    private val told = mutableListOf<String>()
    private val asked = mutableListOf<JSONObject>()

    private inner class FakeHands(val time: TestScope, vararg names: String) : Hands {
        val done = mutableListOf<String>()
        var pictures = 0
        var letsGo = false
        val screen = Screen("Test", "app", names.map { Element("button", it) } + List(5) { Element("text", "filler $it") })
        override suspend fun look() = screen
        override suspend fun settle() = screen
        override suspend fun photograph() = Picture(byteArrayOf(1), 1, 1).also { pictures++ }
        override suspend fun act(step: Step): String { if (step.text == "gone") throw Problem("that is gone"); done += "${step.action} ${step.text ?: step.id} at ${time.currentTime}"; delay(50); return "done" }
        override fun working(yes: Boolean) { letsGo = yes }
        override fun rest() { done += "rest" }
    }
    private fun say(text: String) = JSONObject().put("say", text)
    private fun step(action: String, text: String? = null, id: Int? = null) = JSONObject().put("step", Step(action, id, text).json())
    private fun end(finished: Boolean) = JSONObject().put("finished", finished)
    private fun request(text: String, done: Boolean = true) = Request(1, text, done, JSONArray(), Notes(), JSONObject().put("time", "Tuesday"))
    /** A brain that writes one piece every 100 ms. */
    private fun agent(hands: Hands, plans: (Int) -> List<JSONObject>): Agent {
        return Agent(hands, { body -> asked += JSONObject(body.toString()); val plan = plans(asked.size); flow { for (piece in plan) { delay(100); emit(piece) } } }, control) {
            told += it.optString("kind") + it.optString("text").let { t -> if (t.isEmpty()) "" else ": $t" }
        }
    }

    @Test fun `says what it opens in plain words`() {
        val screen = Screen("Home", "launcher", emptyList())
        for ((link, words) in mapOf("sms:Bea" to "Opening Messages", "tel:112" to "Opening Phone", "https://www.example.com" to "Opening example.com", "Spotify" to "Opening Spotify"))
            assertEquals(words, Agent.label(Step("open", null, link), screen))
    }

    @Test fun `acts while the plan is still being written`() = runTest {
        val hands = FakeHands(this, "Play")
        val answer = agent(hands) { listOf(say(""), step("open", "Spotify"), step("click", id = 0), end(true)) }.run(request("play"))
        assertEquals("play" to "", answer)
        assertEquals(listOf("open Spotify at 200", "click 0 at 300", "rest"), hands.done)
        assertEquals("Tuesday", asked[0].getString("time"))
    }

    @Test fun `what you say while it works cuts in`() = runTest {
        val hands = FakeHands(this, "One", "Two")
        val agent = agent(hands) { n -> if (n == 1) listOf(say(""), step("click", id = 0)) + List(20) { step("wait") } + end(false) else listOf(say("The other one."), end(true)) }
        val job = async { agent.run(request("tap one")) }
        delay(330)
        control.aside(1, "no, the other one")
        val (goal, said) = job.await()
        assertEquals("The other one.", said)
        assertTrue(goal, goal.endsWith("While you worked, they said: no, the other one"))
        assertEquals(2, asked.size)
        assertTrue(hands.done.size < 5)
    }

    @Test fun `starts early, but presses nothing until you finish`() = runTest {
        val hands = FakeHands(this, "Like")
        control.hear(1, "open spotify and", false)
        val agent = agent(hands) { n -> if (n == 1) listOf(say("hush"), step("open", "Spotify"), step("click", id = 0), end(false)) else listOf(say("Done."), step("click", id = 0), end(true)) }
        val job = async { agent.run(request("open spotify and", false)) }
        delay(1000)
        assertEquals(listOf("open Spotify at 200"), hands.done)
        assertFalse(told.any { it.startsWith("say") })
        control.hear(1, "open spotify and like it", true)
        assertEquals("open spotify and like it" to "Done.", job.await())
    }

    @Test fun `asks first, and no means no`() = runTest {
        val hands = FakeHands(this, "Send")
        val job = async { runCatching { agent(hands) { listOf(say(""), step("click", id = 0), end(true)) }.run(request("send it")) } }
        delay(500)
        assertTrue("ask: Press “Send”?" in told)
        control.answer(false)
        assertEquals("declined", (job.await().exceptionOrNull() as Problem).text)
        assertEquals(listOf("rest"), hands.done)
    }

    @Test fun `lets go when you touch the screen, or ask something new`() = runTest {
        for (why in Why.entries) {
            asked.clear()
            val job = async { runCatching { agent(FakeHands(this@runTest, "A")) { listOf(say("")) + List(50) { step("wait") } }.run(Request(why.ordinal + 10L, "x", true, JSONArray(), Notes(), JSONObject())) } }
            delay(400)
            control.stop(why)
            assertEquals(if (why == Why.Grabbed) "grabbed" else "stopped", (job.await().exceptionOrNull() as Problem).text)
        }
    }

    @Test fun `a touch already counts while it is thinking, but not while you talk or answer`() = runTest {
        val hands = FakeHands(this, "Send")
        control.hear(1, "send", false)
        val job = async { runCatching { agent(hands) { n -> if (n == 1) listOf(say(""), end(false)) else listOf(say(""), step("click", id = 0), end(true)) }.run(request("send", false)) } }
        delay(50); assertFalse(hands.letsGo)
        delay(300); control.hear(1, "send it", true)
        delay(50); assertTrue(hands.letsGo); assertEquals(emptyList<String>(), hands.done)
        delay(300); assertTrue("ask: Press “Send”?" in told); assertFalse(hands.letsGo)
        control.answer(false); job.await()
        assertFalse(hands.letsGo)
    }

    @Test fun `looks again when something went wrong, and sees what has no words`() = runTest {
        val hands = FakeHands(this)
        agent(hands) { n -> if (n == 1) listOf(say(""), step("type", "gone"), step("open", "never"), end(true)) else listOf(say("ok"), end(true)) }.run(request("x"))
        assertEquals("failed: that is gone", asked[1].getJSONArray("history").getJSONObject(0).getJSONArray("results").getString(0))
        assertEquals(listOf("rest"), hands.done)
        val blank = object : Hands by hands { override suspend fun look() = Screen("Game", "game", emptyList()) }
        agent(blank) { listOf(say("A chess board."), end(true)) }.run(Request(2, "what is this", true, JSONArray(), Notes(), JSONObject()))
        assertTrue(asked.last().has("picture"))
    }

    @Test fun `a lost thought is told, not hidden`() = runTest {
        val result = runCatching { agent(FakeHands(this, "A")) { listOf(say(""), JSONObject().put("error", "I lost my train of thought. Try again.")) }.run(request("x")) }
        assertEquals("I lost my train of thought. Try again.", (result.exceptionOrNull() as Problem).text)
    }

    @Test fun `describes the screen briefly`() {
        val screen = Screen("Notes", "notes", listOf(Element("button", "Save", state = "focused"), Element("edit", "Pin", password = true)))
        assertEquals("Window: Notes (notes)\n0 button \"Save\" [focused]\n1 edit \"Pin\" [password]\n", Agent.describe(screen))
    }
}
