package com.dotmoon.moonwalk

import android.Manifest.permission.RECORD_AUDIO
import android.annotation.SuppressLint
import android.graphics.Color
import android.webkit.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.Base64

/** The interface: the same page the Windows app draws, with a phone's layout. It only ever loads our own files. */
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor")
class Page(private val host: Host, facts: JSONObject, private val gone: () -> Unit) : WebView(host.context) {
    private val facts = facts.toString()

    inner class Native {
        /** What the page has to know before it draws anything. */
        @JavascriptInterface fun facts() = this@Page.facts

        @JavascriptInterface fun call(id: Int, name: String, args: String) {
            Moon.scope.launch {
                val (worked, value) = try {
                    true to Moon.invoke(host, name, JSONObject(args))
                } catch (e: Problem) { false to e.text }
                catch (e: CancellationException) { false to "stopped" }
                catch (e: JSONException) { false to "I couldn’t read that." }
                catch (e: IOException) { false to "This phone is out of space." }
                val result = when (value) {
                    null, is Unit -> "null"
                    is ByteArray -> JSONObject().put("bytes64", Base64.getEncoder().encodeToString(value)).toString()
                    is JSONObject, is JSONArray -> value.toString()
                    else -> JSONObject.quote(value.toString())
                }
                evaluateJavascript("phoneReply($id,$worked,$result)", null)
            }
        }
    }

    init {
        setBackgroundColor(Color.TRANSPARENT)
        overScrollMode = OVER_SCROLL_NEVER
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true // the lines it has recorded in Portuguese
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
            useWideViewPort = true
            cacheMode = WebSettings.LOAD_NO_CACHE
        }
        setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        addJavascriptInterface(Native(), "Native")
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = if (request.url.host == HOME) file(request.url.path.orEmpty().trimStart('/')) else nothing()
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { gone(); return true }
        }
        webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                val mic = request.resources.filter { it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }
                if (mic.isNotEmpty() && request.origin.host == HOME && Moon.may(RECORD_AUDIO)) request.grant(mic.toTypedArray()) else request.deny()
            }
        }
        loadUrl("https://$HOME/index.html")
    }

    fun tell(event: JSONObject) = evaluateJavascript("window.phoneEvent?.($event)", null)

    private fun nothing() = WebResourceResponse("text/plain", null, 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    private fun file(name: String): WebResourceResponse {
        val kind = KINDS[name.substringAfterLast('.')] ?: return nothing()
        val stream = try { context.assets.open(name) } catch (_: IOException) { return nothing() }
        val body = if (name != "index.html") stream else {
            val page = String(stream.use { it.readBytes() })
                .replace("<html lang=\"en\">", "<html lang=\"en\" class=\"phone\">")
                .replace("<link rel=\"stylesheet\" href=\"style.css\">", "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,user-scalable=no,viewport-fit=cover\"><link rel=\"stylesheet\" href=\"style.css\"><link rel=\"stylesheet\" href=\"phone.css\"><script src=\"phone.js\" defer></script>")
            ByteArrayInputStream(page.toByteArray())
        }
        return WebResourceResponse(kind, if (kind.startsWith("text")) "utf-8" else null, 200, "OK", mapOf("Content-Security-Policy" to RULES, "Cache-Control" to "no-store"), body)
    }

    private companion object {
        /** A made-up address that can never exist on the internet. Requests to it are answered from inside the app. */
        const val HOME = "moonwalk.invalid"
        const val RULES = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'"
        val KINDS = mapOf("html" to "text/html", "js" to "text/javascript", "css" to "text/css", "woff2" to "font/woff2", "webp" to "image/webp", "jpg" to "image/jpeg", "mp3" to "audio/mpeg")
    }
}
