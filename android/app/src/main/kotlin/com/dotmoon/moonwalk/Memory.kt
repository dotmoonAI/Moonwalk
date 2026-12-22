package com.dotmoon.moonwalk

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/** What it knows: how it is with you, and what it knows about you. */
data class Notes(val soul: List<String> = emptyList(), val memory: List<String> = emptyList()) {
    fun json(): JSONObject = JSONObject().put("soul", JSONArray(soul)).put("memory", JSONArray(memory))
}

/** One edit: a new line, a line rewritten, or (without text) a line removed. */
data class Edit(val file: String, val line: Int?, val text: String?)

/**
 * What Moonwalk remembers about you: two small files on this phone that it edits over time.
 * SOUL.md is how it is with you. MEMORY.md is what it knows about you.
 * ROUTINES.md is what you taught it: jobs with a name, one on each line.
 */
class Memory(private val folder: File) {
    /** Goes up when the memory is erased, so a thought from before can't bring it back. */
    private var erased = 0

    /** Everyone who signs in on this phone gets their own. */
    private fun folder(who: String): File {
        val hash = MessageDigest.getInstance("SHA-256").digest(who.lowercase().toByteArray())
        return File(folder, hash.take(8).joinToString("") { "%02x".format(it) })
    }

    @Synchronized fun read(who: String): Pair<Notes, Int> {
        val folder = folder(who)
        return Notes(lines(File(folder, "SOUL.md")), lines(File(folder, "MEMORY.md"))) to erased
    }

    @Synchronized fun edit(who: String, edits: List<Edit>, since: Int) {
        if (erased != since || edits.isEmpty()) return
        val folder = folder(who).apply { mkdirs() }
        for ((key, name, title) in listOf(Triple("soul", "SOUL.md", "How I am with you"), Triple("memory", "MEMORY.md", "What I know about you"))) {
            val file = File(folder, name)
            val before = lines(file)
            val after = apply(before, edits.filter { it.file == key })
            if (after != before) file.writeText("# $title\n\n" + after.joinToString("") { "- $it\n" })
        }
    }

    /** Each as its name, a colon, and how it goes. */
    @Synchronized fun routines(who: String): List<String> = lines(File(folder(who), "ROUTINES.md"))

    /** Keeps a job under its name. The same name again replaces it. */
    @Synchronized fun saveRoutine(who: String, text: String): String {
        val tidy = text.trim().split(Regex("\\s+")).joinToString(" ")
        val name = tidy.substringBefore(':', "").trim(' ', '-', '#', '"', '“', '”')
        val how = tidy.substringAfter(':', "").trim()
        if (name.isEmpty() || how.isEmpty()) throw Problem("a routine needs its name, a colon, and then how it goes")
        if (name.length > 60) throw Problem("that name is too long")
        if (how.length > LONGEST_ROUTINE) throw Problem("that is too long for one routine; say it shorter, or split it in two")
        if (secret(how)) throw Problem("passwords and card numbers are never written down; leave that part to them")
        val all = routines(who).toMutableList()
        val at = all.indexOfFirst { sameName(it, name) }
        if (at >= 0) all[at] = "$name: $how"
        else if (all.size >= MOST_ROUTINES) throw Problem("there is only room for $MOST_ROUTINES routines; one has to go first")
        else all += "$name: $how"
        writeRoutines(who, all)
        return "saved as \"$name\""
    }

    @Synchronized fun forgetRoutine(who: String, name: String): String {
        val all = routines(who)
        val left = all.filterNot { sameName(it, name) }
        if (left.size == all.size) throw Problem("there is no routine called \"${name.trim()}\"")
        writeRoutines(who, left)
        return "forgotten"
    }

    private fun writeRoutines(who: String, all: List<String>) =
        File(folder(who).apply { mkdirs() }, "ROUTINES.md").writeText("# What you taught me\n\n" + all.joinToString("") { "- $it\n" })

    @Synchronized fun erase(who: String) {
        erased++
        for (name in listOf("SOUL.md", "MEMORY.md", "ROUTINES.md")) {
            val file = File(folder(who), name)
            if (file.exists() && !file.delete()) throw Problem("I couldn’t erase it. Try again.")
        }
    }

    companion object {
        private const val MOST = 40
        private const val LONGEST = 200
        private const val MOST_ROUTINES = 30
        private const val LONGEST_ROUTINE = 2000

        private fun sameName(line: String, name: String) = line.substringBefore(':').trim().equals(name.trim(), ignoreCase = true)
        private val telling = listOf(
            "remember", "forget", "call me", "my name", "i like", "i love", "i hate", "i prefer", "always", "never", "stop saying", "don't say",
            "lembra", "lembre", "esquece", "esqueça", "me chama", "me chame", "meu nome", "gosto", "odeio", "prefiro", "sempre", "nunca",
        )

        /** Whether they just said something about themselves, in English or Portuguese. */
        fun worthNoting(said: String): Boolean {
            val words = said.lowercase().replace('’', '\'').split(Regex("[^\\p{L}\\p{N}']+")).filter { it.isNotEmpty() }.joinToString(" ", " ", " ")
            return telling.any { " $it " in words }
        }

        private fun lines(file: File) = try {
            file.readLines().map { it.trim().removePrefix("- ").trim() }.filter { it.isNotEmpty() && !it.startsWith("#") }.take(MOST * 2)
        } catch (_: IOException) { emptyList() }

        fun apply(lines: List<String>, edits: List<Edit>): List<String> {
            val old: MutableList<String?> = lines.toMutableList()
            val new = mutableListOf<String>()
            for (edit in edits) {
                val text = edit.text?.let(::tidy)?.takeIf { it.isNotEmpty() }
                if (text != null && secret(text)) continue
                if (edit.line != null) { if (edit.line in old.indices) old[edit.line] = text } else if (text != null) new += text
            }
            // Full? The oldest goes first.
            return (old.filterNotNull() + new).distinctBy { it.lowercase() }.takeLast(MOST)
        }

        private fun tidy(text: String) = text.split(Regex("\\s+")).joinToString(" ").trimStart('-', '#', ' ').take(LONGEST).trim()

        /** Card numbers and the like are never written down, whatever the model says. */
        private fun secret(text: String): Boolean {
            var run = 0
            for (c in text) {
                if (c in '0'..'9') run++ else if (c !in " -.") run = 0
                if (run >= 12) return true
            }
            return listOf("password", "passcode", "senha", "api key", "sk-").any { it in text.lowercase() }
        }
    }
}
