package io.s2qtech.shenk.sync

import androidx.room.withTransaction
import io.s2qtech.shenk.model.ContractVersion
import io.s2qtech.shenk.model.CoachRequest
import io.s2qtech.shenk.model.CoachResult
import io.s2qtech.shenk.model.activePolicy
import io.s2qtech.shenk.model.buildCoachContext
import io.s2qtech.shenk.model.coachResult
import io.s2qtech.shenk.model.SharedEntityOwner
import io.s2qtech.shenk.model.SharedRecord
import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import java.security.MessageDigest
import java.time.Instant
import java.time.LocalDate
import java.util.concurrent.TimeUnit
import java.util.UUID
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.flow.flowOn
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.HttpException
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Path
import retrofit2.http.POST

data class DailyReview(
    val id: String,
    val date: String,
    val version: Int,
    val status: String,
    val conclusion: String,
    val assessment: String,
    val actions: List<String>,
    val evidence: List<String>,
    val cautions: List<String>,
    val localSuggestion: DailyReviewSuggestion?,
    val inputDigest: String,
    val provider: String,
    val model: String,
    val generatedAt: String,
)

data class DailyReviewSuggestion(
    val date: String,
    val title: String,
    val trainingType: String,
    val estimatedMinutes: Int? = null,
    val reason: String? = null,
)

data class DailyReviewState(
    val review: DailyReview? = null,
    val jobState: String? = null,
    val jobError: String? = null,
    val jobAttempts: Int = 0,
    val jobNextAttemptAt: Long? = null,
)

data class DailyReviewPreparation(
    val inputDigest: String,
    val snapshot: JsonObject,
    val missingCriticalFields: List<String>,
    val hasConfirmedDayRecord: Boolean,
)

data class DailyReviewEnqueueResult(
    val queued: Boolean,
    val missingCriticalFields: List<String>,
    val configurationMissing: Boolean = false,
    val dayRecordMissing: Boolean = false,
)

enum class DailyReviewProcessResult { NONE, COMPLETED, WAITING, RETRY, FAILED }

enum class AiProviderConnectionFailure {
    CLOUD_AUTH,
    KEY_REJECTED,
    BALANCE_OR_QUOTA,
    RATE_LIMITED,
    MODEL_UNAVAILABLE,
    PROVIDER_UNAVAILABLE,
    INVALID_RESPONSE,
    NETWORK,
    UNKNOWN,
}

class AiProviderConnectionException(
    val failure: AiProviderConnectionFailure,
    cause: Throwable? = null,
) : Exception(failure.name.lowercase(), cause)

interface WorkerAiApi {
    @POST("ai/connection-test")
    suspend fun connectionTest(@Body request: JsonObject): JsonObject

    @POST("ai/daily-review")
    suspend fun dailyReview(@Body request: JsonObject): JsonObject

    @GET("ai/daily-review-jobs/{jobId}")
    suspend fun dailyReviewJob(@Path("jobId") jobId: String): JsonObject
}

interface EcsCoachApi : WorkerAiApi {
    @POST("ai/coach-proposals")
    suspend fun submitCoach(@Body request: JsonObject): JsonObject

    @GET("ai/coach-proposals/{jobId}")
    suspend fun pollCoach(@Path("jobId") jobId: String): JsonObject
}

