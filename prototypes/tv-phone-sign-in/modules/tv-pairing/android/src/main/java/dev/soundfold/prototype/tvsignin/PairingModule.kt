package dev.soundfold.prototype.tvsignin

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.SystemClock
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.security.spec.ECGenParameterSpec
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLServerSocket
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager
import kotlin.concurrent.thread

private const val PAIRING_LIFETIME_MS = 120_000L
private const val IO_TIMEOUT_MS = 5_000
private const val KEY_ALIAS = "soundfold-prototype-tv-pairing"
private val TLS_PROTOCOLS = setOf("TLSv1.2", "TLSv1.3")
private val RANDOM = SecureRandom()
private val HEX_32_BYTES = Regex("[0-9a-f]{64}")

private class Pairing(
  val id: String,
  val server: SSLServerSocket,
  val keyStore: KeyStore,
  val token: String,
  val deadline: Long,
) {
  val client = AtomicReference<SSLSocket?>()
  val cancelled = AtomicBoolean()
  val finished = CountDownLatch(1)

  fun close() {
    runCatching { server.close() }
    runCatching { client.get()?.close() }
  }
}

class PairingModule : Module() {
  private val pairing = AtomicReference<Pairing?>()
  private val deadlines = Executors.newSingleThreadScheduledExecutor()

  override fun definition() = ModuleDefinition {
    Name("SoundfoldTvPairing")
    Events("onPairing")

    AsyncFunction("begin") { id: String ->
      runCatching { begin(id) }.getOrNull()
    }
    AsyncFunction("cancel") { id: String -> cancel(id) }
    AsyncFunction("send") { code: String, payload: String ->
      if (payload.length !in 1..8_192) {
        false
      } else {
        runCatching { send(code, payload) }.getOrDefault(false)
      }
    }
    AsyncFunction("navidromePasswordProof") { password: String ->
      // OpenSubsonic's existing password protocol requires MD5 of password + salt.
      val salt = randomHex(16)
      val token = MessageDigest.getInstance("MD5").digest((password + salt).toByteArray()).hex()
      mapOf("token" to token, "salt" to salt)
    }
    OnDestroy {
      pairing.get()?.let { cancel(it.id) }
      deadlines.shutdownNow()
    }
  }

  @Synchronized
  private fun begin(id: String): String? {
    val previous = pairing.get()
    if (previous != null && (!previous.server.isClosed || !previous.finished.await(1, TimeUnit.SECONDS))) return null
    val address = tvAddress() ?: return null
    val host = address.hostAddress ?: return null
    val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val (server, fingerprint) = try {
      createListener(keyStore, address)
    } catch (error: Exception) {
      runCatching { keyStore.deleteEntry(KEY_ALIAS) }
      throw error
    }
    val token = randomHex(32)
    val session = Pairing(id, server, keyStore, token, SystemClock.elapsedRealtime() + PAIRING_LIFETIME_MS)
    pairing.set(session)
    val expiration = deadlines.schedule({ session.close() }, PAIRING_LIFETIME_MS, TimeUnit.MILLISECONDS)
    thread(name = "soundfold-pairing") {
      try {
        receive(session)
      } finally {
        expiration.cancel(false)
      }
    }
    return "1|$host|${server.localPort}|$fingerprint|$token"
  }

  private fun tvAddress(): Inet4Address? {
    val context = appContext.reactContext ?: return null
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return null
    val network = manager.activeNetwork ?: return null
    val capabilities = manager.getNetworkCapabilities(network) ?: return null
    if (!capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
      !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    ) return null

    return manager.getLinkProperties(network)?.linkAddresses
      ?.mapNotNull { it.address as? Inet4Address }
      ?.firstOrNull { isLocalIpv4(it.hostAddress.orEmpty()) }
  }

