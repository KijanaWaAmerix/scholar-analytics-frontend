package ke.scholaranalytics.app

import okhttp3.Dns
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.dnsoverhttps.DnsOverHttps
import java.io.IOException
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * A tiny proxy that lives inside the app (127.0.0.1 only).
 *
 * Some mobile providers' DNS fails to find sites like vercel.app or onrender.com, so the page "cannot be reached".
 * The web view is told to send its connections through this proxy. The proxy looks the address up with
 * DNS-over-HTTPS (Google, then Cloudflare, then the phone's own DNS as the last resort) and then simply
 * passes the encrypted bytes along. The traffic stays encrypted end to end; the proxy cannot read it.
 */
class DohProxy {

    private val http = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()

    private val resolvers: List<Dns> by lazy {
        listOf(
            DnsOverHttps.Builder()
                .client(http)
                .url("https://dns.google/dns-query".toHttpUrl())
                .bootstrapDnsHosts(listOf(InetAddress.getByName("8.8.8.8"), InetAddress.getByName("8.8.4.4")))
                .build(),
            DnsOverHttps.Builder()
                .client(http)
                .url("https://cloudflare-dns.com/dns-query".toHttpUrl())
                .bootstrapDnsHosts(listOf(InetAddress.getByName("1.1.1.1"), InetAddress.getByName("1.0.0.1")))
                .build(),
            Dns.SYSTEM
        )
    }

    private val cache = ConcurrentHashMap<String, Pair<Long, List<InetAddress>>>()
    private val pool = Executors.newCachedThreadPool { r -> Thread(r).apply { isDaemon = true } }
    private var server: ServerSocket? = null

    /** Starts listening and returns the local port. */
    fun start(): Int {
        val s = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
        server = s
        pool.execute {
            while (!s.isClosed) {
                try {
                    val client = s.accept()
                    pool.execute { handle(client) }
                } catch (_: IOException) {
                    break
                }
            }
        }
        return s.localPort
    }

    fun stop() {
        try { server?.close() } catch (_: IOException) { }
    }

    private fun resolve(host: String): List<InetAddress> {
        val now = System.currentTimeMillis()
        cache[host]?.let { (at, list) -> if (now - at < 5 * 60 * 1000) return list }
        for (dns in resolvers) {
            try {
                val found = dns.lookup(host)
                if (found.isNotEmpty()) {
                    val ordered = found.sortedBy { if (it is Inet4Address) 0 else 1 }   // IPv4 first: most phone networks
                    cache[host] = now to ordered
                    return ordered
                }
            } catch (_: Exception) {
                // try the next resolver
            }
        }
        return emptyList()
    }

    private fun readHead(input: java.io.InputStream): String? {
        val sb = StringBuilder()
        while (sb.length < 8192) {
            val b = input.read()
            if (b < 0) return null
            sb.append(b.toChar())
            if (sb.endsWith("\r\n\r\n")) return sb.toString()
        }
        return null
    }

    private fun handle(client: Socket) {
        var upstream: Socket? = null
        try {
            client.soTimeout = 30_000
            val head = readHead(client.getInputStream()) ?: return closeQuiet(client)
            val parts = head.substringBefore("\r\n").split(" ")
            val out = client.getOutputStream()
            if (parts.size < 2 || parts[0] != "CONNECT") {
                out.write("HTTP/1.1 405 Method Not Allowed\r\n\r\n".toByteArray()); out.flush()
                return closeQuiet(client)
            }
            val host = parts[1].substringBeforeLast(':')
            val port = parts[1].substringAfterLast(':').toIntOrNull() ?: 443

            for (address in resolve(host)) {
                try {
                    val s = Socket()
                    s.connect(InetSocketAddress(address, port), 10_000)
                    upstream = s
                    break
                } catch (_: IOException) {
                    // try the next address
                }
            }
            val up = upstream
            if (up == null) {
                out.write("HTTP/1.1 502 Bad Gateway\r\n\r\n".toByteArray()); out.flush()
                return closeQuiet(client)
            }
            out.write("HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray()); out.flush()
            client.soTimeout = 0
            pool.execute { pipe(up, client) }
            pipe(client, up)
        } catch (_: Exception) {
            closeQuiet(client)
            upstream?.let { closeQuiet(it) }
        }
    }

    /** Copies everything from [from] to [to]; when either side ends, both are closed. */
    private fun pipe(from: Socket, to: Socket) {
        try {
            val buf = ByteArray(16 * 1024)
            val input = from.getInputStream()
            val output = to.getOutputStream()
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                output.write(buf, 0, n)
                output.flush()
            }
        } catch (_: IOException) {
            // connection ended
        } finally {
            closeQuiet(from)
            closeQuiet(to)
        }
    }

    private fun closeQuiet(s: Socket) {
        try { s.close() } catch (_: IOException) { }
    }
}
