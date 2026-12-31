package io.s2qtech.shenk.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

@Serializable
data class Movement(
    val id: String, val title: String, val kind: String, val equipment: String,
    val family: String, val aliases: String, val animated: Boolean, val cues: List<String>,
    val points: List<String>, val hands: String, val feet: String, val yaw: Double,
    val phase: Double, val fixed: Boolean, val muscle: String, val legacy: List<String> = emptyList(),
)

/** Search keywords are intentionally not used to resolve historical records. */
object MovementLibrary {
    private fun resource(path: String) =
        requireNotNull(javaClass.getResourceAsStream("/motion/$path")).bufferedReader().use { it.readText() }

    val renderer by lazy { resource("renderer.js") + "\n" + resource("ink.js") }
    val all by lazy { Json.decodeFromString<List<Movement>>(resource("catalog.json")) }
    val byId by lazy { all.associateBy { it.id } }

    fun resolve(name: String, id: String? = null): Movement? = if (id != null) byId[id]
        else all.singleOrNull { it.title == name.trim() || name.trim() in it.legacy }

    fun step(data: JsonObject): Movement? = resolve(
        (data["name"] as? JsonPrimitive)?.content.orEmpty(),
        if ("movementId" in data) (data["movementId"] as? JsonPrimitive)?.content.orEmpty() else null
    )

    fun titleId(name: String) = all.single { it.title == name }.id

    fun proposalIds(data: JsonObject): List<String> {
        if ("movements" !in data) return emptyList()
        val names = data.getValue("movements").jsonArray
        require(names.size in 1..6 && names.distinct().size == names.size)
        return names.map { titleId(it.jsonPrimitive.content) }
    }

    fun savedIds(data: JsonObject) = (data["movementIds"] as? JsonArray).orEmpty()
        .mapNotNull { (it as? JsonPrimitive)?.content?.let(byId::get)?.id }.distinct().take(6)
}
