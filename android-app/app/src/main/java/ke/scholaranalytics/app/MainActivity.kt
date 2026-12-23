package ke.scholaranalytics.app

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import java.io.File
import java.util.concurrent.Executor

class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private var proxy: DohProxy? = null
    private var pickCallback: ValueCallback<Array<Uri>>? = null

    private val picker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val callback = pickCallback
        pickCallback = null
        callback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data))
    }

    /** Hosts the app may show inside itself; every other web address opens in the phone's browser. */
    private val ownHosts: Set<String> by lazy {
        setOf(
            Uri.parse(BuildConfig.APP_URL).host ?: "",
            "scholar-analytics-api.onrender.com",
            "scholar-analytics-frontend.vercel.app"
        )
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        web = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }
        setContentView(web)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            setSupportZoom(false)
            userAgentString = userAgentString + " ScholarAnalyticsApp/" + BuildConfig.VERSION_NAME
        }

        web.addJavascriptInterface(Bridge(), "AndroidApp")
        web.webViewClient = AppClient()
        web.webChromeClient = AppChrome()
        web.setDownloadListener { url, _, contentDisposition, mimeType, _ -> download(url, contentDisposition, mimeType) }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        openApp()
    }

    /** Routes the web view through the secure-DNS proxy, then opens the app address. */
    private fun openApp() {
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
                val p = proxy ?: DohProxy().also { proxy = it }
                val port = if (proxyPort > 0) proxyPort else p.start().also { proxyPort = it }
                val config = ProxyConfig.Builder().addProxyRule("127.0.0.1:$port").build()
                ProxyController.getInstance().setProxyOverride(
                    config,
                    Executor { it.run() },
                    Runnable { web.loadUrl(BuildConfig.APP_URL) }
                )
                return
            }
        } catch (_: Exception) {
            // fall through: open without the proxy
        }
        web.loadUrl(BuildConfig.APP_URL)
    }

    private var proxyPort = 0

    override fun onDestroy() {
        proxy?.stop()
        web.destroy()
        super.onDestroy()
    }

    /* ── page loading ─────────────────────────────────────── */

    private inner class AppClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            val scheme = uri.scheme ?: return false
            if ((scheme == "http" || scheme == "https") && ownHosts.contains(uri.host ?: "")) return false
            if (scheme == "blob" || scheme == "data" || scheme == "about" || scheme == "javascript") return false
            try { startActivity(Intent(Intent.ACTION_VIEW, uri)) } catch (_: ActivityNotFoundException) { }
            return true
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            val html = """
                <html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
                <body style="font-family:sans-serif;background:#0B1F3A;color:#fff;text-align:center;padding:48px 24px">
                <h2>Cannot connect</h2>
                <p>Check your internet connection, then try again.<br>If the server was asleep it can take up to a minute to wake.</p>
                <p><a href="javascript:AndroidApp.retry()" style="display:inline-block;background:#20B2AA;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:bold">Try again</a></p>
                </body></html>
            """.trimIndent()
            view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
        }
    }

    private inner class AppChrome : WebChromeClient() {
        override fun onShowFileChooser(
            view: WebView,
            callback: ValueCallback<Array<Uri>>,
            params: FileChooserParams
        ): Boolean {
            pickCallback?.onReceiveValue(null)
            pickCallback = callback
            return try {
                picker.launch(params.createIntent())
                true
            } catch (_: Exception) {
                pickCallback = null
                callback.onReceiveValue(null)
                false
            }
        }
    }

    /* ── saving files (PDF / Word / Excel made by the app) ── */

    private fun cleanName(name: String): String = name.replace(Regex("[^A-Za-z0-9._ -]"), "_")

    private fun download(url: String, contentDisposition: String?, mimeType: String?) {
        val name = cleanName(URLUtil.guessFileName(url, contentDisposition, mimeType))
        val mime = mimeType ?: "application/octet-stream"
        if (url.startsWith("blob:")) {
            // A file the page built itself: read it inside the page and hand the bytes to the app.
            val js = "(function(){fetch('" + url + "').then(function(r){return r.blob();}).then(function(b){" +
                "var f=new FileReader();f.onloadend=function(){AndroidApp.save('" + name + "',b.type||'" + mime + "',f.result);};" +
                "f.readAsDataURL(b);});})();"
            web.evaluateJavascript(js, null)
        } else {
            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: ActivityNotFoundException) { }
        }
    }

    inner class Bridge {
        @JavascriptInterface
        fun retry() {
            runOnUiThread { openApp() }
        }

        @JavascriptInterface
        fun save(name: String, mime: String, dataUrl: String) {
            try {
                val bytes = Base64.decode(dataUrl.substringAfter(','), Base64.DEFAULT)
                val safe = cleanName(name)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, safe)
                        put(MediaStore.Downloads.MIME_TYPE, mime)
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw IllegalStateException("Could not create the file")
                    contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                    runOnUiThread {
                        Toast.makeText(this@MainActivity, "Saved to Downloads: $safe", Toast.LENGTH_LONG).show()
                        try {
                            startActivity(
                                Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime)
                                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            )
                        } catch (_: Exception) { }
                    }
                } else {
                    val dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: filesDir
                    File(dir, safe).writeBytes(bytes)
                    runOnUiThread {
                        Toast.makeText(this@MainActivity, "Saved: ${dir.absolutePath}/$safe", Toast.LENGTH_LONG).show()
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    Toast.makeText(this@MainActivity, "Could not save the file: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }
    }
}