object WorkerAiApiFactory {
    fun create(apiBase: String, token: String, json: Json): WorkerAiApi {
        require(apiBase.startsWith("https://")) { "cloud API must use HTTPS" }
        require(token.isNotBlank()) { "cloud token is required" }
        val client = OkHttpClient.Builder()
            .addInterceptor(BackendEndpointPolicy.productionGate(apiBase))
            .connectTimeout(DAILY_REVIEW_CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .callTimeout(30, TimeUnit.SECONDS)
            .addInterceptor { chain ->
                val request = chain.request().newBuilder()
                        .header("Authorization", "Bearer $token")
                        .build()
                val readTimeout = if (request.url.encodedPath.endsWith("/ai/connection-test")) {
                    AI_CONNECTION_TEST_READ_TIMEOUT_SECONDS
                } else {
                    30L
                }
                chain.withReadTimeout(readTimeout.toInt(), TimeUnit.SECONDS).proceed(request)
            }
            .build()
        return Retrofit.Builder()
            .baseUrl("${BackendEndpointPolicy.apiBase(apiBase)}/")
            .client(client)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(EcsCoachApi::class.java)
    }
}

class DailyReviewRepository(
    private val database: ShenkDatabase,
    private val records: LocalFirstRepository,
    private val preferences: DevicePreferencesStore,
    private val secrets: SecretStore,
    private val json: Json = Json { ignoreUnknownKeys = true },
    private val nowMillis: () -> Long = System::currentTimeMillis,
    private val nowInstant: () -> String = { Instant.now().toString() },
    private val apiFactory: (String, String, Json) -> WorkerAiApi = WorkerAiApiFactory::create,
) {
    private var cachedApi: Triple<String, String, WorkerAiApi>? = null

    @Synchronized
    private fun apiFor(base: String, token: String): WorkerAiApi {
        val cached = cachedApi
        if (cached != null && cached.first == base && cached.second == token) return cached.third
        return apiFactory(base, token, json).also { cachedApi = Triple(base, token, it) }
    }

    // One authenticated, encrypted value binds each key to the exact tested service.
    // RC5's original key, if present, belongs only to the original DeepSeek endpoint.
    private suspend fun providerProfile(): Pair<AiProviderSettings, String?> {
        val value = secrets.get(SecretName.AI_PROVIDER_PROFILE)
            ?: return AiProviderSettings() to secrets.get(SecretName.AI_PROVIDER_KEY)
        val data = json.parseToJsonElement(value).jsonObject
        val settings = AiProviderSettings(data.getValue("id").jsonPrimitive.content,
            data.getValue("baseUrl").jsonPrimitive.content, data.getValue("model").jsonPrimitive.content,
            autoRoute = data["autoRoute"] == JsonPrimitive(true),
            solHigh = data["solHigh"] == JsonPrimitive(true),
            astraHigh = data["astraHigh"] == JsonPrimitive(true))
        require(settings.configured)
        return settings to data.getValue("apiKey").jsonPrimitive.content
    }

    suspend fun coachStyle() = preferences.coachStyle()
    suspend fun setCoachStyle(tone: String, detail: String) = preferences.setCoachStyle(tone, detail)

    suspend fun providerSettings(): AiProviderSettings = providerProfile().first

    suspend fun hasProviderKey(): Boolean = !providerProfile().second.isNullOrBlank()

    suspend fun testAndConfigureProvider(settings: AiProviderSettings, candidateApiKey: String?): Boolean {
        val endpoint = preferences.syncSettings()
        require(endpoint.apiBase.startsWith("https://")) { "cloud_not_configured" }
        val token = secrets.get(SecretName.SHENK_TOKEN) ?: error("cloud_not_configured")
        require(settings.configured) { "invalid_ai_provider_configuration" }
        val (previous, currentKey) = providerProfile()
        val candidate = candidateApiKey?.trim()?.takeIf { it.isNotEmpty() } ?: currentKey?.takeIf { settings.canReuseKey(previous) }
            ?: error("ai_key_missing")
        val api = apiFor(endpoint.apiBase, token)
        val response = try {
            api.connectionTest(providerRequest(settings, candidate))
        } catch (error: HttpException) {
            throw mapConnectionFailure(error)
        } catch (error: IOException) {
            throw AiProviderConnectionException(AiProviderConnectionFailure.NETWORK, error)
        }
        val succeeded = response["ok"]?.jsonPrimitive?.contentOrNull == "true" &&
            response.string("provider") == settings.provider && response.string("model") == settings.model
        if (succeeded) {
            check(previous == settings || !database.aiReviewJobs().hasOutstanding()) { "ai_jobs_pending" }
            val local = buildJsonObject {
                providerRequest(settings, candidate).getValue("provider").jsonObject.forEach(::put)
                if (settings.autoRoute) put("autoRoute", JsonPrimitive(true))
                if (settings.astraHigh) put("astraHigh", JsonPrimitive(true))
                if (settings.solHigh) put("solHigh", JsonPrimitive(true))
            }
            secrets.put(SecretName.AI_PROVIDER_PROFILE, local.toString())
        }
        return succeeded
    }

    suspend fun nextRunDelayMillis(): Long? = database.aiReviewJobs().nextScheduledAt()?.let { scheduled ->
        (scheduled - nowMillis()).coerceAtLeast(0L)
    }

    fun observe(date: LocalDate): Flow<DailyReviewState> = combine(
        records.observeActive("daily_reviews"),
        database.aiReviewJobs().observeLatest(date.toString()),
        records.observeActive("training_logs"),
    ) { reviews, job, trainingLogs ->
        DailyReviewState(
            review = reviews.mapNotNull(::decodeReview)
                .filter { it.date == date.toString() && it.status == "generated" }
                .maxByOrNull { it.version }
                ?.takeIf { hasConfirmedDayRecord(date, trainingLogs) },
            jobState = job?.state,
            jobError = job?.lastError,
            jobAttempts = job?.attempts ?: 0,
            jobNextAttemptAt = job?.nextAttemptAt,
        )
    }.flowOn(Dispatchers.Default)

    suspend fun recoverInterruptedJobs(): Int {
        val now = nowMillis()
        return database.aiReviewJobs().recoverStaleRunning(now - STALE_RUNNING_MILLIS, now)
    }

    suspend fun prepare(date: LocalDate): DailyReviewPreparation {
        val all = records.allRecords().filter { it.deletedAt == null }
        val start = date.minusDays(13)
        val policies = listOf("goal_sets", "coach_strategies").mapNotNull { activePolicy(all, it, date) }
        val relevant = (all.filter { record ->
            record.entity in REVIEW_INPUT_ENTITIES && record.entity !in setOf("goal_sets", "coach_strategies") && record.data.dateOrNull()?.let { value ->
                runCatching { LocalDate.parse(value) }.getOrNull()?.let { it in start..date }
            } == true
        } + policies).distinctBy { it.entity to it.id }
            .sortedWith(compareBy<SharedRecord>({ it.entity }, { it.data.dateOrNull() }, { it.id }))
        val todayCheckin = relevant.asSequence()
            .filter { it.entity == "status_checkins" && it.data.dateOrNull() == date.toString() }
            .filter { it.data.string("kind") == "morning" }
            .maxByOrNull { it.data.string("observedAt").orEmpty() }
        val missing = buildList {
            if (todayCheckin == null) {
                add("晨起状态")
            } else {
                if (todayCheckin.data.int("sleepDurationMinutes") == null) add("睡眠时长")
                if (todayCheckin.data.int("sleepQuality") == null) add("睡眠感受")
                if (todayCheckin.data.int("energy") == null) add("精力")
                if (todayCheckin.data.int("fatigue") == null) add("疲劳")
            }
        }
        val (tone, detail) = coachStyle()
        val snapshot = buildJsonObject {
            put("schema", JsonPrimitive("daily_review_snapshot"))
            put("tone", JsonPrimitive(tone))
            put("detail", JsonPrimitive(detail))
            put("reviewPolicyVersion", JsonPrimitive(3))
            put("contractVersion", JsonPrimitive(ContractVersion.PLANNED))
            put("date", JsonPrimitive(date.toString()))
            put("missingCriticalFields", buildJsonArray { missing.forEach { add(JsonPrimitive(it)) } })
            put("records", buildJsonArray {
                relevant.forEach { record ->
                    add(buildJsonObject {
                        put("entity", JsonPrimitive(record.entity))
                        put("id", JsonPrimitive(record.id))
                        put("data", canonicalize(record.data))
                    })
                }
            })
        }
        val canonical = json.encodeToString(JsonObject.serializer(), canonicalize(snapshot).jsonObject)
        return DailyReviewPreparation(
            inputDigest = "sha256:${canonical.sha256()}",
            snapshot = snapshot,
            missingCriticalFields = missing,
            hasConfirmedDayRecord = hasConfirmedDayRecord(date, relevant),
        )
    }

    suspend fun enqueue(
        date: LocalDate,
        allowIncomplete: Boolean = false,
        regenerate: Boolean = false,
    ): DailyReviewEnqueueResult {
        recoverInterruptedJobs()
        val preparation = prepare(date)
        if (!preparation.hasConfirmedDayRecord) {
            return DailyReviewEnqueueResult(false, preparation.missingCriticalFields, dayRecordMissing = true)
        }
        if (preparation.missingCriticalFields.isNotEmpty() && !allowIncomplete) {
            return DailyReviewEnqueueResult(false, preparation.missingCriticalFields)
        }
        val settings = providerSettings()
        if (!settings.configured || !hasProviderKey()) {
            return DailyReviewEnqueueResult(
                queued = false,
                missingCriticalFields = preparation.missingCriticalFields,
                configurationMissing = true,
            )
        }
        return database.withTransaction {
            if (regenerate && database.aiReviewJobs().findActive(date.toString()) != null) {
                return@withTransaction DailyReviewEnqueueResult(true, preparation.missingCriticalFields)
            }
            val existing = database.aiReviewJobs().find(date.toString(), preparation.inputDigest)
            when (existing?.state) {
                "COMPLETED" -> if (!regenerate) return@withTransaction DailyReviewEnqueueResult(false, preparation.missingCriticalFields)
                "PENDING", "RUNNING", "AWAITING_SERVER" -> return@withTransaction DailyReviewEnqueueResult(true, preparation.missingCriticalFields)
                "RETRY", "FAILED" -> {
                    database.metadata().delete(deadlineKey(existing.jobId))
                    database.aiReviewJobs().activate(
                        jobId = existing.jobId,
                        attempts = if (existing.state == "FAILED") 0 else existing.attempts,
                        now = nowMillis(),
                    )
                    return@withTransaction DailyReviewEnqueueResult(true, preparation.missingCriticalFields)
                }
            }
            val now = nowMillis()
            database.aiReviewJobs().supersedeOtherInputs(date.toString(), preparation.inputDigest, now)
            database.aiReviewJobs().put(
                AiReviewJobEntity(
                    jobId = if (regenerate) "daily-review:$date:${UUID.randomUUID()}"
                        else "daily-review:${date}:${preparation.inputDigest.removePrefix("sha256:").take(16)}",
                    date = date.toString(),
                    inputDigest = preparation.inputDigest,
                    snapshotJson = json.encodeToString(JsonObject.serializer(), preparation.snapshot),
                    allowIncomplete = allowIncomplete,
                    state = "PENDING",
                    attempts = 0,
                    nextAttemptAt = now,
                    lastError = null,
                    createdAt = now,
                    updatedAt = now,
                ),
            )
            DailyReviewEnqueueResult(true, preparation.missingCriticalFields)
        }
    }

    suspend fun requeueIfReviewed(date: LocalDate): DailyReviewEnqueueResult? {
        val hasReview = records.allRecords().any { record ->
            record.entity == "daily_reviews" && record.deletedAt == null && record.data.dateOrNull() == date.toString()
        }
        return if (hasReview) enqueue(date, allowIncomplete = true) else null
    }

    suspend fun testConnection(): Boolean {
        val client = configuredClient()
        val response = client.api.connectionTest(providerRequest(client.settings, client.key))
        return response["ok"]?.jsonPrimitive?.contentOrNull == "true"
    }

    suspend fun processNext(): DailyReviewProcessResult {
        val job = database.withTransaction {
            val due = database.aiReviewJobs().nextDue(nowMillis()) ?: return@withTransaction null
            updateJob(due, "RUNNING", due.attempts, nowMillis(), null)
            due
        } ?: return DailyReviewProcessResult.NONE
        return try {
            val deadline = database.metadata().get(deadlineKey(job.jobId))?.toLongOrNull()
                ?: (nowMillis() + STATUS_WAIT_MILLIS).also {
                    database.metadata().put(SyncMetadataEntity(deadlineKey(job.jobId), it.toString()))
                }
            val client = configuredClient()
            val response = if (job.state == "AWAITING_SERVER") {
                client.api.dailyReviewJob(job.jobId)
            } else {
                val snapshot = json.parseToJsonElement(job.snapshotJson).jsonObject
                val request = providerRequest(client.settings, client.key).toMutableMap().let { fields ->
                    JsonObject(fields + mapOf(
                        "snapshot" to snapshot,
                        "jobId" to JsonPrimitive(job.jobId),
                        "inputDigest" to JsonPrimitive(job.inputDigest),
                        "retry" to JsonPrimitive(true),
                    ))
                }
                client.api.dailyReview(request)
            }
            when (response["state"]?.jsonPrimitive?.contentOrNull) {
                "RUNNING" -> {
                    // After reconnecting, accept an already completed result
                    // before deciding the online wait has expired.
                    if (nowMillis() >= deadline) {
                        updateJob(job, "FAILED", job.attempts, Long.MAX_VALUE, "ai_status_timeout")
                        return DailyReviewProcessResult.FAILED
                    }
                    updateJob(job, "AWAITING_SERVER", job.attempts, nowMillis() + SERVER_POLL_MILLIS, null)
                    DailyReviewProcessResult.WAITING
                }
                "FAILED" -> {
                    val code = response["error"]?.jsonPrimitive?.contentOrNull ?: "ai_provider_unknown"
                    updateJob(job, "FAILED", job.attempts + 1, Long.MAX_VALUE, code)
                    DailyReviewProcessResult.FAILED
                }
                "SUCCEEDED" -> {
                    val review = response["review"]?.jsonObject
                        ?: throw IllegalStateException("provider_response_invalid")
                    val saved = database.withTransaction {
                        val current = database.aiReviewJobs().get(job.jobId)
                        val input = prepare(LocalDate.parse(job.date))
                        if (current == null || current.state == "SUPERSEDED" ||
                            !input.hasConfirmedDayRecord || input.inputDigest != job.inputDigest
                        ) {
                            updateJob(job, "SUPERSEDED", job.attempts, Long.MAX_VALUE, null)
                            false
                        } else {
                            persistGenerated(job, client.settings, review)
                            updateJob(job, "COMPLETED", job.attempts, Long.MAX_VALUE, null)
                            true
                        }
                    }
                    database.metadata().delete(deadlineKey(job.jobId))
                    if (saved) DailyReviewProcessResult.COMPLETED else DailyReviewProcessResult.NONE
                }
                else -> throw IllegalStateException("provider_response_invalid")
            }
        } catch (error: Throwable) {
            if (error is CancellationException) throw error
            if (error is IOException) {
                val attempts = job.attempts + 1
                val deadline = database.metadata().get(deadlineKey(job.jobId))?.toLongOrNull()
                if (attempts >= MAX_REVIEW_ATTEMPTS || deadline?.let { nowMillis() >= it } == true) {
                    updateJob(job, "FAILED", attempts, Long.MAX_VALUE, "ai_status_timeout")
                    return DailyReviewProcessResult.FAILED
                }
                // Re-submit the same id after an uncertain POST; polling alone
                // cannot recover a request that never reached the Worker.
                updateJob(job, if (job.state == "AWAITING_SERVER") "AWAITING_SERVER" else "PENDING", attempts, nowMillis() + SERVER_POLL_MILLIS, null)
                return DailyReviewProcessResult.WAITING
            }
            val attempts = job.attempts + 1
            val code = when (error) {
                is HttpException -> workerErrorCode(error)
                else -> dailyReviewTransportErrorCode(error)
            }
            if (attempts >= MAX_REVIEW_ATTEMPTS || code in PERMANENT_REVIEW_ERRORS) {
                updateJob(job, "FAILED", attempts, Long.MAX_VALUE, code)
                DailyReviewProcessResult.FAILED
            } else {
                val retry = nowMillis() + retryDelay(attempts)
                updateJob(job, "RETRY", attempts, retry, code)
                DailyReviewProcessResult.RETRY
            }
        }
    }

    private suspend fun persistGenerated(job: AiReviewJobEntity, settings: AiProviderSettings, result: JsonObject) {
        val conclusion = result.string("conclusion")?.trim().orEmpty()
        require(conclusion.isNotBlank()) { "provider_response_invalid" }
        val assessment = result.string("assessment")?.trim().orEmpty()
        val localSuggestion = result.objectOrNull("localSuggestion")
        val evidence = result.stringList("evidence")
        val actions = result.stringList("actions")
        val cautions = result.stringList("cautions")
        val existing = records.allRecords().filter { it.entity == "daily_reviews" && it.deletedAt == null }
            .mapNotNull { record -> decodeReview(record)?.let { it to record } }
            .filter { it.first.date == job.date }
        val version = (existing.maxOfOrNull { it.first.version } ?: 0) + 1
        val generatedAt = nowInstant()
        val updates = buildList {
            existing.filter { it.first.status == "generated" }.forEach { (_, record) ->
                add(record.withReviewStatus("invalidated") to SharedEntityOwner.AI_REVIEW)
            }
            val id = "daily_review:${job.date}:$version"
            val data = buildJsonObject {
                put("id", JsonPrimitive(id))
                put("date", JsonPrimitive(job.date))
                put("version", JsonPrimitive(version))
                put("status", JsonPrimitive("generated"))
                put("conclusion", JsonPrimitive(conclusion.take(120)))
                put("assessment", JsonPrimitive(assessment.take(600)))
                put("actions", buildJsonArray { actions.take(6).forEach { add(JsonPrimitive(it.take(300))) } })
                put("evidence", buildJsonArray { evidence.take(8).forEach { add(JsonPrimitive(it.take(300))) } })
                put("cautions", buildJsonArray { cautions.take(8).forEach { add(JsonPrimitive(it.take(300))) } })
                put("localSuggestion", localSuggestion ?: JsonNull)
                put("inputDigest", JsonPrimitive(job.inputDigest))
                put("provider", JsonPrimitive(settings.provider))
                put("model", JsonPrimitive(settings.model))
                put("generatedAt", JsonPrimitive(generatedAt))
            }
            add(SharedRecord.create("daily_reviews", id, data, contractVersion = ContractVersion.PLANNED) to SharedEntityOwner.AI_REVIEW)
        }
        records.persistOwnedBatchAndEnqueue(updates)
    }

    suspend fun propose(request: CoachRequest, retryFailed: Boolean = false): CoachResult {
        val (tone, detail) = coachStyle()
        val client = configuredClient()
        val settings = if (request.dialog) client.settings.forCoach() else client.settings
        val input = withContext(Dispatchers.Default) {
            val (all, pending) = records.coachRecords()
            buildCoachContext(all, request.copy(tone = tone, detail = detail, pending = pending,
                autoRoute = settings.autoRoute, solHigh = settings.solHigh, astraHigh = settings.astraHigh), LocalDate.now())
        }
        val api = client.api as EcsCoachApi
        val hash = input.jobKey(settings.provider, settings.model, settings.baseUrl)
        val jobId = "coach_$hash"
        val body = buildJsonObject {
            providerRequest(settings, client.key).forEach(::put)
            put("snapshot", input.snapshot)
            put("jobId", JsonPrimitive(jobId))
            put("inputDigest", JsonPrimitive("sha256:$hash"))
            if (retryFailed) put("retry", JsonPrimitive(true))
        }
        // Two devices can queue behind each other on the single executor.
        return withTimeout(if (settings.astraHigh && request.dialog) 330_000L else 180_000L) {
            var response = api.submitCoach(body)
            while (response.string("state") == "RUNNING") {
                check(response.string("jobId") == jobId)
                delay(2_000)
                response = api.pollCoach(jobId)
            }
            check(response.string("jobId") == jobId)
            if (response.string("state") == "FAILED") throw CoachGenerationFailed(response.string("error"))
            check(response.string("state") == "SUCCEEDED")
            val usage = response["usage"] as? JsonObject
            val sources = if (settings.astraHigh) lookupLabel(usage?.get("coachLookup") as? JsonObject) else null
            val model = if (!settings.astraHigh && !settings.autoRoute) null else when (usage?.string("coachModel")) {
                SOL_MODEL -> "Sol"
                ASTRA_MODEL -> if (settings.astraHigh) "Astra High" else "Astra"
                else -> null
            }
            when (val result = coachResult(input, response.getValue("proposal").jsonObject, jobId, Instant.parse(nowInstant()))) {
                is CoachResult.Advice -> result.copy(coachModel = model, lookupLabel = sources)
                is CoachResult.Draft -> result.copy(coachModel = model, lookupLabel = sources)
                else -> result
            }
        }
    }

    // Only server counts and public identifiers. CoachTurn only contains reply.text.
    private fun lookupLabel(trace: JsonObject?): String? {
        if (trace == null) return null
        fun count(key: String, max: Int) = (trace[key] as? JsonPrimitive)?.intOrNull?.takeIf { it in 0..max } ?: 0
        val history = count("history", 4)
        val blocked = count("blocked", history)
        val searches = count("searches", 2)
        val ids = (trace["pmids"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
            .filter { Regex("[0-9]{6,9}").matches(it) }.distinct().take(4)
        return buildList {
            if (history > blocked) add("已查历史 " + (history - blocked) + " 项")
            if (blocked > 0) add("有 " + blocked + " 项历史暂不可用")
            if (ids.isNotEmpty()) add("PMID " + ids.joinToString("、"))
            if (count("unavailable", searches) > 0) add("文献检索未完成")
            else if (searches > 0 && ids.isEmpty()) add("未查到匹配文献")
        }.joinToString(" · ").ifEmpty { null }
    }

    private suspend fun configuredClient(): ConfiguredClient {
        val endpoint = preferences.syncSettings()
        require(endpoint.apiBase.startsWith("https://")) { "cloud_not_configured" }
        val token = secrets.get(SecretName.SHENK_TOKEN) ?: error("cloud_not_configured")
        val (settings, key) = providerProfile()
        require(!key.isNullOrBlank()) { "ai_key_missing" }
        require(settings.configured) { "ai_provider_missing" }
        return ConfiguredClient(apiFor(endpoint.apiBase, token), settings, key)
    }

    private suspend fun updateJob(job: AiReviewJobEntity, state: String, attempts: Int, next: Long, error: String?) {
        database.aiReviewJobs().updateState(job.jobId, state, attempts, next, error, nowMillis())
    }

    private fun workerErrorCode(error: HttpException): String {
        val raw = runCatching { error.response()?.errorBody()?.string().orEmpty() }.getOrDefault("")
        return parseWorkerErrorCode(raw) ?: "http_${error.code()}"
    }

    private data class ConfiguredClient(val api: WorkerAiApi, val settings: AiProviderSettings, val key: String)

    private fun mapConnectionFailure(error: HttpException): AiProviderConnectionException {
        val workerCode = runCatching {
            val raw = error.response()?.errorBody()?.string().orEmpty()
            json.parseToJsonElement(raw).jsonObject["error"]?.jsonPrimitive?.contentOrNull
        }.getOrNull()
        val failure = when {
            workerCode == "ai_provider_http_401" || workerCode == "ai_provider_http_403" ->
                AiProviderConnectionFailure.KEY_REJECTED
            workerCode == "ai_provider_http_402" -> AiProviderConnectionFailure.BALANCE_OR_QUOTA
            workerCode == "ai_provider_http_429" -> AiProviderConnectionFailure.RATE_LIMITED
            workerCode == "ai_provider_http_400" || workerCode == "ai_provider_http_404" ->
                AiProviderConnectionFailure.MODEL_UNAVAILABLE
            workerCode == "ai_provider_response_invalid" -> AiProviderConnectionFailure.INVALID_RESPONSE
            workerCode == "ai_provider_unreachable" || workerCode?.matches(Regex("ai_provider_http_5\\d\\d")) == true ->
                AiProviderConnectionFailure.PROVIDER_UNAVAILABLE
            error.code() == 401 || error.code() == 403 -> AiProviderConnectionFailure.CLOUD_AUTH
            error.code() >= 500 -> AiProviderConnectionFailure.PROVIDER_UNAVAILABLE
            else -> AiProviderConnectionFailure.UNKNOWN
        }
        return AiProviderConnectionException(failure, error)
    }
}

class CoachGenerationFailed(val code: String?) : Exception("coach_generation_failed")

private const val MAX_REVIEW_ATTEMPTS = 6
private const val STATUS_WAIT_MILLIS = 5 * 60 * 1000L
private fun deadlineKey(jobId: String): String = "ai-status-deadline:$jobId"
private const val STALE_RUNNING_MILLIS = 2 * 60 * 1000L
private val PERMANENT_REVIEW_ERRORS = setOf(
    "cloud_not_configured",
    "ai_key_missing",
    "ai_provider_missing",
    "provider_response_invalid",
    "ai_provider_http_400",
    "ai_provider_http_401",
    "ai_provider_http_402",
    "ai_provider_http_403",
    "ai_provider_http_404",
)

private fun providerRequest(settings: AiProviderSettings, key: String): JsonObject = buildJsonObject {
    put("provider", buildJsonObject {
        put("id", JsonPrimitive(settings.provider))
        put("baseUrl", JsonPrimitive(settings.baseUrl))
        put("model", JsonPrimitive(settings.model))
        put("apiKey", JsonPrimitive(key))
    })
}

private fun SharedRecord.withReviewStatus(status: String): SharedRecord = SharedRecord(buildJsonObject {
    envelope.forEach { (key, value) -> put(key, value) }
    put("data", buildJsonObject {
        data.forEach { (key, value) -> put(key, value) }
        put("status", JsonPrimitive(status))
    })
})

private fun decodeReview(record: SharedRecord): DailyReview? = runCatching {
    val data = record.data
    DailyReview(
        id = data.string("id") ?: record.id,
        date = requireNotNull(data.string("date")),
        version = requireNotNull(data.int("version")),
        status = requireNotNull(data.string("status")),
        conclusion = requireNotNull(data.string("conclusion")),
        assessment = data.string("assessment").orEmpty(),
        actions = data.stringList("actions"),
        evidence = data.stringList("evidence"),
        cautions = data.stringList("cautions"),
        localSuggestion = data.objectOrNull("localSuggestion")?.let { suggestion ->
            DailyReviewSuggestion(
                date = requireNotNull(suggestion.string("date")),
                title = requireNotNull(suggestion.string("title")),
                trainingType = requireNotNull(suggestion.string("trainingType")),
                estimatedMinutes = suggestion.int("estimatedMinutes"),
                reason = suggestion.string("reason"),
            )
        },
        inputDigest = requireNotNull(data.string("inputDigest")),
        provider = requireNotNull(data.string("provider")),
        model = requireNotNull(data.string("model")),
        generatedAt = requireNotNull(data.string("generatedAt")),
    )
}.getOrNull()

private fun JsonObject.dateOrNull(): String? = string("date")
private fun JsonObject.string(key: String): String? = this[key]?.takeUnless { it is JsonNull }?.jsonPrimitive?.contentOrNull
private fun JsonObject.int(key: String): Int? = this[key]?.takeUnless { it is JsonNull }?.jsonPrimitive?.intOrNull
private fun JsonObject.objectOrNull(key: String): JsonObject? = this[key]
    ?.takeUnless { it is JsonNull }
    ?.let { runCatching { it.jsonObject }.getOrNull() }
private fun JsonObject.stringList(key: String): List<String> = this[key]?.let { value ->
    runCatching { value.jsonArray.mapNotNull { it.jsonPrimitive.contentOrNull } }.getOrDefault(emptyList())
}.orEmpty()

private fun canonicalize(element: JsonElement): JsonElement = when (element) {
    is JsonObject -> JsonObject(element.entries.sortedBy { it.key }.associate { it.key to canonicalize(it.value) })
    is JsonArray -> JsonArray(element.map(::canonicalize))
    else -> element
}

private fun String.sha256(): String = MessageDigest.getInstance("SHA-256")
    .digest(toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

private fun retryDelay(attempts: Int): Long = (30_000L * (1L shl attempts.coerceIn(0, 8))).coerceAtMost(6 * 60 * 60 * 1000L)
private fun Throwable.safeCode(): String = (message ?: javaClass.simpleName)
    .lowercase().replace(Regex("[^a-z0-9_ -]"), "_").take(80)

internal fun dailyReviewTransportErrorCode(error: Throwable): String = when {
    error is SocketTimeoutException -> "generation_timeout"
    error is InterruptedIOException && error.message?.contains("timeout", ignoreCase = true) == true ->
        "generation_timeout"
    else -> error.safeCode()
}

internal const val DAILY_REVIEW_CONNECT_TIMEOUT_SECONDS = 10L
internal const val AI_CONNECTION_TEST_READ_TIMEOUT_SECONDS = 20L
private const val SERVER_POLL_MILLIS = 15_000L

internal fun parseWorkerErrorCode(raw: String): String? = runCatching {
    Json.parseToJsonElement(raw).jsonObject["error"]?.jsonPrimitive?.contentOrNull
        ?.lowercase()
        ?.takeIf { it.matches(Regex("[a-z0-9_]{1,80}")) }
}.getOrNull()

private val REVIEW_INPUT_ENTITIES = setOf(
    "status_checkins", "body_metrics", "training_logs", "daily_plan_items", "plan_adjustments", "goal_sets", "coach_strategies",
)

private val CONFIRMED_DAY_STATUSES = setOf(
    "completed", "short_version", "stretch_only", "skipped", "rested", "modified_by_user",
)

private fun hasConfirmedDayRecord(date: LocalDate, records: List<SharedRecord>): Boolean = records.any {
    it.entity == "training_logs" && it.data.dateOrNull() == date.toString() &&
        it.data.string("status") in CONFIRMED_DAY_STATUSES
}
