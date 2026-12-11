package io.s2qtech.shenk.sync

import java.security.MessageDigest
import okhttp3.Interceptor

/** Transport migration only; custom installations and encrypted profile contents stay intact. */
object BackendEndpointPolicy {
    const val LEGACY_API_BASE = "https://shenke-cloud-db.sq-muyi.workers.dev/api"
    const val PREVIOUS_ECS_API_BASE = "https://101.201.80.155/api"
    const val ECS_API_BASE = "https://api.shenk.top/api"
    const val REQUIRED_BACKEND_HEADER = "X-Shenk-Backend-Required"

    fun apiBase(value: String): String {
        val normalized = value.trim().trimEnd('/')
        return when (normalized) {
            LEGACY_API_BASE, PREVIOUS_ECS_API_BASE -> ECS_API_BASE
            else -> normalized
        }
    }

    fun cursorKey(value: String): String {
        val endpoint = apiBase(value)
        // The hostname serves the same ECS database. Keep RC3's committed cursor.
        val identity = if (endpoint == ECS_API_BASE) PREVIOUS_ECS_API_BASE else endpoint
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(identity.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        return "committed_pull_backend_v1:$digest"
    }

    fun productionGate(value: String) = Interceptor { chain ->
        val request = if (apiBase(value) == ECS_API_BASE) {
            chain.request().newBuilder().header(REQUIRED_BACKEND_HEADER, "production").build()
        } else {
            chain.request()
        }
        chain.proceed(request)
    }
}