  private fun createListener(keyStore: KeyStore, address: Inet4Address): Pair<SSLServerSocket, String> {
    val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
    generator.initialize(
      KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
        // Android TLS hashes the handshake before passing it to the signing key.
        .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256)
        .build(),
    )
    generator.generateKeyPair()
    val fingerprint = sha256(keyStore.getCertificate(KEY_ALIAS).encoded).hex()
    val keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
    keys.init(keyStore, null)
    val tls = SSLContext.getInstance("TLS")
    tls.init(keys.keyManagers, null, null)
    val listener = tls.serverSocketFactory.createServerSocket(0, 4, address) as SSLServerSocket
    try {
      listener.enabledProtocols = listener.supportedProtocols.filter { it in TLS_PROTOCOLS }.toTypedArray()
    } catch (error: Exception) {
      listener.close()
      throw error
    }
    return listener to fingerprint
  }

  private fun cancel(id: String) {
    pairing.get()?.takeIf { it.id == id }?.let {
      it.cancelled.set(true)
      it.close()
    }
  }

  private fun receive(session: Pairing) {
    var event = mapOf("id" to session.id, "state" to "unavailable")
    try {
      while (!session.server.isClosed) {
        val remaining = session.deadline - SystemClock.elapsedRealtime()
        if (remaining <= 0) {
          event = mapOf("id" to session.id, "state" to "expired")
          break
        }
        session.server.soTimeout = remaining.toInt()
        val client = try {
          session.server.accept() as SSLSocket
        } catch (_: SocketTimeoutException) {
          event = mapOf("id" to session.id, "state" to "expired")
          break
        }
        session.client.set(client)
        val payload = client.use { socket ->
          runCatching { receiveFrom(session, socket) }.getOrNull()
        }
        session.client.set(null)
        if (payload != null) {
          event = mapOf("id" to session.id, "state" to "received", "payload" to payload)
          break
        }
      }
    } catch (_: Exception) {
      // Report only a fixed state, never socket data or exception text.
    } finally {
      session.close()
      runCatching { session.keyStore.deleteEntry(KEY_ALIAS) }
      pairing.compareAndSet(session, null)
      session.finished.countDown()
      if (!session.cancelled.get()) {
        if (event["state"] == "unavailable" && SystemClock.elapsedRealtime() >= session.deadline) {
          event = mapOf("id" to session.id, "state" to "expired")
        }
        sendEvent("onPairing", event)
      }
    }
  }

  private fun receiveFrom(session: Pairing, client: SSLSocket): String? {
    val remaining = session.deadline - SystemClock.elapsedRealtime()
    if (remaining <= 0 || session.server.isClosed) return null
    client.soTimeout = minOf(remaining, IO_TIMEOUT_MS.toLong()).toInt()
    client.startHandshake()
    val input = DataInputStream(client.inputStream)
    val token = input.readUTF()
    if (!MessageDigest.isEqual(token.toByteArray(), session.token.toByteArray())) return null
    val payload = input.readUTF()
    if (payload.length !in 1..8_192 || session.server.isClosed ||
      SystemClock.elapsedRealtime() >= session.deadline
    ) return null

    // Accept the one-time token once, even when the phone misses the acknowledgment.
    runCatching {
      DataOutputStream(client.outputStream).apply {
        writeByte(1)
        flush()
      }
    }
    return payload
  }

  private fun send(code: String, payload: String): Boolean {
    if (code.length > 200) return false
    val parts = code.split('|')
    if (parts.size != 5) return false
    val (version, host, portText, fingerprint, token) = parts
    val port = portText.toIntOrNull()?.takeIf { it in 1..65_535 } ?: return false
    if (version != "1" || !isLocalIpv4(host) || !HEX_32_BYTES.matches(fingerprint) || !HEX_32_BYTES.matches(token)) {
      return false
    }

    val expected = fingerprint.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    val trust = object : X509TrustManager {
      override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()

      override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {
        throw CertificateException("Client certificates are unused")
      }

      override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
        val certificate = chain.singleOrNull() ?: throw CertificateException("Expected the TV certificate")
        certificate.checkValidity()
        if (!MessageDigest.isEqual(sha256(certificate.encoded), expected)) {
          throw CertificateException("TV certificate mismatch")
        }
      }
    }
    val tls = SSLContext.getInstance("TLS")
    tls.init(null, arrayOf(trust), null)

    return Socket().use { connection ->
      connection.connect(InetSocketAddress(host, port), IO_TIMEOUT_MS)
      (tls.socketFactory.createSocket(connection, host, port, true) as SSLSocket).use { socket ->
        socket.enabledProtocols = socket.supportedProtocols.filter { it in TLS_PROTOCOLS }.toTypedArray()
        socket.soTimeout = IO_TIMEOUT_MS
        socket.startHandshake()
        DataOutputStream(socket.outputStream).apply {
          writeUTF(token)
          writeUTF(payload)
          flush()
        }
        DataInputStream(socket.inputStream).readUnsignedByte() == 1
      }
    }
  }
}

private fun isLocalIpv4(host: String): Boolean {
  val octets = host.split('.')
  if (octets.size != 4) return false
  val numbers = octets.map { part ->
    part.toIntOrNull()?.takeIf { it in 0..255 && it.toString() == part } ?: return false
  }
  val (first, second) = numbers
  return first == 10 || (first == 172 && second in 16..31) || (first == 192 && second == 168) ||
    (first == 169 && second == 254)
}

private fun randomHex(size: Int): String = ByteArray(size).apply(RANDOM::nextBytes).hex()

private fun ByteArray.hex(): String = joinToString("") { "%02x".format(it.toInt() and 0xff) }

private fun sha256(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)
