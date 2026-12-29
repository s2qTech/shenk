package io.s2qtech.shenk.timer

enum class GuidanceMode(val label: String) {
    COACH("跟练"), SHORT("精简"), OFF("静音"),
}

data class SpokenCue(val key: String, val fallback: String = "", val then: String? = null)

private fun RuntimeStep.rest() = phase in setOf("休息", "rest") || name in setOf("间歇休息", "休息")
private fun RuntimeStep.title(prefix: String) = movementId?.let { SpokenCue(prefix + it, name) }
    ?: SpokenCue("", name.substringAfter("：").trim().take(24))

/** Derive cues from real transitions, never from a per-second countdown or a second clock. */
fun timerGuidance(before: TimerSnapshot, now: TimerSnapshot, mode: GuidanceMode): SpokenCue? {
    if (mode == GuidanceMode.OFF) return null
    val guide = mode == GuidanceMode.COACH
    if (now.state == TimerEngineState.COMPLETED && before.state in setOf(TimerEngineState.RUNNING, TimerEngineState.PAUSED)) {
        return SpokenCue(if (guide) "finish" else "finished")
    }
    if (now.state != TimerEngineState.RUNNING) return null
    val step = now.currentStep ?: return null
    val left = now.currentStepRemainingMillis
    val previous = now.steps.getOrNull(now.currentStepIndex - 1)
    val next = now.nextStep
    val side = when (step.side) {
        "左", "左侧", "左边" -> "left"
        "右", "右侧", "右边" -> "right"
        else -> null
    }
    if (before.state != TimerEngineState.RUNNING || before.currentStepIndex != now.currentStepIndex ||
        before.request?.sessionId != now.request?.sessionId) {
        if (left < 850) return null
        if (before.state == TimerEngineState.PAUSED && left < step.seconds * 1000L) {
            return if (left >= 2500) SpokenCue("resume") else null
        }
        return when {
            step.part == RuntimePart.SWITCH -> SpokenCue(if (side != null && left >= 2300) "change_" + side else "change")
            step.part == RuntimePart.PREPARE -> if (left >= 3500) step.title("next_") else SpokenCue("prepare")
            step.part == RuntimePart.SIDE -> {
                val sideCue = side?.let { if (left < 2100) it + "_short" else it }
                when {
                    sideCue == null -> SpokenCue("", step.speechText.take(24))
                    previous?.logicalIndex != step.logicalIndex && left >= 5000 && step.movementId != null ->
                        step.title("name_").copy(then = sideCue)
                    previous?.logicalIndex != step.logicalIndex && left >= 5000 ->
                        SpokenCue("", step.speechText.take(24))
                    else -> SpokenCue(sideCue)
                }
            }
            step.rest() -> SpokenCue(when {
                !guide || left < 3800 -> "rest_short"
                step.logicalIndex % 3 == 0 -> "rest2"
                else -> "rest"
            })
            left < 2200 -> SpokenCue("go")
            previous?.part == RuntimePart.PREPARE && previous.seconds >= 4 && previous.logicalIndex == step.logicalIndex ->
                SpokenCue(if (guide && left >= 3000) "continue" else "go")
            else -> step.title(if (guide && left >= 7000) "guide_" else "name_")
        }
    }
    if (!guide || step.part !in setOf(RuntimePart.ACTION, RuntimePart.SIDE)) return null
    fun crossed(mark: Long) = before.currentStepRemainingMillis > mark && left in (mark - 900)..mark
    if (step.seconds >= 45 && !step.rest() && crossed(step.seconds * 500L)) {
        return SpokenCue(if (step.logicalIndex % 2 == 0) "half" else "half2")
    }
    if (step.seconds < 15 || !crossed(6000L)) return null
    return when {
        next == null -> SpokenCue("last")
        next.part == RuntimePart.SWITCH || next.part == RuntimePart.SIDE && next.logicalIndex == step.logicalIndex ->
            SpokenCue("approach")
        next.part == RuntimePart.PREPARE || next.rest() -> null
        step.rest() || step.seconds >= 30 -> next.title("next_")
        else -> null
    }
}
