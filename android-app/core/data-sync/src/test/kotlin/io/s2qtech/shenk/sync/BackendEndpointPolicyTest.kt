package io.s2qtech.shenk.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody

class BackendEndpointPolicyTest {
    @Test
    fun migratedClientsRequireProductionBeforeSendingToTheNewBackend() {
        for (endpoint in listOf(BackendEndpointPolicy.LEGACY_API_BASE, BackendEndpointPolicy.ECS_API_BASE)) {
            assertEquals("production", observedProductionGate(endpoint))
        }
        assertEquals(null, observedProductionGate("https://custom.example.invalid/api"))
    }

    private fun observedProductionGate(endpoint: String): String? {
        var gate: String? = null
        val client = OkHttpClient.Builder()
            .addInterceptor(BackendEndpointPolicy.productionGate(endpoint))
            .addInterceptor { chain ->
                gate = chain.request().header(BackendEndpointPolicy.REQUIRED_BACKEND_HEADER)
                Response.Builder()
                    .request(chain.request())
                    .protocol(Protocol.HTTP_1_1)
                    .code(503)
                    .message("synthetic staging rejection")
                    .body("{}".toResponseBody())
                    .build()
            }
            .build()
        client.newCall(Request.Builder().url("${BackendEndpointPolicy.apiBase(endpoint)}/health").build())
            .execute().use { assertEquals(503, it.code) }
        return gate
    }

    @Test
    fun legacyProfileAndExplicitEcsShareTransportAndCursorButCustomEndpointsRemainSeparate() {
        val legacy = BackendEndpointPolicy.LEGACY_API_BASE
        val ecs = BackendEndpointPolicy.ECS_API_BASE
        assertEquals(ecs, BackendEndpointPolicy.apiBase(" $legacy/ "))
        assertEquals(BackendEndpointPolicy.cursorKey(ecs), BackendEndpointPolicy.cursorKey(legacy))
        assertEquals("https://custom.example.invalid/api", BackendEndpointPolicy.apiBase("https://custom.example.invalid/api/"))
        assertNotEquals(BackendEndpointPolicy.cursorKey(ecs), BackendEndpointPolicy.cursorKey("https://custom.example.invalid/api"))
        assertNotEquals(SyncEngine.META_LAST_PULL_AT, BackendEndpointPolicy.cursorKey(ecs))
    }
}
