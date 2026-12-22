package com.dotmoon.moonwalk

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.channels.trySendBlocking
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.OkHttpClient
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.*
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

const val OFFLINE = "offline"
private const val RELEASES = "https://github.com/dotmoonAI/Moonwalk/releases/latest/download"

fun newer(version: String, now: String): Boolean {
    fun numbers(v: String) = v.split('.').map { it.toIntOrNull() ?: 0 }
    val (a, b) = numbers(version) to numbers(now)
    for (i in 0 until maxOf(a.size, b.size)) { val by = a.getOrElse(i) { 0 } - b.getOrElse(i) { 0 }; if (by != 0) return by > 0 }
    return false
}
const val SIGNED_OUT = "signed out"

class User(val name: String, val email: String) {
    fun json(): JSONObject = JSONObject().put("name", name).put("email", email)
}

/** Sign-in and the Moonwalk server. No secret lives in the app: the AI and voice keys stay on the server. */
class Net(
    private val url: String, private val key: String, private val file: File,
    private val browse: (String) -> Unit, private val landing: (Boolean) -> ByteArray,
) {
    private class Session(val access: String, val refresh: String, val until: Long, val user: User)
    private class Answer(val status: Int, val bytes: ByteArray) {
        fun json() = try { JSONObject(String(bytes)) } catch (_: JSONException) { JSONObject() }
    }

    private val threads = Executors.newCachedThreadPool()
    private val lock = Mutex()
    private var session: Session? = null
    @Volatile private var door: ServerSocket? = null

    // ---------- the wire ----------

    private fun open(link: String, headers: Map<String, String>, body: ByteArray?): HttpURLConnection =
        (URL(link).openConnection() as HttpURLConnection).apply {
            connectTimeout = 8_000
            readTimeout = 60_000
            headers.forEach(::setRequestProperty)
            if (body != null) { requestMethod = "POST"; doOutput = true; setFixedLengthStreamingMode(body.size) }
        }

    private fun HttpURLConnection.send(body: ByteArray?): Int {
        body?.let { outputStream.use { out -> out.write(it) } }
        return responseCode
    }
    private fun HttpURLConnection.all() = (if (responseCode < 400) inputStream else errorStream)?.use { it.readBytes() } ?: ByteArray(0)

    private suspend fun http(link: String, headers: Map<String, String>, body: ByteArray?): Answer = suspendCancellableCoroutine { waiting ->
        val connection = open(link, headers, body)
        waiting.invokeOnCancellation { threads.execute { connection.disconnect() } }
        threads.execute {
            try { waiting.resume(Answer(connection.send(body), connection.all())) }
            catch (_: IOException) { if (waiting.isActive) waiting.resumeWithException(Problem(OFFLINE)) }
        }
    }

    /** What the newest version is and where it can be downloaded, if this one isn't it. */
    suspend fun newest(now: String = BuildConfig.VERSION_NAME): Pair<String, String>? {
        val answer = http("$RELEASES/versions.json", emptyMap(), null)
        if (answer.status >= 400) throw Problem(OFFLINE)
        val one = answer.json().optJSONObject("android") ?: return null
        val (version, file) = one.optString("version") to one.optString("file")
        return if (newer(version, now) && Regex("[A-Za-z0-9._-]+").matches(file)) version to "$RELEASES/$file" else null
    }

    // ---------- who you are ----------

    private class Refused(val status: Int, message: String) : Exception(message)

    private suspend fun auth(path: String, body: JSONObject? = null): JSONObject {
        val answer = http("$url/auth/v1/$path", mapOf("apikey" to key, "content-type" to "application/json"), body?.toString()?.toByteArray())
        val data = answer.json()
        if (answer.status < 400) return data
        throw Refused(answer.status, listOf("msg", "error_description", "message").firstNotNullOfOrNull { k -> data.optString(k).takeIf { it.isNotEmpty() } } ?: "Sign-in failed.")
    }
    private fun Refused.said() = Problem(message ?: "Sign-in failed.")

    suspend fun providers(): List<String> = try {
        val external = auth("settings").optJSONObject("external")
        PROVIDERS.filter { external?.optBoolean(it) == true }
    } catch (e: Refused) { throw e.said() }

    private fun keep(data: JSONObject): User {
        val person = data.optJSONObject("user")
        val meta = person?.optJSONObject("user_metadata")
        val full = listOf("full_name", "name", "user_name").firstNotNullOfOrNull { k -> meta?.optString(k)?.takeIf { it.isNotBlank() } }.orEmpty()
        val user = User(full.trim().substringBefore(' '), person?.optString("email").orEmpty())
        val access = data.optString("access_token")
        val refresh = data.optString("refresh_token")
        if (access.isEmpty() || refresh.isEmpty()) throw Problem("Sign-in failed.")
        session = Session(access, refresh, System.currentTimeMillis() + (data.optLong("expires_in", 3600) - 60) * 1000, user)
        file.writeBytes(Vault.seal(user.json().put("refresh", refresh).toString().toByteArray()))
        return user
    }

    private fun kept(): JSONObject? = try { JSONObject(String(Vault.open(file.readBytes()))) } catch (_: Exception) { null }
    /** Who was signed in last, without asking the server. */
    fun saved(): User? = session?.user ?: kept()?.let { User(it.optString("name"), it.optString("email")) }

    /**
     * Signs back in from the saved token. Only a rejected token is thrown away:
     * being offline must not sign anyone out.
     */
    private suspend fun refresh(): User? {
        val token = session?.refresh ?: kept()?.optString("refresh") ?: return null
        return try {
            keep(auth("token?grant_type=refresh_token", JSONObject().put("refresh_token", token)))
        } catch (e: Refused) {
            if (e.status !in setOf(400, 401, 403)) throw e.said()
            session = null
            file.delete()
            null
        }
    }
    suspend fun restore(): User? = lock.withLock { refresh() }

    private suspend fun token(): String = lock.withLock {
        session?.takeIf { it.until > System.currentTimeMillis() }?.let { return it.access }
        refresh()
        session?.access ?: throw Problem(SIGNED_OUT)
    }

    suspend fun signIn(provider: String): User {
        if (provider !in PROVIDERS) throw Problem("Unknown sign-in.")
        val old = door
        val mine = ServerSocket().apply { reuseAddress = true }
        door = mine
        old?.close()
        try {
            // Listed in Supabase under Authentication > URL Configuration > Redirect URLs, the same as on a computer.
            withContext(Dispatchers.IO) {
                try { mine.bind(InetSocketAddress("127.0.0.1", PORT), 8) }
                catch (_: IOException) { throw Problem("Another app is using port $PORT. Close it and try again.") }
            }
            val verifier = safe(ByteArray(32).also { SecureRandom().nextBytes(it) })
            val challenge = safe(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))
            browse("$url/auth/v1/authorize?provider=$provider&redirect_to=http%3A%2F%2F127.0.0.1%3A$PORT%2Fcallback&code_challenge=$challenge&code_challenge_method=s256")
            val code = withTimeoutOrNull(300_000) { waitForCode(mine) } ?: throw Problem("Sign-in took too long. Try again.")
            return lock.withLock {
                try { keep(auth("token?grant_type=pkce", JSONObject().put("auth_code", code).put("code_verifier", verifier))) }
                catch (e: Refused) { throw e.said() }
            }
        } finally {
            mine.close()
        }
    }

    private suspend fun waitForCode(door: ServerSocket): String = suspendCancellableCoroutine { waiting ->
        waiting.invokeOnCancellation { door.close() }
        threads.execute {
            while (waiting.isActive) {
                val visitor = try { door.accept() } catch (_: IOException) {
                    if (waiting.isActive) waiting.resumeWithException(Problem("replaced"))
                    return@execute
                }
                try {
                    visitor.use {
                        it.soTimeout = 2_000
                        val answer = it.getInputStream().bufferedReader().readLine()?.let(::readCallback)
                        val page = answer?.let { a -> landing(a.isSuccess) } ?: ByteArray(0)
                        val head = "HTTP/1.1 ${if (answer != null) "200 OK" else "404 Not Found"}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${page.size}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n"
                        it.getOutputStream().apply { write(head.toByteArray()); write(page); flush() }
                        answer?.fold({ code -> waiting.resume(code) }, { e -> waiting.resumeWithException(e) })
                    }
                } catch (_: IOException) { /* a browser that hung up; the next one may not */ }
            }
        }
    }

    suspend fun signOut() {
        file.delete()
        val old = lock.withLock { session.also { session = null } } ?: return
        try { http("$url/auth/v1/logout?scope=local", mapOf("apikey" to key, "authorization" to "Bearer ${old.access}"), ByteArray(0)) } catch (_: Problem) {}
    }

    // ---------- the Moonwalk server ----------

    private suspend fun headers(type: String) = mapOf("apikey" to key, "authorization" to "Bearer ${token()}", "content-type" to type)
    private fun refusal(answer: Answer) = Problem(answer.json().optString("error").ifEmpty {
        if (answer.status == 404) "My brain isn’t plugged in yet. The Moonwalk server still needs setting up." else "The Moonwalk server had a problem (${answer.status})."
    })

    private suspend fun call(path: String, body: ByteArray, type: String = "application/json"): Answer {
        val answer = http("$url/functions/v1/moonwalk/$path", headers(type), body)
        return if (answer.status < 300) answer else throw refusal(answer)
    }

    /** The plan, piece by piece, while it is still being written. */
    fun think(body: JSONObject): Flow<JSONObject> = callbackFlow {
        val bytes = body.toString().toByteArray()
        val connection = open("$url/functions/v1/moonwalk/think", headers("application/json"), bytes)
        threads.execute {
            try {
                val status = connection.send(bytes)
                if (status >= 300) throw refusal(Answer(status, connection.all()))
                connection.inputStream.bufferedReader().useLines { lines -> for (line in lines) if (line.isNotBlank() && trySendBlocking(JSONObject(line)).isFailure) break }
                close()
            } catch (e: Problem) { close(e) }
            catch (_: IOException) { close(Problem(OFFLINE)) }
            catch (_: JSONException) { close(Problem("The answer got lost on the way.")) }
        }
        awaitClose { threads.execute { connection.disconnect() } }
    }

    private val sockets by lazy { OkHttpClient.Builder().connectTimeout(6, TimeUnit.SECONDS).pingInterval(20, TimeUnit.SECONDS).build() }

    /** Opens a live conversation. The server sets it up and says where it is. After that the phone talks to it directly. */
    suspend fun live(body: JSONObject): Line {
        val door = call("live", body.toString().toByteArray()).json()
        val line = object : WebSocketListener(), Line {
            override val messages = Channel<JSONObject>(Channel.UNLIMITED)
            @Volatile override var open = true
            private val socket = sockets.newWebSocket(okhttp3.Request.Builder().url(door.optString("url")).build(), this)
            override fun send(message: JSONObject) { socket.send(message.toString()) }
            override fun close() { open = false; socket.close(1000, null); messages.close() }
            override fun onMessage(webSocket: WebSocket, text: String) { try { messages.trySend(JSONObject(text)) } catch (_: JSONException) {} }
            override fun onMessage(webSocket: WebSocket, bytes: ByteString) = onMessage(webSocket, bytes.utf8())
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) = close()
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { open = false; messages.close() }
        }
        line.send(door.optJSONObject("hello") ?: JSONObject())
        val first = withTimeoutOrNull(6_000) { line.messages.receiveCatching().getOrNull() }
        if (first?.has("setupComplete") != true) { line.close(); throw Problem(OFFLINE) }
        return line
    }

    /** Sends only the user's own words and the notes, never what is on screen. A web page can't write to the memory. */
    suspend fun remember(body: JSONObject): JSONObject = call("remember", body.toString().toByteArray()).json()
    /** One look at the screen, for something they want to be told about. */
    suspend fun watch(body: JSONObject): JSONObject = call("watch", body.toString().toByteArray()).json()
    suspend fun speak(text: String): ByteArray = call("speak", JSONObject().put("text", text).toString().toByteArray()).bytes
    suspend fun listen(wav: ByteArray): String = call("listen", wav, "audio/wav").json().optString("text").trim()
    suspend fun usage(): JSONObject = call("usage", ByteArray(0)).json()

    companion object {
        const val PORT = 53682
        private val PROVIDERS = listOf("google", "github")
        private fun safe(bytes: ByteArray) = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

        /** Pulls the code or an error out of the browser's request. Null means it was something else. */
        fun readCallback(line: String): Result<String>? {
            val link = try { URI(line.removePrefix("GET ").substringBefore(' ')) } catch (_: URISyntaxException) { return null }
            if (!line.startsWith("GET ") || link.path != "/callback") return null
            val query = link.rawQuery.orEmpty().split('&').associate { it.substringBefore('=') to URLDecoder.decode(it.substringAfter('=', ""), "UTF-8") }
            query["code"]?.let { return Result.success(it) }
            return (query["error_description"] ?: query["error"])?.let { Result.failure(Problem(it)) }
        }
    }
}

/** Locks the saved sign-in with a key that never leaves this phone's secure hardware. */
private object Vault {
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey("session", null) as? SecretKey)?.let { return it }
        val spec = KeyGenParameterSpec.Builder("session", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(spec) }.generateKey()
    }
    private fun cipher() = Cipher.getInstance("AES/GCM/NoPadding")

    fun seal(data: ByteArray): ByteArray = cipher().run { init(Cipher.ENCRYPT_MODE, key()); iv + doFinal(data) }
    fun open(data: ByteArray): ByteArray = cipher().run { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, data, 0, 12)); doFinal(data, 12, data.size - 12) }
}
