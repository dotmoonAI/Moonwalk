package com.dotmoon.moonwalk

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.*
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.nio.file.Files

@OptIn(ExperimentalCoroutinesApi::class)
class WatchTest {
    private class Pretend(private val time: () -> Long) : Sight {
        var words = "Uploading 2%"
        override var notices = listOf<String>()
        override suspend fun glance() = Screen("Drive", "drive", (listOf(words) + List(5) { "Button ${'a' + it}" }).map { Element("text", it) })
        override suspend fun glimpse(): Picture? = null
        override suspend fun present() {}
        override fun now() = time()
    }

    @Test fun speaksUpOnceItHappened() = runTest {
        val sight = Pretend { testScheduler.currentTime }
        val asked = mutableListOf<JSONObject>()
        val told = mutableListOf<JSONObject>()
        val watches = Watches(backgroundScope, sight, {
            asked += it
            val there = "Ana" in it.getJSONArray("notifications").toString()
            JSONObject().put("happened", there).put("say", if (there) "Ana wrote back." else "").put("next", 600)
        }, told::add)
        watches.start("Ana wrote back", JSONArray())
        advanceTimeBy(4_000)
        assertEquals(1, asked.size)
        // Counting up isn't news, so it doesn't ask.
        sight.words = "Uploading 57%"
        advanceTimeBy(120_000)
        assertEquals(1, asked.size)
        sight.notices = listOf("Messages: Ana: on my way")
        advanceTimeBy(4_000)
        assertEquals(listOf("Ana wrote back."), told.map { it.getString("text") })
        assertTrue(watches.all().isEmpty())
        advanceTimeBy(3_600_000)
        assertEquals(2, asked.size)
    }

    @Test fun staysQuietWhenToldToStop() = runTest {
        val told = mutableListOf<JSONObject>()
        val watches = Watches(backgroundScope, Pretend { testScheduler.currentTime }, { JSONObject().put("happened", true) }, told::add)
        watches.start("the upload is done", JSONArray())
        watches.start("Ana wrote back", JSONArray())
        assertEquals(2, watches.all().size)
        assertTrue(watches.stop())
        advanceTimeBy(60_000)
        assertTrue(told.isEmpty())
    }

    @Test fun learnsRoutines() {
        val memory = Memory(Files.createTempDirectory("routines").toFile())
        memory.saveRoutine("a@b.c", "Stream setup: open OBS,\n then open https://twitch.tv")
        assertEquals(listOf("Stream setup: open OBS, then open https://twitch.tv"), memory.routines("a@b.c"))
        memory.saveRoutine("a@b.c", "stream setup: open OBS")
        assertEquals(listOf("stream setup: open OBS"), memory.routines("A@b.c"))
        for (bad in listOf("", "no way to do it", "x:", ": open OBS", "bank: type the password hunter2")) assertThrows(Problem::class.java) { memory.saveRoutine("a@b.c", bad) }
        assertThrows(Problem::class.java) { memory.forgetRoutine("a@b.c", "dinner") }
        memory.forgetRoutine("a@b.c", " Stream Setup ")
        assertTrue(memory.routines("a@b.c").isEmpty())
    }
}
