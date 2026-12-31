(() => {
  "use strict";

  const DB_NAME = "training-assistant-v2";
  const DB_VERSION = 2;
  const SNAPSHOT_KEY = "snapshot";
  const FALLBACK_KEY = "training-assistant-v2:snapshot";
  const DEVICE_KEY = "training-assistant-v2:device-id";
  const SYNC_CONFIG_KEY = "training-assistant-v2:sync-config";
  const SYNC_PROFILE_KDF_ITERATIONS = 210000;
  const DEFAULT_CLOUD_API_BASE = "https://api.shenk.top/api";
  const SHARED_SCHEMA_VERSION = "2026-06-19-001";
  const SHARED_CONTRACT_VERSION = "1.0";
  const PLAN_PATCH_CONTRACT_VERSION = "2.0";
  const AUTO_PUSH_RETRY_DELAYS = [5000, 15000, 60000];
  const LEGACY_CHECKPOINT_INTERVAL_MS = 15 * 60 * 1000;
  const LEGACY_CHECKPOINT_META_KEY = "legacy-snapshot-checkpoint-v2";
  const SYNC_BATCH_SIZE = 100;
  const SYNC_REQUEST_TIMEOUT_MS = 30000;
  const SyncProfile = window.ShenkeSyncProfileCore?.create({
    defaultApiBase: DEFAULT_CLOUD_API_BASE,
    iterations: SYNC_PROFILE_KDF_ITERATIONS,
    crypto: window.crypto
  });

  if (!SyncProfile) {
    throw new Error("ShenkeSyncProfileCore is required before app.js");
  }
  const DEFAULT_TIMER_URL = SyncProfile.normalizeTimerUrl("");
  const SnapshotStorage = window.ShenkeSnapshotStorage?.create({
    window,
    dbName: DB_NAME,
    dbVersion: DB_VERSION,
    storeName: "kv",
    snapshotKey: SNAPSHOT_KEY,
    fallbackKey: FALLBACK_KEY,
    extraStores: ["records", "outbox", "meta"]
  });

  if (!SnapshotStorage) {
    throw new Error("ShenkeSnapshotStorage is required before app.js");
  }
  const EntityStore = window.ShenkeEntityStore?.create({
    window,
    dbName: DB_NAME,
    dbVersion: DB_VERSION,
    recordStoreName: "records",
    outboxStoreName: "outbox",
    metaStoreName: "meta",
    backupKeyPrefix: "training-assistant-v2:migration-backup:v2:",
    migrationKey: "entity-store-v2",
    legacyCheckpointKey: LEGACY_CHECKPOINT_META_KEY
  });

  if (!EntityStore) {
    throw new Error("ShenkeEntityStore is required before app.js");
  }
  const COACH_ENTITIES = ["daily_reviews", "goal_sets", "coach_strategies", "coach_memories", "goal_milestones", "plan_import_batches"];
  const SHARED_ENTITIES = [
    ...COACH_ENTITIES,
    "plan_templates",
    "routine_templates",
    "daily_plan_items",
    "plan_adjustments",
    "timer_sessions",
    "timer_session_links",
    "training_logs",
    "body_metrics",
    "weather_logs",
    "media_assets",
    "feedback_summaries",
    "status_checkins"
  ];
  const SHENK_WRITE_ENTITIES = [
    "daily_reviews", "goal_sets", "coach_memories", "goal_milestones", "plan_import_batches",
    "plan_templates",
    "routine_templates",
    "daily_plan_items",
    "plan_adjustments",
    "training_logs",
    "body_metrics",
    "weather_logs",
    "media_assets",
    "feedback_summaries"
  ];
  const LEGACY_TO_SHARED_TYPE = {
    strength: "strength",
    easyWalk: "easy_walk",
    qualityWalk: "quality_walk",
    indoorCardio: "indoor_cardio",
    recovery: "recovery",
    rest: "rest"
  };
  const SHARED_TO_LEGACY_TYPE = {
    strength: "strength",
    easy_walk: "easyWalk",
    quality_walk: "qualityWalk",
    indoor_cardio: "indoorCardio",
    warmup: "recovery",
    cooldown: "recovery",
    travel_strength: "strength",
    seat_recovery: "recovery",
    recovery: "recovery",
    stretch: "recovery",
    rest: "rest"
  };
  const TRAINING_TYPE_ALIASES = {
    easy: "easy_walk",
    walk: "easy_walk",
    walking: "easy_walk",
    easyWalk: "easy_walk",
    easy_walking: "easy_walk",
    normal_walk: "easy_walk",
    brisk_walk: "quality_walk",
    qualityWalk: "quality_walk",
    quality: "quality_walk",
    cardio: "indoor_cardio",
    indoorCardio: "indoor_cardio",
    indoor: "indoor_cardio",
    travel: "travel_strength",
    travelStrength: "travel_strength",
    seatRecovery: "seat_recovery",
    warm_up: "warmup",
    walk_warmup: "warmup",
    cool_down: "cooldown",
    cooldown_stretch: "cooldown"
  };
  const LEGACY_TO_SHARED_STATUS = {
    completed: "completed",
    short: "short_version",
    stretchOnly: "stretch_only",
    skipped: "skipped"
  };
  const SHARED_TO_LEGACY_STATUS = {
    planned: "completed",
    completed: "completed",
    short_version: "short",
    stretch_only: "stretchOnly",
    skipped: "skipped",
    rested: "skipped",
    modified_by_user: "short"
  };
  const LEGACY_FATIGUE_TO_SHARED = {
    low: 1,
    normal: 2,
    high: 3,
    severe: 4
  };
  const SHARED_FATIGUE_TO_LEGACY = {
    1: "low",
    2: "normal",
    3: "high",
    4: "severe"
  };

  const TYPE_META = {
    strength: { label: "力量", short: "力", icon: "◆", asset: "assets/sports/strength.png", className: "type-strength" },
    easyWalk: { label: "普通走", short: "走", icon: "→", asset: "assets/sports/walk.png", className: "type-easyWalk" },
    qualityWalk: { label: "提高走", short: "提", icon: "↗", asset: "assets/sports/run.png", className: "type-qualityWalk" },
    indoorCardio: { label: "室内有氧", short: "室", icon: "⌂", asset: "assets/sports/treadmill.png", className: "type-indoorCardio" },
    recovery: { label: "恢复", short: "恢", icon: "↺", asset: "assets/sports/stretch.png", className: "type-recovery" },
    rest: { label: "休息", short: "休", icon: "○", asset: "assets/sports/rest.png", className: "type-rest" }
  };

  const APP_ICON_META = {
    today: { label: "今日", icon: "home" },
    calendar: { label: "日历", icon: "calendar" },
    timer: { label: "训练", icon: "activity" },
    plan: { label: "教练", icon: "conversation" },
    records: { label: "记录", icon: "list" },
    data: { label: "进展", icon: "bar-chart-2" },
    settings: { label: "设置", icon: "settings" }
  };

  const SETTINGS_SECTION_META = {
    cloud: { label: "同步", hint: "连接与设备", title: "云端同步", subtitle: "手机与网页使用同一份身刻记录" },
    coach: { label: "教练", hint: "性格与模型", title: "身刻教练", subtitle: "在这个浏览器里选择你喜欢的沟通方式" },
    local: { label: "备份", hint: "本机数据", title: "本机备份", subtitle: "换设备或手动恢复数据时使用" }
  };

  const TIMER_TYPE_META = {
    warmup: { label: "热身", legacyType: "recovery", defaultRole: "warmup", canConvert: false },
    stretch: { label: "拉伸", legacyType: "recovery", defaultRole: "stretch", canConvert: false },
    cooldown: { label: "冷身", legacyType: "recovery", defaultRole: "cooldown", canConvert: false },
    recovery: { label: "恢复", legacyType: "recovery", defaultRole: "recovery", canConvert: true },
    seat_recovery: { label: "坐姿恢复", legacyType: "recovery", defaultRole: "recovery", canConvert: false },
    strength: { label: "力量", legacyType: "strength", defaultRole: "main", canConvert: true },
    travel_strength: { label: "出差力量", legacyType: "strength", defaultRole: "main", canConvert: true },
    indoor_cardio: { label: "室内有氧", legacyType: "indoorCardio", defaultRole: "main", canConvert: true },
    easy_walk: { label: "普通走", legacyType: "easyWalk", defaultRole: "main", canConvert: true },
    quality_walk: { label: "提高走", legacyType: "qualityWalk", defaultRole: "main", canConvert: true },
    rest: { label: "休息", legacyType: "rest", defaultRole: "note", canConvert: false }
  };

  const ROUTINE_DISPLAY_META = {
    routine_home_strength_standard_v3_1: { label: "力量训练" },
    routine_home_strength_short_v3_1: { label: "力量短版" },
    routine_indoor_cardio_v2_9: { label: "室内有氧" },
    routine_walk_warmup_v1: { label: "走前热身" },
    routine_walk_stretch_quick_v1: { label: "走后拉伸", variant: "简版" },
    routine_walk_stretch_full_v1: { label: "走后拉伸", variant: "完整版" },
    routine_recovery_stretch_v1: { label: "恢复拉伸" },
    routine_travel_hotel_v2_7: { label: "外出训练" },
    routine_seat_recovery_v1: { label: "座位活动" }
  };

  const TIMER_TYPE_DISPLAY_LABELS = {
    strength: "力量",
    indoor_cardio: "有氧",
    warmup: "热身",
    stretch: "拉伸",
    recovery: "恢复",
    travel_strength: "力量",
    seat_recovery: "活动"
  };

  const TIMER_LINK_ACTION_META = {
    draftable: "可补训练",
    support: "辅助事实",
    short: "过短",
    fact: "计时事实",
    logged: "已成记录"
  };

  const TIMER_LINK_ROLE_META = {
    warmup: "热身",
    stretch: "拉伸",
    cooldown: "冷身",
    main: "主训练",
    recovery: "恢复",
    note: "备注"
  };

  const BRAND_META = {
    name: "身刻",
    slogan: "记录身体变化，掌控生活节奏",
    symbolDark: "brand-assets/shinke-symbol-dark.png",
    symbolLight: "brand-assets/shinke-symbol-light.png",
    logoDark: "brand-assets/shinke-logo-horizontal-dark.png"
  };

  const STATUS_META = {
    completed: "完成",
    short: "短版",
    stretchOnly: "只拉伸",
    skipped: "未做"
  };

  const STATUS_OPTIONS_BY_TYPE = {
    strength: {
      completed: "完成",
      short: "短版",
      skipped: "未做"
    },
    easyWalk: {
      completed: "完成",
      short: "缩短",
      skipped: "未做"
    },
    qualityWalk: {
      completed: "完成",
      short: "缩短",
      skipped: "未做"
    },
    indoorCardio: {
      completed: "完成",
      short: "缩短",
      skipped: "未做"
    },
    recovery: {
      completed: "完成",
      stretchOnly: "只拉伸",
      skipped: "未做"
    },
    rest: {
      skipped: "已休息"
    }
  };

  const FATIGUE_META = {
    low: "轻松",
    normal: "正常",
    high: "累",
    severe: "很累"
  };

  const FATIGUE_ORDER = ["low", "normal", "high", "severe"];
  const FATIGUE_SLIDER_ORDER = ["severe", "high", "normal", "low"];

  const SLEEP_META = {
    poor: "差",
    normal: "一般",
    good: "好"
  };

  const SLEEP_ORDER = ["poor", "normal", "good"];

  const PAIN_LEVELS = [
    { value: 0, label: "无" },
    { value: 1, label: "轻微" },
    { value: 2, label: "明显" },
    { value: 3, label: "严重" }
  ];

  const SEED_WORKOUTS = [];

  const app = document.getElementById("app");
  let messageTimer = null;
  let autoPushRetryTimer = null;
  let passiveCloudRefreshTimer = null;
  let legacyCheckpointTimer = null;
  let legacyCheckpointPending = null;
  let detailReturnDate = "";
  let detailReturnAction = "";
  let pendingDetailFocus = false;
  let autoPushRetryCount = 0;
  let lastPassiveCloudRefreshAt = 0;
  let recordMutationTail = Promise.resolve();

  const desktop = window.matchMedia?.("(min-width: 901px)");
  const state = {
    ready: false,
    storageMode: "载入中",
    selectedDate: todayISO(),
    visibleMonth: todayISO().slice(0, 7),
    activeTab: window.location?.hash === "#sync" ? "settings" : "today",
    todayMetric: "weightKg",
    coachFocus: false,
    coachDetails: false,
    coachOpen: !!desktop?.matches,
    scene: "all",
    detailOpen: false,
    editMode: false,
    message: "",
    timerFilters: {
      date: "",
      type: "all",
      status: "all",
      selectedSessionId: ""
    },
    timerFrameUrl: "",
    dataView: "summary",
    previousWeek: false,
    weekRecords: false,
    settingsSection: "cloud",
    feedbackDays: 14,
    feedbackExport: null,
    planPatchText: "",
    planPatchPreview: null,
    mcpPairing: null,
    editorDrafts: null,
    editorSections: null,
    workouts: [],
    bodyMetrics: [],
    records: createEmptySharedRecords(),
    syncConfig: loadSyncConfig(),
    syncStatus: {
      busy: false,
      lastResult: "",
      lastError: "",
      retryAt: ""
    },
    outbox: [],
    entityStoreAvailable: false,
    legacyCheckpointAt: ""
  };

  const moves = window.ShenkMoves;
  const coach = window.ShenkCoach?.({
    app, state, today: todayISO, escape: escapeHtml, icon: uiIcon, render, request: syncRequest,
    focusDay(date, showPlan = false) {
      state.activeTab = "calendar";
      state.coachOpen = !!desktop?.matches;
      state.coachFocus = state.coachDetails = false;
      if (showPlan) openDateDrawer(date);
      else focusCalendarDate(date);
    },
    configured: () => hasShenkSyncConfig() && normalizeSyncApiBase(state.syncConfig.apiBase) === DEFAULT_CLOUD_API_BASE,
    commit: commitRecordMutation, after: syncAfterLocalSave, effectivePlan: getEffectivePlanForDate, device: getDeviceId,
    library: renderRoutineLibrary, symbol: BRAND_META.symbolDark, normalize: normalizeSharedEnvelope,
    upsert(entity, data) {
      upsertSharedEnvelope(state.records, entity, data, null, { contractVersion: "2.0" });
      return state.records[entity].find(record => record.id === data.id);
    },
    remove: (entity, id, now) => markSharedRecordDeleted(entity, { id }, now, "2.0"),
    validateRoutine(routine) {
      const errors = [];
      validateRoutineTemplateAuthority(routine, 0, errors);
      validateRoutineTemplateSteps(routine, 0, errors);
      return !errors.length;
    }
  });

  desktop?.addEventListener("change", ({matches}) => {
    // A docked panel must not cover the task when the window gets narrow.
    if (!state.coachFocus && !state.coachDetails) state.coachOpen = matches;
    if (state.ready) render();
  });

  document.addEventListener("DOMContentLoaded", init);

  async function init() {
    registerTimerSessionReceiver();
    registerPassiveCloudRefresh();
    render();
    registerOfflineSupport();
    const [loaded] = await Promise.all([loadSnapshot(), moves?.load()]);
    const snapshot = normalizeSnapshot(loaded);
    const migrated = await initializeEntityStore(snapshot);
    state.entityStoreAvailable = Boolean(migrated.available);
    state.legacyCheckpointAt = migrated.legacyCheckpoint?.createdAt || "";
    if (migrated.records) snapshot.records = bucketSharedRecords(migrated.records);
    state.outbox = Array.isArray(migrated.outbox) ? migrated.outbox : [];
    state.records = normalizeSharedRecords(snapshot.records);
    refreshLegacyCachesFromSharedRecords();
    state.ready = true;
    registerLegacySnapshotCheckpoint();
    if (state.entityStoreAvailable && (migrated.migrated || !state.legacyCheckpointAt)) {
      await checkpointLegacySnapshot("migration", true);
    }
    render();
    scheduleInitialCloudSync();
  }

  function scheduleInitialCloudSync() {
    if (!hasShenkSyncConfig()) return;
    window.setTimeout(async () => {
      await runSyncTask(async () => {
        await doPullCloudRecords();
        await doPushDirtyRecords();
        await doPullCloudRecords();
      }, false);
      render();
    }, 300);
  }

  function registerTimerSessionReceiver() {
    window.addEventListener("message", (event) => {
      handleTimerSessionMessage(event).catch((error) => {
        state.message = error.message || "计时器记录接收失败";
        if (state.activeTab !== "timer") render();
      });
    });
  }

  function registerPassiveCloudRefresh() {
    window.addEventListener("focus", () => schedulePassiveCloudRefresh(500));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") schedulePassiveCloudRefresh(500);
    });
  }

  function registerLegacySnapshotCheckpoint() {
    if (legacyCheckpointTimer) return;
    legacyCheckpointTimer = window.setInterval(() => {
      checkpointLegacySnapshot("interval");
    }, LEGACY_CHECKPOINT_INTERVAL_MS);
    window.addEventListener("pagehide", () => {
      checkpointLegacySnapshot("pagehide");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") checkpointLegacySnapshot("background");
    });
  }

  async function handleTimerSessionMessage(event) {
    const data = event?.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "shenke.timer.ready") {
      if (data.source && data.source !== "home-training-timer") return;
      respondToTimerReady(event);
      return;
    }
    const frame = app.querySelector("[data-timer-frame]");
    const activeFrame = frame && event.source === frame.contentWindow &&
      isTrustedTimerMessageOrigin(event.origin) && event.origin === getFrameTargetOrigin(frame);
    if (data.type?.startsWith?.("shenke.timer.")) {
      if (!activeFrame || data.source !== "home-training-timer") return;
      const id = data.payload?.id;
      if (data.type === "shenke.timer.state") {
        frame.dataset.phase = ["preview", "running", "paused", "finished"].includes(data.payload?.phase) ? data.payload.phase : "";
        if (frame.dataset.phase !== "finished") delete frame.dataset.received;
      } else if (data.type === "shenke.timer.syncSettings" && event.origin === window.location.origin && frame.dataset.phase === "preview") {
        state.settingsSection = "cloud";
        app.querySelector(".side-tab[data-tab=settings]")?.click();
      } else if (data.type === "shenke.timer.demonstrate" && typeof id === "string" && moves?.names([id]).length) {
        moves.show(id, frame);
      } else if (data.type === "shenke.timer.record" && id && frame.dataset.received === id &&
        frame.dataset.phase === "finished" && findTimerSessionById(id)) {
        openTimerSessionTrainingDraft({dataset: {sessionId:id}});
      }
      return;
    }
    if (![
      "shenke.timerSession.completed",
      "shenke.timerSession.finished"
    ].includes(data.type)) return;
    if (data.source && data.source !== "home-training-timer") return;
    if (!isTrustedTimerMessageOrigin(event.origin)) return;
    const session = data.payload || data.timerSession || data.session;
    if (frame && !activeFrame) return;
    if (session?.completion === "in_progress") return;
    const accepted = await acceptTimerSessionFromTimer(session);
    if (!accepted) return;
    if (activeFrame && frame.isConnected && session?.id) {
      const received = findTimerSessionById(session.id);
      frame.dataset.received = session.id;
      frame.contentWindow.postMessage({
        type: "shenke.timer.received",
        payload: {id:session.id, draftable: Boolean(received && getTimerSessionHandling(received).action === "draftable")}
      }, event.origin);
    }
    scheduleTimerSessionCloudRefresh();
  }

  function respondToTimerReady(event) {
    if (!isTrustedTimerMessageOrigin(event.origin)) return;
    const timerFrame = app.querySelector("[data-timer-frame]");
    if (!timerFrame || event.source !== timerFrame.contentWindow) return;
    sendTimerConfigToFrame(timerFrame);
  }

  function isTrustedTimerMessageOrigin(origin) {
    if (!origin || origin === "null") return window.location.protocol === "file:";
    const trusted = new Set();
    [DEFAULT_TIMER_URL, state.syncConfig.timerUrl, window.location.href].filter(Boolean).forEach((url) => {
      try {
        const parsed = new URL(url, window.location.href);
        if (parsed.origin && parsed.origin !== "null") trusted.add(parsed.origin);
      } catch (error) {
        // Invalid custom timer URLs are ignored here; settings validation handles them separately.
      }
    });
    return trusted.has(origin);
  }

  async function acceptTimerSessionFromTimer(rawSession) {
    const session = normalizeTimerSessionData(rawSession);
    if (!session) return false;
    const existing = findTimerSessionById(session.id);
    if (existing) return true;
    const envelope = makeSharedEnvelope("timer_sessions", session, existing);
    if (!envelope) return false;
    envelope.syncState = "clean";
    envelope.lastSyncedAt = existing?.lastSyncedAt || envelope.updatedAt;
    envelope.conflict = null;
    const handling = getTimerSessionHandling(envelope);
    const suffix = handling.action === "draftable" ? "，可在记录中补训练" : "";
    const message = `已接收计时器记录 ${session.date}${suffix}`;
    await commitRecordMutation(() => {
      state.records.timer_sessions = (state.records.timer_sessions || [])
        .filter((item) => item.id !== envelope.id).concat(envelope).sort(compareSharedEnvelopes);
    }, message);
    if (state.activeTab !== "timer") render();
    return true;
  }

  function scheduleTimerSessionCloudRefresh() {
    if (!hasShenkSyncConfig()) return;
    window.setTimeout(async () => {
      await pullCloudRecords({ silent: true });
      if (state.activeTab !== "timer") render();
    }, 2200);
  }

  function schedulePassiveCloudRefresh(delay = 300) {
    if (!hasShenkSyncConfig() || passiveCloudRefreshTimer || state.syncStatus.busy) return;
    if (Date.now() - lastPassiveCloudRefreshAt < 15000) return;
    passiveCloudRefreshTimer = window.setTimeout(async () => {
      passiveCloudRefreshTimer = null;
      lastPassiveCloudRefreshAt = Date.now();
      await pullCloudRecords({ silent: true });
      if (state.activeTab !== "timer") render();
    }, delay);
  }

  function registerOfflineSupport() {
    if (!("serviceWorker" in navigator) || !/^https?:$/.test(window.location.protocol)) return;
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Local records and recommendations remain available even if registration fails.
    });
  }

  async function loadSnapshot() {
    const result = await SnapshotStorage.load();
    state.storageMode = result.mode;
    if (result.fallbackReadError) {
      state.message = "\u672c\u5730\u7f13\u5b58\u8bfb\u53d6\u5931\u8d25\uff0c\u5df2\u4f7f\u7528\u79cd\u5b50\u6570\u636e";
    }
    if (result.snapshot) return result.snapshot;

    return {
      schemaVersion: SHARED_SCHEMA_VERSION,
      contractVersion: SHARED_CONTRACT_VERSION,
      workouts: [],
      bodyMetrics: [],
      records: createEmptySharedRecords()
    };
  }

  async function saveSnapshot(message, metadata = {}) {
    const entityResult = await persistEntityStore(state.records, metadata);
    if (entityResult.available) {
      state.storageMode = "IndexedDB v2";
    } else {
      const result = await SnapshotStorage.save(buildSnapshot());
      state.storageMode = result.mode;
    }
    if (message) state.message = message;
    else if (!entityResult.available) state.message = "\u5df2\u4fdd\u5b58\u5230 localStorage";
    return entityResult.available;
  }

  function commitRecordMutation(mutate, message = null, metadata = {}) {
    const task = recordMutationTail.then(async () => {
      const previous = state.records;
      let candidate, value;
      state.records = cloneJson(previous);
      try {
        value = mutate();
        if (value?.then) throw new Error("Local mutation must be synchronous");
        candidate = state.records;
        const before = new Map(getAllSharedRecordEnvelopes(previous).map(item => [`${item.entity}:${item.id}`, item]));
        getAllSharedRecordEnvelopes(candidate).forEach(item => {
          const old = before.get(`${item.entity}:${item.id}`);
          if (item.syncState === "dirty" && (!old || !hasSameSharedPayload(old, item))) item.localChangeId = makeId();
        });
      } finally {
        state.records = previous;
        refreshLegacyCachesFromSharedRecords();
      }
      // Publish only committed records. Network requests never hold this queue.
      const stored = await persistEntityStore(candidate, metadata);
      if (!stored.available) {
        const result = await SnapshotStorage.save(buildSnapshotFromRecords(candidate));
        state.storageMode = result.mode;
      } else {
        state.storageMode = "IndexedDB v2";
      }
      state.records = candidate;
      refreshLegacyCachesFromSharedRecords();
      if (message) state.message = message;
      return value;
    });
    recordMutationTail = task.catch(() => {});
    return task;
  }

  function runUiAction(action) {
    return Promise.resolve().then(action).catch(error => {
      state.message = error.message === "entity_store_changed_in_another_tab"
        ? "另一窗口已更新记录，请刷新后再保存。"
        : `操作未完成，输入已保留：${error.message || "本地保存失败"}`;
      render();
    });
  }

  function syncAfterLocalSave(message) {
    state.message = `${message}（已保存本机）`;
    render();
    // A pending/offline upload cannot delay the local command or close its editor late.
    autoPushDirtyRecords(message).then(() => render()).catch(() => {});
  }

  async function initializeEntityStore(snapshot) {
    const records = snapshot?.records || createEmptySharedRecords();
    try {
      return await EntityStore.initializeFromSnapshot(
        getAllSharedRecordEnvelopes(records),
        buildOutboxEntries(records),
        snapshot
      );
    } catch (error) {
      return { available: false, migrated: false, records: null, outbox: null };
    }
  }

  async function persistEntityStore(records, metadata = {}) {
    try {
      const result = await EntityStore.persist(
        getAllSharedRecordEnvelopes(records),
        buildOutboxEntries(records),
        metadata
      );
      if (Array.isArray(result.outbox)) state.outbox = result.outbox;
      state.entityStoreAvailable = Boolean(result.available);
      return result;
    } catch (error) {
      // A failed transaction must not masquerade as a successful legacy save:
      // the next launch still reads the authoritative entity store.
      if (error.message === "entity_store_changed_in_another_tab") {
        throw new Error("另一窗口已更新记录，请刷新后再保存。");
      }
      throw error;
    }
  }

  async function checkpointLegacySnapshot(reason, force = false) {
    if (!state.ready) return false;
    if (legacyCheckpointPending) return legacyCheckpointPending;

    const task = (async () => {
      const previous = Date.parse(state.legacyCheckpointAt || "");
      if (!force && Number.isFinite(previous) && Date.now() - previous < LEGACY_CHECKPOINT_INTERVAL_MS) return false;

      let records = state.records;
      if (state.entityStoreAvailable) {
        try {
          const stored = await EntityStore.loadRecords();
          if (Array.isArray(stored)) records = bucketSharedRecords(stored);
        } catch (error) {
          // A compatibility checkpoint can still be rebuilt from current memory.
        }
      }
      const snapshot = buildSnapshotFromRecords(records);
      try {
        const result = await SnapshotStorage.save(snapshot);
        state.storageMode = state.entityStoreAvailable ? "IndexedDB v2" : result.mode;
        const createdAt = new Date().toISOString();
        state.legacyCheckpointAt = createdAt;
        if (state.entityStoreAvailable) {
          try {
            await EntityStore.setMetaValue(LEGACY_CHECKPOINT_META_KEY, { createdAt, reason });
          } catch (error) {
            // The snapshot is valid even if its optional checkpoint marker cannot be updated.
          }
        }
        return true;
      } catch (error) {
        return false;
      }
    })();

    legacyCheckpointPending = task;
    try {
      return await task;
    } finally {
      if (legacyCheckpointPending === task) legacyCheckpointPending = null;
    }
  }

  async function recordEntityStoreFailure(message) {
    const entries = buildOutboxEntries();
    if (!entries.length) return;
    try {
      await EntityStore.recordFailure(entries, message || "sync_failed", state.syncStatus.retryAt);
      const outbox = await EntityStore.loadOutbox();
      if (Array.isArray(outbox)) state.outbox = outbox;
    } catch (error) {
      // A failed retry marker must not block local persistence or UI recovery.
    }
  }

  function buildSnapshot(options = {}) {
    return buildSnapshotFromRecords(state.records, options);
  }

  function buildSnapshotFromRecords(sourceRecords, options = {}) {
    const records = normalizeSharedRecords(sourceRecords);
    const includeLegacy = options.includeLegacy === true;
    return {
      schemaVersion: SHARED_SCHEMA_VERSION,
      contractVersion: SHARED_CONTRACT_VERSION,
      dataSource: "shared_records",
      legacySchemaVersion: includeLegacy ? 1 : 2,
      updatedAt: new Date().toISOString(),
      workouts: includeLegacy ? deriveLegacyWorkoutsFromSharedRecords(records) : [],
      bodyMetrics: includeLegacy ? deriveLegacyMetricsFromSharedRecords(records) : [],
      records: cloneJson(records)
    };
  }

  function normalizeSnapshot(payload) {
    const source = payload && typeof payload === "object" ? payload : {};
    const records = normalizeSharedRecords(collectSharedRecordSource(source));
    const workouts = normalizeWorkouts(source.workouts);
    const bodyMetrics = normalizeBodyMetrics(source.bodyMetrics);

    if (!records.training_logs.length && workouts.length) {
      records.training_logs = workouts.map((item) => workoutToTrainingLogEnvelope(item, { compatSource: "workouts" })).filter(Boolean);
    }
    if (!records.body_metrics.length && bodyMetrics.length) {
      records.body_metrics = bodyMetrics.map((item) => bodyMetricToSharedEnvelope(item, { compatSource: "bodyMetrics" })).filter(Boolean);
    }

    return {
      workouts: deriveLegacyWorkoutsFromSharedRecords(records),
      bodyMetrics: deriveLegacyMetricsFromSharedRecords(records),
      records
    };
  }

  function createEmptySharedRecords() {
    return SHARED_ENTITIES.reduce((records, entity) => {
      records[entity] = [];
      return records;
    }, {});
  }

  function collectSharedRecordSource(source) {
    const records = createEmptySharedRecords();
    const nested = source.records && typeof source.records === "object" ? source.records : {};
    SHARED_ENTITIES.forEach((entity) => {
      const value = Array.isArray(nested[entity]) ? nested[entity] : source[entity];
      records[entity] = Array.isArray(value) ? value : [];
    });
    return records;
  }

  function normalizeSharedRecords(source) {
    const records = createEmptySharedRecords();
    const input = source && typeof source === "object" ? source : {};
    SHARED_ENTITIES.forEach((entity) => {
      records[entity] = normalizeSharedRecordArray(entity, input[entity]);
    });
    return records;
  }

  function normalizeSharedRecordArray(entity, items) {
    if (!Array.isArray(items)) return [];
    return items.map((item) => normalizeSharedEnvelope(entity, item)).filter(Boolean).sort(compareSharedEnvelopes);
  }

  function normalizeSharedEnvelope(entity, item) {
    if (!item || typeof item !== "object") return null;
    const rawData = item.data && typeof item.data === "object" ? item.data : stripEnvelopeFields(item);
    const data = normalizeSharedEntityData(entity, rawData);
    if (!data) return null;
    const now = new Date().toISOString();
    const id = item.id || data.id || makeId();
    data.id = id;
    return {
      ...(item.data ? item : {}),
      id,
      entity: item.entity || entity,
      contractVersion: rawData.contractVersion || item.contractVersion || SHARED_CONTRACT_VERSION,
      data,
      revision: Math.max(1, Math.round(toNullableNumber(item.revision) || toNullableNumber(data.revision) || 1)),
      deviceId: item.deviceId || data.deviceId || getDeviceId(),
      createdAt: item.createdAt || data.createdAt || now,
      updatedAt: item.updatedAt || data.updatedAt || now,
      deletedAt: item.deletedAt || data.deletedAt || null,
      syncState: item.syncState || "dirty",
      lastSyncedAt: item.lastSyncedAt || null,
      conflict: item.conflict || null,
      ...(Number.isInteger(item.baseRevision) ? { baseRevision: item.baseRevision } : {}),
      ...(item.localChangeId ? { localChangeId: item.localChangeId } : {})
    };
  }

  function stripEnvelopeFields(item) {
    const data = { ...item };
    ["entity", "contractVersion", "revision", "baseRevision", "localChangeId", "deviceId", "syncState", "lastSyncedAt", "conflict"].forEach((key) => delete data[key]);
    return data;
  }

  function normalizeSharedEntityData(entity, data) {
    if (entity === "daily_plan_items") return normalizeDailyPlanItemData(data);
    if (entity === "timer_sessions") return normalizeTimerSessionData(data);
    if (entity === "timer_session_links") return normalizeTimerSessionLinkData(data);
    if (entity === "training_logs") return normalizeTrainingLogData(data);
    if (entity === "body_metrics") return normalizeBodyMetricData(data);
    if (entity === "plan_adjustments") return normalizePlanAdjustmentData(data);
    if (entity === "plan_templates") return normalizeLooseSharedData(data, "plan");
    if (entity === "routine_templates") return normalizeRoutineTemplateData(data);
    return normalizeLooseSharedData(data, entity);
  }

  function normalizeLooseSharedData(data, prefix) {
    if (!data || typeof data !== "object") return null;
    return {
      ...data,
      id: data.id || `${prefix}_${makeId()}`
    };
  }

  const ROUTINE_STEP_EXECUTION_MODES = new Set([
    "simple",
    "prepare_only",
    "alternating",
    "bilateral_hold",
    "bilateral_reps"
  ]);

  const ROUTINE_SCENES = new Set(["home", "walk", "recovery", "travel"]);
  const ROUTINE_ROLES = new Set(["main", "warmup", "stretch", "cooldown", "recovery", "auxiliary"]);
  const ROUTINE_LIFECYCLES = new Set(["draft", "published", "archived"]);
  const ROUTINE_TRAINING_TYPES = new Set([
    "strength", "easy_walk", "quality_walk", "indoor_cardio", "warmup",
    "cooldown", "recovery", "travel_strength", "seat_recovery", "stretch", "rest"
  ]);
  const COMPLETION_STATUSES = new Set([
    "planned", "completed", "short_version", "stretch_only", "skipped", "rested", "modified_by_user"
  ]);

  function normalizeRoutineTemplateLifecycle(value) {
    const lifecycle = String(value || "").trim().toLowerCase();
    if (lifecycle === "active") return "published";
    return ["archived", "retired", "inactive", "disabled", "deleted"].includes(lifecycle)
      ? "archived"
      : lifecycle;
  }

  function inferRoutineTrainingType(value, title = "", routineId = "") {
    const explicit = String(value || "").trim();
    return explicit ? normalizeTimerTrainingType(explicit) : "";
  }

  function normalizeRoutineScene(value, trainingType, title = "", routineId = "") {
    const scene = String(value || "").trim().toLowerCase();
    return ROUTINE_SCENES.has(scene) ? scene : "";
  }

  function normalizeRoutineTemplateData(data) {
    if (!data || typeof data !== "object") return null;
    const id = data.id || data.routineId || data.routine_id || `routine_${makeId()}`;
    const sourceTitle = data.title || data.name || data.displayName || data.display_name || "";
    const trainingType = inferRoutineTrainingType(data.trainingType || data.training_type || data.type, sourceTitle, id);
    const steps = Array.isArray(data.steps) ? data.steps : parseJsonArrayValue(data.stepsJson || data.steps_json);
    const normalizedSteps = steps.map(normalizeRoutineStepData).filter(Boolean);
    const explicitVisible = parseOptionalBoolean(
      data.timerVisible
      ?? data.timer_visible
      ?? data.visibleInTimer
      ?? data.visible_in_timer
      ?? data.showInTimer
      ?? data.show_in_timer
      ?? data.isTimerRoutine
      ?? data.is_timer_routine
    );
    const lifecycle = normalizeRoutineTemplateLifecycle(data.lifecycle || data.status);
    const timerVisible = lifecycle === "archived"
      ? false
      : explicitVisible;
    const explicitCalendarVisible = parseOptionalBoolean(
      data.calendarVisible
      ?? data.calendar_visible
      ?? data.includeInCalendar
      ?? data.include_in_calendar
      ?? data.showInCalendar
      ?? data.show_in_calendar
    );
    const explicitCountsTowardTraining = parseOptionalBoolean(
      data.countsTowardTraining
      ?? data.counts_toward_training
      ?? data.trainingLogEligible
      ?? data.training_log_eligible
      ?? data.countsAsTraining
      ?? data.counts_as_training
    );
    const calendarVisible = explicitCalendarVisible;
    const title = data.title || data.name || data.displayName || data.display_name || "";
    const scene = normalizeRoutineScene(data.scene, trainingType, title, id);
    const role = String(data.role || "").trim().toLowerCase();
    const countsTowardTraining = explicitCountsTowardTraining;
    const defaultOptions = data.defaultOptions || data.default_options || data.timerOptions || data.timer_options || {};
    return {
      ...data,
      id,
      routineId: id,
      routineVersion: data.routineVersion || data.routine_version || data.version || null,
      title,
      name: data.name || title,
      variant: data.variant || data.routineVariant || data.routine_variant || "",
      trainingType,
      scene,
      role: ROUTINE_ROLES.has(role) ? role : "",
      estimatedMinutes: toNullableNumber(data.estimatedMinutes ?? data.estimated_minutes),
      steps: normalizedSteps.length ? normalizedSteps : data.steps,
      defaultOptions,
      lifecycle,
      archivedAt: lifecycle === "archived" ? (data.archivedAt || data.archived_at || new Date().toISOString()) : null,
      timerVisible,
      needsTimer: lifecycle !== "archived" && Boolean(data.needsTimer ?? data.needs_timer ?? timerVisible),
      calendarVisible,
      countsTowardTraining,
      source: data.source || "coach",
      createdAt: data.createdAt || data.created_at || new Date().toISOString(),
      updatedAt: data.updatedAt || data.updated_at || new Date().toISOString()
    };
  }

  function normalizeRoutineStepData(step) {
    if (Array.isArray(step)) return step;
    if (!step || typeof step !== "object") return null;
    const next = { ...step };
    if (!next.stepId && step.step_id) next.stepId = step.step_id;
    const durationSeconds = toNullableNumber(step.durationSeconds ?? step.duration_seconds ?? step.seconds ?? step.plannedSeconds ?? step.planned_seconds);
    if (durationSeconds !== null) next.durationSeconds = durationSeconds;
    const execution = normalizeRoutineStepExecution(step.execution);
    if (execution) next.execution = execution;
    return next;
  }

  function normalizeRoutineStepExecution(execution) {
    if (!execution || typeof execution !== "object" || Array.isArray(execution)) return null;
    const mode = String(execution.mode || "simple").trim() || "simple";
    const normalized = { ...execution, mode };
    const prepareSeconds = toNullableNumber(execution.prepareSeconds ?? execution.prepare_seconds);
    const sideSeconds = toNullableNumber(execution.sideSeconds ?? execution.side_seconds);
    const switchSeconds = toNullableNumber(execution.switchSeconds ?? execution.switch_seconds);
    delete normalized.prepare_seconds;
    delete normalized.side_seconds;
    delete normalized.switch_seconds;
    if (prepareSeconds !== null) normalized.prepareSeconds = prepareSeconds;
    if (sideSeconds !== null) normalized.sideSeconds = sideSeconds;
    if (switchSeconds !== null) normalized.switchSeconds = switchSeconds;
    return normalized;
  }

  function parseJsonArrayValue(value) {
    if (Array.isArray(value)) return value;
    if (!value || typeof value !== "string") return [];
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function parseJsonObjectValue(value) {
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
    if (!value || typeof value !== "string") return {};
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function parseOptionalBoolean(value) {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    const text = String(value).trim().toLowerCase();
    if (["1", "true", "yes", "on", "visible"].includes(text)) return true;
    if (["0", "false", "no", "off", "hidden"].includes(text)) return false;
    return null;
  }

  function inferTrainingTypeFromRoutineId(id) {
    const text = String(id || "").toLowerCase();
    if (text.includes("warmup")) return "warmup";
    if (text.includes("stretch")) return "stretch";
    if (text.includes("recovery")) return "recovery";
    if (text.includes("indoor") || text.includes("cardio")) return "indoor_cardio";
    if (text.includes("travel")) return "travel_strength";
    if (text.includes("seat")) return "seat_recovery";
    if (text.includes("strength")) return "strength";
    return "easy_walk";
  }

  function normalizeDailyPlanItemData(data) {
    if (!data || !isIsoDate(data.date)) return null;
    const trainingType = toSharedTrainingType(data.trainingType || data.training_type || data.type);
    return {
      ...data,
      id: data.id || `daily_${data.date}_${trainingType}_001`,
      date: data.date,
      sourcePlanId: data.sourcePlanId || data.source_plan_id || null,
      sourcePlanVersion: data.sourcePlanVersion || data.source_plan_version || null,
      trainingType,
      title: data.title || TYPE_META[toLegacyTrainingType(trainingType)].label,
      goal: data.goal || "",
      estimatedMinutes: toNullableNumber(data.estimatedMinutes ?? data.estimated_minutes),
      intensity: clamp(Math.round(toNullableNumber(data.intensity) || 3), 1, 5),
      needsTimer: Boolean(data.needsTimer ?? data.needs_timer),
      routineId: data.routineId || data.routine_id || null,
      routineVersion: data.routineVersion || data.routine_version || null,
      timerOptions: data.timerOptions || data.timer_options || {},
      notes: normalizeNotesArray(data.notes),
      snapshot: data.snapshot || {},
      status: data.status || "planned",
      sortOrder: Math.round(toNullableNumber(data.sortOrder ?? data.sort_order) || 0),
      createdAt: data.createdAt || data.created_at || new Date().toISOString(),
      updatedAt: data.updatedAt || data.updated_at || new Date().toISOString()
    };
  }

  function normalizePlanAdjustmentData(data) {
    if (!data || !isIsoDate(data.date)) return null;
    const toSnapshotInput = getPlanAdjustmentToSnapshotInput(data);
    return {
      ...data,
      id: data.id || makePlanAdjustmentId(data, toSnapshotInput),
      date: data.date,
      targetDailyPlanItemId: data.targetDailyPlanItemId || data.target_daily_plan_item_id || null,
      adjustedAt: data.adjustedAt || data.adjusted_at || data.updatedAt || data.updated_at || new Date().toISOString(),
      adjustedBy: data.adjustedBy || data.adjusted_by || "coach",
      reason: data.reason || "",
      fromSnapshot: normalizePlanSnapshotData(data.fromSnapshot || data.from_snapshot || {}, data.date),
      toSnapshot: normalizePlanSnapshotData(toSnapshotInput, data.date),
      createdAt: data.createdAt || data.created_at || new Date().toISOString(),
      updatedAt: data.updatedAt || data.updated_at || new Date().toISOString()
    };
  }

  function makePlanAdjustmentId(data, snapshot = {}) {
    const fingerprint = [
      data.date,
      data.adjustedAt || data.adjusted_at || "",
      data.reason || "",
      snapshot.title || data.title || "",
      snapshot.trainingType || snapshot.training_type || data.trainingType || data.training_type || data.type || "",
      snapshot.routineId || snapshot.routine_id || data.routineId || data.routine_id || ""
    ].join("|");
    return `adjust_${data.date}_${stableIdHash(fingerprint)}`;
  }

  function stableIdHash(value) {
    let hash = 2166136261;
    for (const char of String(value || "")) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function getPlanAdjustmentToSnapshotInput(data) {
    const explicit = data.toSnapshot || data.to_snapshot;
    if (explicit && typeof explicit === "object" && !Array.isArray(explicit)) return explicit;
    if (!hasInlinePlanSnapshotFields(data)) return {};
    return {
      date: data.date,
      title: data.title,
      trainingType: data.trainingType || data.training_type || data.type,
      estimatedMinutes: data.estimatedMinutes ?? data.estimated_minutes,
      status: data.status,
      goal: data.goal,
      needsTimer: data.needsTimer ?? data.needs_timer,
      routineId: data.routineId || data.routine_id,
      routineVersion: data.routineVersion || data.routine_version,
      timerOptions: data.timerOptions || data.timer_options,
      notes: data.notes
    };
  }

  function hasInlinePlanSnapshotFields(data) {
    return [
      "title",
      "trainingType",
      "training_type",
      "type",
      "estimatedMinutes",
      "estimated_minutes",
      "status",
      "goal",
      "needsTimer",
      "needs_timer",
      "routineId",
      "routine_id",
      "routineVersion",
      "routine_version",
      "timerOptions",
      "timer_options",
      "notes"
    ].some((key) => data[key] !== undefined);
  }

  function normalizePlanSnapshotData(snapshot, date) {
    if (!snapshot || typeof snapshot !== "object") return {};
    const trainingType = toSharedTrainingType(snapshot.trainingType || snapshot.training_type || snapshot.type);
    return {
      ...snapshot,
      date: snapshot.date || date,
      trainingType,
      title: snapshot.title || TYPE_META[toLegacyTrainingType(trainingType)].label,
      estimatedMinutes: toNullableNumber(snapshot.estimatedMinutes ?? snapshot.estimated_minutes),
      needsTimer: Boolean(snapshot.needsTimer ?? snapshot.needs_timer),
      routineId: snapshot.routineId || snapshot.routine_id || null,
      routineVersion: snapshot.routineVersion || snapshot.routine_version || null,
      timerOptions: snapshot.timerOptions || snapshot.timer_options || {},
      notes: normalizeNotesArray(snapshot.notes),
      status: snapshot.status || "planned"
    };
  }

  function normalizeNotesArray(value) {
    if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean);
    if (typeof value === "string") {
      const text = value.trim();
      return text ? [text] : [];
    }
    return [];
  }

  function normalizeTimerSessionData(data) {
    if (!data || typeof data !== "object") return null;
    const date = data.date || String(data.startedAt || data.started_at || "").slice(0, 10);
    if (!isIsoDate(date)) return null;
    return {
      ...data,
      id: data.id || `session_${date}_${makeId()}`,
      date,
      dailyPlanItemId: data.dailyPlanItemId || data.daily_plan_item_id || null,
      planTemplateId: data.planTemplateId || data.plan_template_id || null,
      routineId: data.routineId || data.routine_id || "",
      routineVersion: data.routineVersion || data.routine_version || null,
      routineTitle: data.routineTitle || data.routine_title || data.title || "",
      trainingType: normalizeTimerTrainingType(data.trainingType || data.training_type || data.type),
      startedAt: data.startedAt || data.started_at || new Date().toISOString(),
      endedAt: data.endedAt || data.ended_at || null,
      actualSeconds: toNullableNumber(data.actualSeconds ?? data.actual_seconds ?? data.activeSeconds),
      completion: data.completion || "completed",
      stepResults: Array.isArray(data.stepResults) ? data.stepResults : Array.isArray(data.step_results) ? data.step_results : [],
      notes: data.notes || "",
      source: data.source || "home_training_timer",
      createdAt: data.createdAt || data.created_at || new Date().toISOString(),
      updatedAt: data.updatedAt || data.updated_at || new Date().toISOString()
    };
  }

  function normalizeTimerSessionLinkData(data) {
    if (!data || typeof data !== "object") return null;
    const timerSessionId = data.timerSessionId || data.timer_session_id || null;
    const date = data.date || "";
    if (!timerSessionId || !isIsoDate(date)) return null;
    const action = ["linked", "converted", "ignored"].includes(data.action) ? data.action : "linked";
    const role = data.role ? defaultTimerLinkRole(data.role) : "note";
    const now = new Date().toISOString();
    return {
      ...data,
      id: data.id || `timer_link_${safeIdPart(timerSessionId)}`,
      timerSessionId,
      date,
      action,
      targetTrainingLogId: data.targetTrainingLogId || data.target_training_log_id || null,
      role,
      note: data.note || data.notes || "",
      createdAt: data.createdAt || data.created_at || now,
      updatedAt: data.updatedAt || data.updated_at || now
    };
  }

  function normalizeTrainingLogData(data) {
    if (!data || !isIsoDate(data.date)) return null;
    const type = toSharedTrainingType(data.type || data.trainingType || data.training_type);
    return {
      ...data,
      id: data.id || `log_${data.date}_001`,
      date: data.date,
      dailyPlanItemId: data.dailyPlanItemId || data.daily_plan_item_id || null,
      timerSessionId: data.timerSessionId || data.timer_session_id || null,
      timerSessionIds: Array.isArray(data.timerSessionIds) ? data.timerSessionIds : Array.isArray(data.timer_session_ids) ? data.timer_session_ids : data.timerSessionId || data.timer_session_id ? [data.timerSessionId || data.timer_session_id] : [],
      supportSessions: Array.isArray(data.supportSessions) ? data.supportSessions : Array.isArray(data.support_sessions) ? data.support_sessions : [],
      type,
      status: toSharedCompletionStatus(data.status, type),
      source: data.source || "manual",
      ...optionalNumbers(data, {
        durationSec: ["duration_sec"], distanceKm: ["distance_km"], avgPaceSecPerKm: ["avg_pace_sec_per_km"],
        bestPaceSecPerKm: ["best_pace_sec_per_km"], avgHeartRate: ["avg_heart_rate"], averageHeartRate: [],
        maxHeartRate: ["max_heart_rate"], steps: [], cadence: [], strideCm: ["stride_cm"],
        trainingEffect: ["training_effect"], trainingLoad: ["training_load"], recoveryHours: ["recovery_hours"]
      }),
      laps: Array.isArray(data.laps) ? data.laps : [],
      notes: data.notes || "",
      rawJson: data.rawJson || data.raw_json || {},
      createdAt: data.createdAt || data.created_at || new Date().toISOString(),
      updatedAt: data.updatedAt || data.updated_at || new Date().toISOString()
    };
  }

  function normalizeBodyMetricData(data) {
    if (!data || !isIsoDate(data.date)) return null;
    const pain = data.pain || data.pain_json || {};
    return {
      ...data,
      id: data.id || `metric_${data.date}`,
      date: data.date,
      ...optionalNumbers(data, { weightKg: ["weight_kg"], waistCm: ["waist_cm"], bodyFatPct: ["body_fat_pct"], muscleKg: ["muscle_kg"], energy: [] }),
      ...(data.sleepQuality !== undefined || data.sleep_quality !== undefined ? { sleepQuality: data.sleepQuality ?? data.sleep_quality } : {}),
      ...(data.fatigue != null ? { fatigue: FATIGUE_META[data.fatigue] ? legacyFatigueToShared(data.fatigue) : data.fatigue } : {}),
      ...(data.pain || data.pain_json ? { pain: { ...pain } } : {}),
      notes: data.notes || "",
      rawJson: data.rawJson || data.raw_json || {},
      createdAt: data.createdAt || data.created_at || new Date().toISOString(),
      updatedAt: data.updatedAt || data.updated_at || new Date().toISOString()
    };
  }

  function optionalNumbers(data, aliases) {
    const result = {};
    Object.entries(aliases).forEach(([field, names]) => {
      const key = [field, ...names].find(name => data[name] !== undefined);
      if (key !== undefined) result[field] = toNullableNumber(data[key]);
    });
    return result;
  }

  function nullablePain(value) {
    return toNullableNumber(value) === null ? null : clampPain(value);
  }

  function legacyPain(data) {
    const pain = data?.pain || {};
    return { calf: nullablePain(pain.calf ?? pain.calfRightOuter), back: nullablePain(pain.back ?? pain.backLeftLower),
      wrist: nullablePain(pain.wrist), outerThigh: nullablePain(pain.outerThigh ?? pain.hipRightOuter) };
  }

  function upsertSharedEnvelope(records, entity, data, existingOverride = null, options = {}) {
    const existing = existingOverride || records[entity].find((item) => item.id === data.id) || null;
    const envelope = makeSharedEnvelope(entity, data, existing, options);
    if (!envelope) return;
    records[entity] = records[entity].filter((item) => item.id !== envelope.id).concat(envelope).sort(compareSharedEnvelopes);
  }

  function markSharedRecordsDeletedByDate(entities, date) {
    const now = new Date().toISOString();
    entities.forEach((entity) => {
      if (!Array.isArray(state.records[entity])) return;
      state.records[entity] = state.records[entity].map((item) => {
        if (item.deletedAt || item.data?.date !== date) return item;
        return {
          ...item,
          data: {
            ...(item.data || {}),
            updatedAt: now,
            deletedAt: now
          },
          updatedAt: now,
          deletedAt: now,
          syncState: "dirty",
          conflict: null
        };
      });
    });
  }

  function makeSharedEnvelope(entity, data, existing = null, options = {}) {
    const now = new Date().toISOString();
    const normalized = normalizeSharedEntityData(entity, data);
    if (!normalized) return null;
    const id = normalized.id || data.id || existing?.id || makeId();
    normalized.id = id;
    const dataChanged = !existing || JSON.stringify(existing.data || {}) !== JSON.stringify(normalized);
    return {
      ...(existing || {}),
      id,
      entity,
      contractVersion: options.contractVersion || data.contractVersion || existing?.contractVersion || SHARED_CONTRACT_VERSION,
      data: normalized,
      revision: existing?.revision || Math.max(1, Math.round(toNullableNumber(data.revision) || 1)),
      baseRevision: existing ? existing.baseRevision ?? existing.revision : 0,
      deviceId: existing?.deviceId || data.deviceId || getDeviceId(),
      createdAt: existing?.createdAt || normalized.createdAt || now,
      updatedAt: normalized.updatedAt || now,
      deletedAt: normalized.deletedAt || null,
      syncState: dataChanged ? "dirty" : existing?.syncState || "dirty",
      lastSyncedAt: existing?.lastSyncedAt || null,
      conflict: dataChanged ? null : existing?.conflict || null,
      ...(existing?.localChangeId ? { localChangeId: existing.localChangeId } : {})
    };
  }

  function workoutToTrainingLogEnvelope(workout, options = {}) {
    const data = workoutToTrainingLogData(workout, options);
    return data ? makeSharedEnvelope("training_logs", data) : null;
  }

  function workoutToTrainingLogData(workout, options = {}) {
    if (!workout || !isIsoDate(workout.date)) return null;
    const type = toSharedTrainingType(workout.type);
    const rawJson = { ...(workout.rawJson || {}) };
    if (options.compatSource) {
      rawJson.compatSource = options.compatSource;
      rawJson.legacyWorkoutId = workout.id;
    }
    return {
      id: workout.trainingLogId || `log_${workout.date}_001`,
      date: workout.date,
      dailyPlanItemId: workout.dailyPlanItemId || null,
      timerSessionId: workout.timerSessionId || null,
      timerSessionIds: Array.isArray(workout.timerSessionIds) ? workout.timerSessionIds : workout.timerSessionId ? [workout.timerSessionId] : [],
      supportSessions: Array.isArray(workout.supportSessions) ? workout.supportSessions : [],
      type,
      status: toSharedCompletionStatus(workout.status, type),
      source: workout.source || "manual",
      durationSec: toNullableNumber(workout.durationSec),
      ...(workout.perceivedEffort != null ? { perceivedEffort: workout.perceivedEffort } : {}),
      ...(workout.subjectiveResult ? { subjectiveResult: workout.subjectiveResult } : {}),
      distanceKm: toNullableNumber(workout.distanceKm),
      avgPaceSecPerKm: toNullableNumber(workout.avgPaceSecPerKm),
      bestPaceSecPerKm: toNullableNumber(workout.bestPaceSecPerKm),
      avgHeartRate: toNullableNumber(workout.avgHeartRate),
      maxHeartRate: toNullableNumber(workout.maxHeartRate),
      steps: toNullableNumber(workout.steps),
      cadence: toNullableNumber(workout.cadence),
      strideCm: toNullableNumber(workout.strideCm),
      trainingEffect: toNullableNumber(workout.trainingEffect),
      trainingLoad: toNullableNumber(workout.trainingLoad),
      recoveryHours: toNullableNumber(workout.recoveryHours),
      notes: workout.notes || "",
      rawJson,
      createdAt: workout.createdAt || new Date().toISOString(),
      updatedAt: workout.updatedAt || new Date().toISOString()
    };
  }

  function trainingLogEnvelopeToWorkout(envelope) {
    if (!envelope || envelope.deletedAt) return null;
    const data = envelope.data || {};
    if (!isIsoDate(data.date)) return null;
    const type = toLegacyTrainingType(data.type);
    return {
      ...data,
      id: data.rawJson?.legacyWorkoutId || `workout_${data.id}`,
      trainingLogId: data.id,
      dailyPlanItemId: data.dailyPlanItemId || null,
      timerSessionId: data.timerSessionId || null,
      timerSessionIds: Array.isArray(data.timerSessionIds) ? data.timerSessionIds : data.timerSessionId ? [data.timerSessionId] : [],
      supportSessions: Array.isArray(data.supportSessions) ? data.supportSessions : [],
      date: data.date,
      type,
      status: toLegacyCompletionStatus(data.status, type),
      source: data.source || "manual",
      durationSec: toNullableNumber(data.durationSec),
      distanceKm: toNullableNumber(data.distanceKm),
      avgPaceSecPerKm: toNullableNumber(data.avgPaceSecPerKm),
      bestPaceSecPerKm: toNullableNumber(data.bestPaceSecPerKm),
      avgHeartRate: toNullableNumber(data.averageHeartRate ?? data.avgHeartRate),
      maxHeartRate: toNullableNumber(data.maxHeartRate),
      steps: toNullableNumber(data.steps),
      cadence: toNullableNumber(data.cadence),
      strideCm: toNullableNumber(data.strideCm),
      trainingEffect: toNullableNumber(data.trainingEffect),
      trainingLoad: toNullableNumber(data.trainingLoad),
      recoveryHours: toNullableNumber(data.recoveryHours),
      fatigue: data.fatigue == null ? null : normalizeLegacyFatigue(data.fatigue),
      pain: legacyPain(data),
      notes: data.notes || "",
      rawJson: data.rawJson || {},
      createdAt: data.createdAt || envelope.createdAt,
      updatedAt: data.updatedAt || envelope.updatedAt
    };
  }

  function bodyMetricToSharedEnvelope(metric, options = {}) {
    const data = bodyMetricToSharedData(metric, options);
    return data ? makeSharedEnvelope("body_metrics", data) : null;
  }

  function bodyMetricToSharedData(metric, options = {}) {
    if (!metric || !isIsoDate(metric.date)) return null;
    const pain = metric.pain || {};
    const rawJson = { ...(metric.rawJson || {}) };
    if (options.compatSource) {
      rawJson.compatSource = options.compatSource;
      rawJson.legacyMetricId = metric.id;
    }
    return {
      id: metric.bodyMetricId || `metric_${metric.date}`,
      date: metric.date,
      weightKg: toNullableNumber(metric.weightKg),
      waistCm: toNullableNumber(metric.waistCm),
      bodyFatPct: toNullableNumber(metric.bodyFatPct),
      muscleKg: toNullableNumber(metric.muscleKg),
      ...(metric.sleepQuality != null ? { sleepQuality: metric.sleepQuality } : {}),
      ...(metric.energy != null ? { energy: metric.energy } : {}),
      ...(metric.fatigue != null ? { fatigue: legacyFatigueToShared(metric.fatigue) } : {}),
      ...(Object.values(pain).some(value => value != null) ? { pain: Object.fromEntries(Object.entries(pain).filter(([, value]) => value != null)) } : {}),
      notes: metric.notes || "",
      rawJson,
      createdAt: metric.createdAt || new Date().toISOString(),
      updatedAt: metric.updatedAt || new Date().toISOString()
    };
  }

  function bodyMetricEnvelopeToLegacy(envelope) {
    if (!envelope || envelope.deletedAt) return null;
    const data = envelope.data || {};
    if (!isIsoDate(data.date)) return null;
    const pain = data.pain || {};
    return {
      ...data,
      id: data.rawJson?.legacyMetricId || `metric_legacy_${data.date}`,
      bodyMetricId: data.id,
      date: data.date,
      weightKg: toNullableNumber(data.weightKg),
      waistCm: toNullableNumber(data.waistCm),
      bodyFatPct: toNullableNumber(data.bodyFatPct),
      muscleKg: toNullableNumber(data.muscleKg),
      sleepQuality: SLEEP_META[data.sleepQuality] ? data.sleepQuality : null,
      energy: toNullableNumber(data.energy),
      fatigue: data.fatigue == null ? null : sharedFatigueToLegacy(data.fatigue),
      pain: legacyPain(data),
      notes: data.notes || "",
      createdAt: data.createdAt || envelope.createdAt,
      updatedAt: data.updatedAt || envelope.updatedAt
    };
  }

  function compareSharedEnvelopes(a, b) {
    const aDate = a.data?.date || a.updatedAt || "";
    const bDate = b.data?.date || b.updatedAt || "";
    return aDate.localeCompare(bDate) || a.id.localeCompare(b.id);
  }

  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function hasSharedRecordPayload(payload) {
    if (!payload || typeof payload !== "object") return false;
    if (payload.records && SHARED_ENTITIES.some((entity) => Array.isArray(payload.records[entity]))) return true;
    return SHARED_ENTITIES.some((entity) => Array.isArray(payload[entity]));
  }

  function mergeSharedRecords(current, incoming, options = {}) {
    const next = normalizeSharedRecords(current);
    const add = normalizeSharedRecords(incoming);
    SHARED_ENTITIES.forEach((entity) => {
      const map = new Map(next[entity].map((item) => [item.id, item]));
      add[entity].forEach((item) => {
        if (options.source === "cloud") item.baseRevision = item.revision;
        const existing = map.get(item.id);
        if (!existing) {
          map.set(item.id, item);
          return;
        }
        if (options.source === "cloud" && item.revision < existing.revision) return;
        if (options.source === "cloud" && shouldPreserveLocalRecord(existing, item)) {
          map.set(item.id, buildPullConflict(existing, item));
          return;
        }
        if (options.source === "cloud" && existing.syncState === "conflict") {
          map.set(item.id, updatePullConflict(existing, item));
          return;
        }
        if (options.source === "cloud" && existing.syncState === "dirty" && item.revision <= (existing.baseRevision ?? existing.revision) && !hasSameSharedPayload(existing, item)) return;
        if (compareIncomingRecord(existing, item) <= 0) {
          map.set(item.id, item);
        }
      });
      next[entity] = Array.from(map.values()).sort(compareSharedEnvelopes);
    });
    return next;
  }

  function compareIncomingRecord(existing, incoming) {
    if ((incoming.revision || 0) !== (existing.revision || 0)) {
      return (existing.revision || 0) - (incoming.revision || 0);
    }
    return String(existing.updatedAt || "").localeCompare(String(incoming.updatedAt || ""));
  }

  function hasSameSharedPayload(left, right) {
    return JSON.stringify(left?.data || {}) === JSON.stringify(right?.data || {})
      && String(left?.deletedAt || "") === String(right?.deletedAt || "");
  }

  function shouldPreserveLocalRecord(localRecord, cloudRecord) {
    if (localRecord.syncState !== "dirty") return false;
    if (hasSameSharedPayload(localRecord, cloudRecord)) return false;
    return cloudRecord.revision > (localRecord.baseRevision ?? localRecord.revision);
  }

  function buildPullConflict(localRecord, cloudRecord) {
    return {
      ...localRecord,
      deletedAt: localRecord.deletedAt || cloudRecord.deletedAt || null,
      syncState: "conflict",
      conflict: {
        reason: "cloud_changed_while_local_dirty",
        localRecord: cloneJson(localRecord),
        serverRecord: cloneJson(cloudRecord),
        happenedAt: new Date().toISOString()
      }
    };
  }

  function updatePullConflict(localRecord, cloudRecord) {
    const previousServerRecord = localRecord.conflict?.serverRecord;
    const serverRecord = !previousServerRecord || compareIncomingRecord(previousServerRecord, cloudRecord) <= 0
      ? cloneJson(cloudRecord)
      : previousServerRecord;
    const candidate = localRecord.conflict?.localRecord || { ...cloneJson(localRecord), conflict: null };
    return {
      ...localRecord,
      deletedAt: candidate.deletedAt || serverRecord.deletedAt || null,
      conflict: {
        ...(localRecord.conflict || {}),
        localRecord: candidate,
        serverRecord,
        happenedAt: new Date().toISOString()
      }
    };
  }

  function mergeWorkoutsByDate(current, incoming) {
    const map = new Map(normalizeWorkouts(current).map((item) => [workoutKey(item), item]));
    normalizeWorkouts(incoming).forEach((item) => map.set(workoutKey(item), item));
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date) || workoutKey(a).localeCompare(workoutKey(b)));
  }

  function mergeBodyMetricsByDate(current, incoming) {
    const map = new Map(normalizeBodyMetrics(current).map((item) => [item.date, item]));
    normalizeBodyMetrics(incoming).forEach((item) => map.set(item.date, item));
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }

  function normalizeWorkouts(workouts) {
    if (!Array.isArray(workouts)) return [];
    return workouts.map(normalizeWorkout).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  }

  function normalizeWorkout(item) {
    if (!item || !isIsoDate(item.date)) return null;
    const type = toLegacyTrainingType(item.type);
    const status = toLegacyCompletionStatus(item.status, type);
    return {
      ...item,
      id: item.id || makeId(),
      trainingLogId: item.trainingLogId || null,
      dailyPlanItemId: item.dailyPlanItemId || null,
      timerSessionId: item.timerSessionId || null,
      timerSessionIds: Array.isArray(item.timerSessionIds) ? item.timerSessionIds : item.timerSessionId ? [item.timerSessionId] : [],
      supportSessions: Array.isArray(item.supportSessions) ? item.supportSessions : [],
      date: item.date,
      type,
      status,
      source: item.source || "manual",
      durationSec: toNullableNumber(item.durationSec),
      distanceKm: toNullableNumber(item.distanceKm),
      avgPaceSecPerKm: toNullableNumber(item.avgPaceSecPerKm),
      bestPaceSecPerKm: toNullableNumber(item.bestPaceSecPerKm),
      avgHeartRate: toNullableNumber(item.avgHeartRate),
      maxHeartRate: toNullableNumber(item.maxHeartRate),
      steps: toNullableNumber(item.steps),
      cadence: toNullableNumber(item.cadence),
      strideCm: toNullableNumber(item.strideCm),
      trainingEffect: toNullableNumber(item.trainingEffect),
      trainingLoad: toNullableNumber(item.trainingLoad),
      recoveryHours: toNullableNumber(item.recoveryHours),
      fatigue: item.fatigue == null ? null : normalizeLegacyFatigue(item.fatigue),
      pain: legacyPain(item),
      notes: item.notes || "",
      rawJson: item.rawJson || {},
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString()
    };
  }

  function normalizeBodyMetrics(metrics) {
    if (!Array.isArray(metrics)) return [];
    return metrics.map((item) => {
      if (!item || !isIsoDate(item.date)) return null;
      return {
        ...item,
        id: item.id || makeId(),
        date: item.date,
        weightKg: toNullableNumber(item.weightKg),
        waistCm: toNullableNumber(item.waistCm),
        bodyFatPct: toNullableNumber(item.bodyFatPct),
        muscleKg: toNullableNumber(item.muscleKg),
        bodyMetricId: item.bodyMetricId || null,
        sleepQuality: SLEEP_META[item.sleepQuality] ? item.sleepQuality : null,
        energy: toNullableNumber(item.energy),
        fatigue: item.fatigue == null ? null : normalizeLegacyFatigue(item.fatigue),
        pain: legacyPain(item),
        notes: item.notes || "",
        createdAt: item.createdAt || new Date().toISOString(),
        updatedAt: item.updatedAt || new Date().toISOString()
      };
    }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  }

  function render() {
    moves?.beforeRender();
    const liveForms = captureLiveForms();
    if (!state.ready) {
      app.innerHTML = `
        <main class="boot-screen">
          <img class="boot-logo" src="${BRAND_META.logoDark}" alt="${BRAND_META.name}">
          <h1>${BRAND_META.name}</h1>
          <p>${BRAND_META.slogan}</p>
        </main>
      `;
      return;
    }

    const previous = app.querySelector(".workspace-main");
    const top = previous?.dataset.page === state.activeTab ? previous.scrollTop : 0;
    const restoreCoach = coach?.captureView();
    const panel = state.activeTab !== "settings" && coach ? coach.workspace() : "";
    const toast = state.message ? `<div class="toast-message" role="status">${escapeHtml(state.message)}</div>` : "";
    const withCoach = panel && (state.coachOpen || state.coachFocus || state.activeTab === "plan");
    const shell = ["workspace", withCoach && "coach-open", state.coachFocus && "coach-full",
      state.coachDetails && "coach-details"].filter(Boolean).join(" ");
    const timer = app.querySelector("[data-timer-frame]");
    // Keeping the iframe connected preserves the independent timer during chat and sync.
    if (state.activeTab === "timer" && (state.timerFrameUrl || !moves) && timer && timer.getAttribute("src") === (state.timerFrameUrl || buildTimerUrl())) {
      const workspace = app.querySelector(".workspace");
      workspace.className = shell;
      workspace.querySelector(".side-nav").outerHTML = renderSideNav();
      const toggle = workspace.querySelector("[data-timer-expand]");
      toggle.textContent = state.coachOpen ? "收起教练" : "身刻教练 ↗";
      toggle.setAttribute("aria-pressed", String(state.coachOpen));
      workspace.querySelector(".toast-message")?.remove();
      if (toast) workspace.insertAdjacentHTML("beforeend", toast);
      if (panel) {
        workspace.querySelector(".coach-panel").outerHTML = panel;
        coach.bind(workspace.querySelector(".coach-panel"));
      }
      bindNavigation(workspace.querySelector(".side-nav"));
    } else {
      app.innerHTML = `
        <div class="${shell}">
          ${renderSideNav()}
          <main class="workspace-main" id="main-content" data-page="${state.activeTab}" tabindex="-1" ${state.detailOpen ? 'aria-hidden="true" inert' : ""}>
            ${renderActiveTab()}
          </main>
          ${panel}
          ${toast}
          ${state.detailOpen ? renderDateDrawer() : ""}
        </div>
      `;
      bindEvents();
      moves?.paint(app);
      const main = app.querySelector(".workspace-main");
      if (main) main.scrollTop = top;
      manageDateDrawerFocus();
      restoreLiveForms(liveForms);
    }
    restoreCoach?.();
    scheduleMessageDismiss();
  }

  function captureLiveForms() {
    return Array.from(app.querySelectorAll("form[id]")).map(form => ({
      id: form.id,
      date: form.querySelector('[name="date"]')?.value || "",
      fields: Array.from(form.querySelectorAll("input[name], select[name], textarea[name]"))
        .filter(field => field.type !== "file").map(field => ({
          name: field.name, value: field.value, checked: field.checked,
          focused: document.activeElement === field,
          start: field.selectionStart, end: field.selectionEnd
        }))
    }));
  }

  function restoreLiveForms(forms) {
    forms.forEach(saved => {
      const form = document.getElementById(saved.id);
      if (!form || (form.querySelector('[name="date"]')?.value || "") !== saved.date) return;
      const fields = Array.from(form.querySelectorAll("input[name], select[name], textarea[name]"));
      saved.fields.forEach(old => {
        const field = fields.find(item => item.name === old.name);
        if (!field) return;
        field.value = old.value;
        if (typeof old.checked === "boolean") field.checked = old.checked;
        if (field.matches("[data-range-input]")) updateRangeOutput(field, false);
        if (old.focused) {
          field.focus();
          if (typeof old.start === "number") field.setSelectionRange?.(old.start, old.end);
        }
      });
      if (saved.id === "training-form") {
        const type = fields.find(field => field.name === "type");
        const status = fields.find(field => field.name === "status");
        const oldStatus = saved.fields.find(field => field.name === "status");
        if (type && status && oldStatus) {
          updateStatusOptions(status, type.value, oldStatus.value, type.value);
          status.dataset.statusType = type.value;
          syncEffortControls(form);
        }
      }
      form.querySelectorAll("[data-pain-option]").forEach(button => {
        const input = fields.find(field => field.name === button.dataset.painOption);
        if (input) {
          button.classList.toggle("active", input.value === button.dataset.value);
          button.setAttribute("aria-pressed", String(input.value === button.dataset.value));
        }
      });
      form.querySelectorAll("[data-range-input]").forEach(input => updateRangeOutput(input, false));
    });
  }

  function scheduleMessageDismiss() {
    if (messageTimer) {
      window.clearTimeout(messageTimer);
      messageTimer = null;
    }
    if (!state.message) return;
    const message = state.message;
    messageTimer = window.setTimeout(() => {
      if (state.message !== message) return;
      state.message = "";
      messageTimer = null;
      app.querySelector(".toast-message")?.remove();
    }, 2600);
  }

  function renderSideNav() {
    const tabs = ["today", "calendar", "timer", "data"];
    return `
      <aside class="side-nav" aria-label="主导航" ${state.detailOpen ? "aria-hidden=\"true\" inert" : ""}>
        <a class="skip-link" href="${state.coachFocus ? "#coach-panel" : "#main-content"}">跳转到内容</a>
        ${coach && state.coachOpen && !state.coachFocus && state.activeTab !== "settings" ? '<a class="skip-link skip-coach" href="#coach-panel">跳转到教练对话</a>' : ""}
        <button type="button" class="nav-brand" data-tab="today" aria-label="身刻，返回今日"><svg width="44" height="32" viewBox="0 0 44 32" aria-hidden="true"><path d="M2 17H9L16 4L28 29L35 16H42" fill="none" stroke="currentColor" stroke-width="4.3" stroke-linecap="round" stroke-linejoin="round"/></svg>身刻</button>
        <nav class="side-tabs">
          ${tabs.map((id) => renderSideTab(id)).join("")}
        </nav>
        <div class="side-bottom">
          ${coach && state.activeTab !== "settings" && state.activeTab !== "today" ? `<button type="button" class="nav-talk" data-chat-toggle aria-label="${state.coachOpen ? "收起教练" : "打开身刻教练"}" aria-expanded="${state.coachOpen}">${scoreView.wave}<span>教练</span></button>` : ""}
          ${renderSideTab("settings", "settings-tab")}
        </div>
      </aside>
    `;
  }

  function renderSideTab(id, extraClass = "") {
    const item = APP_ICON_META[id];
    const active = id === (state.coachFocus ? "plan" : state.activeTab === "records" || state.activeTab === "plan" ? "data" : state.activeTab);
    return `
      <button type="button" class="side-tab ${extraClass} ${active ? "active" : ""}" ${active ? 'aria-current="page"' : ""} data-tab="${id}" title="${item.label}">
        ${uiIcon(item.icon)}
        <span>${escapeHtml(item.label)}</span>
      </button>
    `;
  }

  function renderActiveTab() {
    if (state.coachDetails && !(state.activeTab === "timer" && state.timerFrameUrl)) return renderPlanWorkspace();
    if (state.activeTab === "today") return renderTodayPage();
    if (state.activeTab === "plan") return renderPlanWorkspace();
    if (state.activeTab === "timer") {
      return renderTimerPage();
    }

    if (state.activeTab === "records") {
      return renderFormalRecordsPage();
    }

    if (state.activeTab === "data") {
      return renderDataSummaryPage();
    }

    if (state.activeTab === "settings") {
      return renderSettingsPage();
    }

    return `
      <section class="calendar-page" aria-label="训练日历" data-calendar-area="true">${renderCalendar()}</section>
    `;
  }

  function renderPageHead(title, action = "") {
    return `
      <div class="page-head">
        <div class="page-title-group">
          <h1>${escapeHtml(title)}</h1>
        </div>
        ${action}
        <button type="button" class="page-status" data-tab="settings">${uiIcon("refresh-cw")}<span>${escapeHtml(getSyncLabel())}</span></button>
      </div>
    `;
  }

  // Icons are vendored Feather 4.29.2 assets; no runtime CDN or icon framework.
  function uiIcon(name) {
    if (name === "fatigue") return '<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M12 2C9 6 5 10 5 14a7 7 0 0 0 14 0c0-4-4-8-7-12Z"/><path stroke-linecap="round" d="M9 15c0 1 .8 2 2 2.3"/></svg>';
    if (name === "conversation") return `<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17a9 9 0 1 1 7 4 10 10 0 0 1-4-1l-5 2 2-5Z"/><path d="M8 10h8m-8 4h5"/></svg>`;
    return `<img class="ui-icon" src="assets/icons/feather/${name}.svg" alt="" aria-hidden="true" width="24" height="24">`;
  }

  function getSyncLabel() {
    if (state.syncStatus.busy) return "正在同步";
    if (getConflictRecords().length) return "有同步冲突";
    if (state.syncStatus.lastError) return "同步需处理";
    if (state.outbox.length) return `${state.outbox.length} 项待同步`;
    return hasShenkSyncConfig() ? "同步设置" : "本地记录";
  }

  function renderPlanWorkspace() {
    return `<section class="content-page plan-page">
      ${renderPageHead("目标与方案", moves?.library)}
      <button type="button" class="back-to-coach" data-coach-action="chat">返回对话${uiIcon("arrow-right")}</button>
      ${coach.contextPanel()}
    </section>`;
  }

  const scoreView = window.ShenkSessionView;

  function todayRoutine(date) {
    if (getWorkoutByDate(date)) return;
    const plan = getEffectivePlanForDate(date)?.data;
    if (!plan?.routineId || !canExecuteCachedRoutine(plan.routineId)) return;
    return findSharedRecord("routine_templates",plan.routineId).data;
  }

  function recordedTitle(log) {
    const session = log.timerSessionId && findTimerSessionById(log.timerSessionId)?.data;
    return log.title || (session && getTimerSessionTitle(session)) || TYPE_META[log.type]?.label || "今日记录";
  }

  function todayRecordNotes(log) {
    const notes = formatPublicNotes(log.notes);
    const session = log.timerSessionId && findTimerSessionById(log.timerSessionId)?.data;
    if (!session || !notes) return notes;
    // The header already names this session. Leave edited notes and the stored log intact.
    const generated = formatPublicNotes(timerSessionNote({ ...session, notes: "" }));
    if (notes === generated) return "";
    return generated && notes.startsWith(generated + "；") ? notes.slice(generated.length + 1) : notes;
  }

  function renderTodayPage() {
    const date = todayISO();
    const day = parseIsoDate(date);
    const label = `${day.getMonth()+1}月${day.getDate()}日 周${"日一二三四五六"[day.getDay()]}`;
    const actual = getWorkoutByDate(date);
    const formal = actual ? null : getEffectivePlanForDate(date)?.data;
    const routine = todayRoutine(date);
    const summary = routine && scoreView.describe(routine);
    const guidance = actual || formal || getRecommendation(date);
    const type = formal ? toLegacyTrainingType(formal.trainingType || formal.type) : guidance.type;
    const pending = !actual && getAllTimerSessions().find(e =>
      (e.data || e).date === date && getTimerSessionHandling(e).action === "draftable");
    const noRoutine = !routine && !actual && !pending && !getRoutineLibraryEntries().some(row=>canExecuteCachedRoutine(row.id));
    const welcome = noRoutine && !formal && !guidance.coach && !state.workouts.length &&
      !["daily_plan_items","plan_adjustments","daily_reviews"].some(key=>state.records[key]?.some(row=>!row.deletedAt));
    const rested = type === "rest", skipped = !rested && actual?.status === "skipped";
    const title = welcome ? "从哪里开始？" : actual ? (rested ? "今天休息" : skipped ? "今天没练" :
      recordedTitle(actual)) : guidance.title || routine?.title || TYPE_META[type]?.label || "今日安排";
    const source = actual ? "实际记录" : formal ? "正式计划" : guidance.coach ? "教练建议" : "本地建议";
    const minutes = actual ? actual.durationSec / 60 : summary ? summary.seconds / 60 : formal ? formal.estimatedMinutes : guidance.minutes;
    const hasTime = minutes > 0 && Number.isFinite(+minutes);
    const duration = hasTime ? scoreView.duration(Math.round(minutes * 60)) : "";
    const scene = routine ? getRoutineSceneLabel(routine.scene) : "";
    const meta = welcome ? ["今天还没有正式计划"] : routine ? [scene, summary.scope] : actual ? [source,getStatusLabel(actual.status,actual.type)] :
      [source,formal ? "等待记录" : "尚未确认"];
    const feedback = actual && [actual.subjectiveResult,
      actual.perceivedEffort != null && "体感强度 "+actual.perceivedEffort+"/10"].filter(Boolean).join(" · ");
    const hint = welcome ? "说说你的目标和每周有空的时间。" :
      actual ? (rested || skipped ? "今天感觉怎么样？" : feedback ? "接下来想调整哪里？" : "今天练完感觉怎么样？") : formal ?
      formal.notes || (routine ? "想调整强度或时间，随时告诉我。" : "需要把这项安排细化成动作吗？") :
      guidance.coach ? guidance.reasons?.[0] : "聊聊你的目标和今天有多少时间。";
    const talk = `<button type="button" class="coach-line" data-open-coach="${date}">
      <strong>${scoreView.wave}身刻教练</strong><span>${escapeHtml(hint || "今天感觉怎么样？")}</span>${welcome ? "" : "<b>接着聊 ↗</b>"}
    </button>`;
    const record = `<button type="button" class="score-link" data-today-edit="training">${actual ? "查看今日记录" : "记录今日情况"}${scoreView.arrow}</button>`;
    const direct = formal && moves?.links(formal.movementIds);
    const fallbackArt = !skipped && {strength:"squat",easyWalk:"walk",qualityWalk:"walk",indoorCardio:"march",recovery:"stretch"}[type];
    const pendingAction = pending ? `<button type="button" class="score-cta" data-action="draft-timer-session-training"
      data-session-id="${escapeHtml((pending.data || pending).id)}">补充刚才的训练 ${scoreView.arrow}</button>` : "";
    const unavailable = formal?.routineId && !routine;
    const details = routine ? scoreView.score(routine,summary) :
      `<div class="score-simple">
        ${scoreView.art(fallbackArt)}
        <div><strong>${welcome ? escapeHtml([guidance.title || TYPE_META[type]?.label, duration && "约 "+duration].filter(Boolean).join(" · ") || "今天的活动") :
          actual ? escapeHtml(feedback || "已记到今天的日历") :
          unavailable ? "这套方案暂时无法跟练" : formal ? "今天的安排" : guidance.coach ? "教练的建议" : "按自己的节奏来"}</strong>
          <p>${welcome ? escapeHtml(source+" · 尚未确认") :
            actual ? escapeHtml(todayRecordNotes(actual)) : unavailable ? "先同步对应方案，或请教练核对动作。" :
            formal ? escapeHtml(formal.notes || "可以直接记录，也可以和教练聊聊。") :
            escapeHtml(guidance.reasons?.[0] || "这里只是建议，今天练什么由你决定。")}</p>
          ${direct || ""}
          <div class="simple-links">${unavailable ? '<button type="button" data-tab="settings">同步设置 ↗</button>' : ""}
          ${actual ? '<button type="button" data-tab="data">查看进展 ↗</button>' : moves?.library || ""}
          <button type="button" data-today-edit="status">记录身体状态 ↗</button></div>
        </div>
      </div>`;
    return `<section class="today-page" aria-labelledby="today-title">
      <div class="day-score">
        <div class="score-heading">
          <div class="score-meta">
            <button type="button" data-date="${date}" aria-label="${label}，查看今日记录">${label}</button>
            <span>${escapeHtml(meta.filter(Boolean).join(" · "))}</span>
            ${routine ? '<span class="score-source">正式计划 · 等待记录</span>' : ""}
          </div>
          <h1 id="today-title" class="${title.length>10 ? "very-long" : title.length>6 ? "long" : ""}"><span>${escapeHtml(title)}</span>
          ${!welcome && duration ? `<span class="score-amount">${!actual && !summary ? "<small>约</small>" : ""}${duration.replace(/(\d+) (分钟|秒)/g,"<b>$1</b><small>$2</small>")}</span>` : ""}</h1>
        </div>
        ${details}
        <div class="score-foot">${talk}<div class="score-actions">
          ${routine ? `<button type="button" class="score-link" data-routine-peek="${escapeHtml(routine.id)}" data-scheduled>${summary.extra ? "全部动作" : "看动作"}${scoreView.arrow}</button>
            ${pendingAction || `<button type="button" class="score-cta" data-start-day>${scoreView.play}开始训练</button>`}` :
            record + (pendingAction || (actual ?
              `<button type="button" class="score-cta" data-open-coach="${date}">看简评 ${scoreView.arrow}</button>` :
              noRoutine ? `<button type="button" class="score-cta" data-open-coach="${date}">${welcome ? "和教练聊聊" : "找教练安排"} ${scoreView.arrow}</button>` :
              '<button type="button" class="score-cta" data-tab="timer">选择训练 '+scoreView.arrow+'</button>'))}
        </div></div>
      </div>
      <div class="day-below">
        <section class="today-journal-wrap">${renderTodayJournal(date)}
        <div class="under-links">${routine ? record : ""}
          <button type="button" class="score-link" data-date="${date}">今日详情 ${scoreView.arrow}</button>
          <button type="button" class="score-link" data-tab="plan">目标与方案 ${scoreView.arrow}</button>
          <button type="button" class="score-link" data-tab="settings">${escapeHtml(getSyncLabel())} ${scoreView.arrow}</button></div>
        </section>
        <section class="today-trend" aria-labelledby="today-trend-title">${renderTodayTrend()}</section>
      </div>
    </section>`;
  }

  function renderTodayTrend() {
    const metrics = { weightKg: ["体重", "kg"], bodyFatPct: ["体脂", "%"], waistCm: ["腰围", "cm"], muscleKg: ["肌肉", "kg"] };
    const key = metrics[state.todayMetric] ? state.todayMetric : "weightKg";
    const [label, unit] = metrics[key];
    const date = todayISO();
    const start = dateToISO(addCalendarDays(parseIsoDate(date), -6));
    // One measurement per day, using the same morning-first resolver as the editor.
    const records = [...new Set(state.bodyMetrics.map(item => item.date))].filter(day => day >= start && day <= date)
      .sort().map(getMetricByDate).filter(item => Number.isFinite(item?.[key]));
    const latest = records.at(-1);
    let chart = `<div class="today-trend-empty"><p>最近 7 天还没有${label}记录</p><button type="button" class="subtle" data-today-edit="status" data-measure-key="${key}">记录${label}${uiIcon("arrow-right")}</button></div>`;
    if (latest) {
      const values = records.map(item => item[key]);
      const low = Math.min(...values), high = Math.max(...values), range = Math.max(high - low, 0.2);
      const points = records.map(item => ({
        x: (parseIsoDate(item.date) - parseIsoDate(start)) / 86400000 / 6 * 100,
        y: (high - item[key]) / range * 100, item
      }));
      const coords = points.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
      // Scale only the data paths. Labels and points stay legible at any column width.
      chart = `<svg class="today-chart" role="img" aria-label="${label}，最近7天${records.length}次记录，最新${latest[key]}${unit}">
        <defs><linearGradient id="today-chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#dce6ce" stop-opacity=".7"/><stop offset="100%" stop-color="#fffdf9" stop-opacity="0"/></linearGradient></defs>
        ${[high, high - range / 2, high - range].map((tick, i) => `<line x2="100%" y1="${50*i}%" y2="${50*i}%" stroke="#e2e8db" stroke-dasharray="4 4"/>
          <text class="today-chart-axis" x="100%" dx="14" y="${50*i}%" dy="5">${formatNumber(tick, 1)}</text>`).join("")}
        ${points.length > 1 ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none" overflow="visible">
          <polygon class="today-chart-area" points="${points[0].x},100 ${coords} ${points.at(-1).x},100"/>
          <polyline class="today-chart-line" vector-effect="non-scaling-stroke" points="${coords}"/>
        </svg>` : ""}
        ${points.map(p => `<circle class="today-chart-dot" cx="${p.x}%" cy="${p.y}%" r="5"><title>${escapeHtml(p.item.date)}：${p.item[key]} ${unit}</title></circle>`).join("")}
        ${Array.from({length:7}, (_, i) => `<text class="today-chart-axis chart-day" x="${100*i/6}%" y="100%" dy="26" text-anchor="middle">${formatShortDate(dateToISO(addCalendarDays(parseIsoDate(start), i)))}</text>`).join("")}
      </svg>${points.length === 1 ? `<p class="chart-caption">目前 1 次记录；再次记录后显示连线。</p>` : ""}`;
    }
    return `<div class="today-section-heading"><h2 id="today-trend-title">身体趋势</h2><span>近 7 天</span></div>
      <div class="today-trend-toolbar"><div class="metric-tabs" role="group" aria-label="身体趋势指标">${Object.entries(metrics).map(([id, item]) => `<button type="button" data-today-metric="${id}" aria-pressed="${id === key}">${item[0]}</button>`).join("")}</div>
      <p class="today-latest">${latest ? `${formatNumber(latest[key], 1)} <small>${unit}</small>` : ""}</p></div>${chart}
      ${latest && latest.date !== date ? `<p class="chart-caption">最近记录：${escapeHtml(latest.date)}</p>` : ""}`;
  }

  function renderTodayJournal(date) {
    const morning = getMorningCheckinForDate(date);
    const metric = getMetricByDate(date);
    const missing = "未记录";
    const scale = value => value == null ? missing : `${value} / 5`;
    const labels = { neck_shoulder: "颈肩", wrist: "手腕", lower_back: "腰背", hip_glute: "髋臀", thigh_knee: "大腿/膝", calf_ankle: "小腿/踝", other: "其他" };
    const legacyLabels = { calf: "小腿", back: "腰背", wrist: "手腕", outerThigh: "大腿外侧" };
    const legacyPain = Object.entries(metric?.pain || {}).filter(([, value]) => value != null);
    const pain = morning ? (Array.isArray(morning.pain) ? morning.pain.length ? morning.pain.map(item => `${labels[item.region] || "其他"} ${item.severity}/5`).join("、") : "无不适" : missing)
      : legacyPain.length ? legacyPain.map(([key, value]) => `${legacyLabels[key] || key} ${PAIN_LEVELS.find(item => item.value === value)?.label || value}`).join("、") : missing;
    const sleep = morning ? morning.sleepDurationMinutes != null ? `${formatNumber(morning.sleepDurationMinutes / 60, 1)} 小时` : morning.sleepQuality != null ? `感受 ${scale(morning.sleepQuality)}` : missing : SLEEP_META[metric?.sleepQuality] || missing;
    const feelings = [
      ["moon", "睡眠", sleep], ["zap", "精力", scale(morning ? morning.energy : metric?.energy)],
      ["fatigue", "疲劳", morning ? scale(morning.fatigue) : FATIGUE_META[metric?.fatigue] || missing],
      ["activity", "身体感受", pain]
    ];
    const recorded = feelings.some(([, , value]) => value !== missing);
    return `<section class="today-journal" aria-labelledby="journal-title">
      <div class="today-section-heading"><h2 id="journal-title">身体状态</h2>
        <button type="button" class="journal-action" data-today-edit="status">${uiIcon("edit-2")}${morning ? "补充测量" : recorded ? "编辑状态" : "记录状态"}</button>
      </div>
      ${recorded ? `<ul class="journal-list">${feelings.map(([icon, label, value]) => `<li><span class="journal-label">${uiIcon(icon)}${label}</span><strong class="${value === missing ? "is-missing" : ""}">${escapeHtml(value)}</strong></li>`).join("")}</ul>`
        : `<p class="journal-empty">睡眠、精力、疲劳和不适还未记录。</p>`}
      ${morning ? `<p class="journal-note">手机晨起状态只读 · 测量可在网页编辑</p>` : ""}
    </section>`;
  }

  function panel(title, subtitle, body, action = "", className = "") {
    return `
      <section class="panel ${escapeHtml(className)}">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">${escapeHtml(title)}</h2>
            <p class="panel-subtitle">${escapeHtml(subtitle)}</p>
          </div>
          ${action}
        </div>
        <div class="panel-body">${body}</div>
      </section>
    `;
  }

  function renderSettingsPage() {
    const section = SETTINGS_SECTION_META[state.settingsSection] ? state.settingsSection : "cloud";
    const current = SETTINGS_SECTION_META[section];
    return `
      <section class="content-page settings-page">
        <h1 class="settings-heading">设置</h1>
        <div class="settings-shell">
          <nav class="settings-section-tabs" aria-label="设置分类">
            ${Object.entries(SETTINGS_SECTION_META).map(([id, item]) => `
              <button type="button" class="settings-section-tab ${section === id ? "active" : ""}" data-settings-section="${id}">
                <strong>${escapeHtml(item.label)}</strong>
                <span>${escapeHtml(item.hint)}</span>
              </button>
            `).join("")}
          </nav>
          <div class="settings-content settings-section-${escapeHtml(section)}">
            ${panel(current.title, current.subtitle, renderSettingsSection(section))}
          </div>
        </div>
      </section>
    `;
  }

  function renderSettingsSection(section) {
    if (section === "coach") return coach.preferencesPanel();
    if (section === "local") return renderDataPanel();
    return renderSyncPanel();
  }

  function weekSummary(anchor) {
    const start = getWeekStartISO(anchor);
    const today = todayISO();
    const days = Array.from({length:7}, (_,n) => {
      const date = dateToISO(addCalendarDays(parseIsoDate(start),n));
      const records = date <= today ? getWorkoutsByDate(date) : [];
      const trained = records.filter(item => {
        if (item.type === "rest" || item.countsTowardTraining === false || !isCompletedRecord(item)) return false;
        // Legacy display normalizes "planned" to "completed". Never use that alias to count an effort.
        const status = findSharedRecord("training_logs", item.trainingLogId)?.data.status;
        return status !== "planned" && status !== "rested";
      });
      const timed = trained.filter(item => Number.isFinite(item.durationSec) && item.durationSec >= 0);
      return {
        date, records, count:trained.length, timed:timed.length,
        seconds:timed.reduce((s,row)=>s+row.durationSec,0)
      };
    });
    const sum = key => days.reduce((total,d)=>total+d[key],0);
    const count = sum("count"), timed = sum("timed"), seconds = sum("seconds");
    const short = date => { const d = parseIsoDate(date); return (d.getMonth()+1)+"月"+d.getDate()+"日"; };
    const label = short(start)+" — "+short(days.at(-1).date);
    const missing = days.filter(d => d.date < today && !d.records.length).length;
    const rest = days.filter(d=>d.records.some(w=>w.type==="rest")).length;
    const skipped = days.filter(d=>d.records.some(w=>w.type !== "rest" && w.status==="skipped")).length;
    const detail = [timed<count && (count-timed)+" 次没记时长",rest && rest+" 天休息",skipped && skipped+" 天未练",
      missing && missing+" 天未记录",days.at(-1).date>=today && start<=today && "本周还在进行中"].filter(Boolean).join(" · ");
    return {days,count,timed,seconds,label,detail};
  }

  function renderProgress() {
    const today = todayISO();
    const minuteText = seconds => seconds > 0 && seconds < 6 ? "&lt;0.1" :
      formatNumber(seconds/60,1).replace(/\.0$/, "");
    const week = weekSummary(dateToISO(addCalendarDays(parseIsoDate(today),state.previousWeek ? -7 : 0)));
    const max = Math.max(60,...week.days.map(d=>d.seconds));
    const caption = state.previousWeek ? "上周" : "本周";
    const metric = getMetricByDate(today);
    const latest = metric && [["weightKg"," kg"],["waistCm"," cm"],["bodyFatPct","%"],["muscleKg"," kg"]]
      .find(([field])=>Number.isFinite(metric[field]));
    const bars = week.days.map((day,i) => {
      const label = day.timed ? scoreView.duration(day.seconds) || "0 秒" : day.count ? "未记时长" : day.records.length ? "已记录" : day.date<=today ? "未记录" : "";
      return `<button type="button" data-date="${day.date}" aria-label="${day.date}，${label || "查看安排"}">
        <span>${day.timed ? minuteText(day.seconds):day.count?"·":""}</span><i style="--value:${100*day.seconds/max}%"></i>
        <small>周${"一二三四五六日"[i]}</small></button>`;
    }).join("");
    const goals = coach?.progressSummary?.();
    return `<div class="progress-top">
      <section class="progress-week" aria-label="每周训练">
        <div class="progress-head"><strong>${week.label}</strong>
          <div><button type="button" data-prev-week="true" aria-pressed="${state.previousWeek}">上周</button>
          <button type="button" data-prev-week="false" aria-pressed="${!state.previousWeek}">本周</button></div></div>
        ${week.count ? `<div class="week-numbers"><span><b>${week.count}</b>次训练</span>
          ${week.timed ? `<span><b>${minuteText(week.seconds)}</b>${week.timed<week.count ? "分钟已记录" : "分钟"}</span>` : ""}</div>` : ""}
        ${week.timed ? `<div class="week-bars">${bars}</div>` :
          `<div class="week-empty">${scoreView.art("march")}<div><h2>${week.count ? "还没有记录时长" : caption+"还没有确认过训练"}</h2>
          <button type="button" class="score-link" data-tab="calendar">查看训练日历 ${scoreView.arrow}</button></div></div>`}
        <button type="button" class="progress-row" data-week-records><span>${caption}记录<small>${week.detail || "查看每天的训练"}</small></span>${scoreView.arrow}</button>
        ${state.weekRecords ? `<div class="week-records">${week.days.map(d=>
          `<button type="button" data-date="${d.date}"><b>${formatShortDate(d.date)}</b>${d.records.length ?
            d.records.map(row=>escapeHtml(formatCalendarRecord(row))+" · "+escapeHtml(getStatusLabel(row.status,row.type))).join("，") : d.date>today?"查看安排":"未记录"} ${scoreView.arrow}</button>`).join("")}</div>` : ""}
      </section>
      <div class="progress-facts">
        <div class="progress-head"><h2>我的目标</h2><button type="button" class="score-link" data-tab="plan">详情 ${scoreView.arrow}</button></div>
        ${goals || '<p>和教练说说你最想做到的一件事。</p>'}
        ${goals ? '<button type="button" class="progress-note" data-add-progress>记录一次进展 ↗</button>' :
          `<button type="button" class="progress-note" data-open-coach="${today}">聊聊目标 ↗</button>`}
        <h2>身体测量</h2>
        <button class="progress-row" type="button" data-trend><span>${latest ? escapeHtml(metric[latest[0]])+latest[1] : "查看测量历史"}
          <small>${latest ? "今日测量 · 查看历史" : "体重、腰围、体脂与肌肉量"}</small></span>${scoreView.arrow}</button>
        <button class="progress-row" type="button" data-today-edit="status" data-measure-key="weightKg">＋ 补充测量 ${scoreView.arrow}</button>
      </div>
    </div>
    <button type="button" class="progress-chat" data-open-coach="${today}">${scoreView.wave}身刻教练 <span>聊聊进展 ↗</span></button>`;
  }

  function renderDataSummaryPage() {
    if (state.dataView !== "trends") {
      return `<section class="content-page data-page">
        ${renderPageHead("进展",'<button type="button" class="score-link" data-trend>身体趋势与记录 ↗</button>')}
        ${renderProgress()}
      </section>`;
    }
    return `
      <section class="content-page data-page">
        ${renderPageHead("身体趋势与记录",'<button type="button" class="score-link" data-tab="data">返回进展</button>')}
        <div class="data-grid-layout">
          <div class="data-column data-trend-grid">
            ${["weightKg", "waistCm", "bodyFatPct", "muscleKg"].every(k => !getBodyTrendRecords(k).length) ?
              `<section class="measure-start"><h2>身体趋势</h2><p>记录体重、腰围、体脂或肌肉量后，就能在这里看变化。</p>
              <button type="button" class="subtle" data-today-edit="status">记录身体测量 ${uiIcon("arrow-right")}</button></section>` : ""}
            ${renderDataTrendPanel("体重趋势", "最近体重记录", "weightKg", renderWeightTrend)}
            ${renderDataTrendPanel("腰围趋势", "最近腰围记录", "waistCm", renderWaistTrend)}
            ${renderDataTrendPanel("体脂率趋势", "最近体脂记录", "bodyFatPct", renderBodyFatTrend)}
            ${renderDataTrendPanel("肌肉量趋势", "最近肌肉量记录", "muscleKg", renderMuscleTrend)}
          </div>
          <div class="data-column data-side-stack">
            ${state.workouts.length ? panel("记录概览", "最近训练节奏", renderOverview()) : ""}
            ${panel(
              "最近记录",
              state.workouts.length > 10 ? "只显示最近 10 条" : "",
              state.workouts.length ? renderRecordList(recentWorkouts(10), "recent-record-list") :
                `<div class="measure-start"><p>尚未记录训练或休息。</p><button type="button" class="subtle" data-today-edit="training">记录今日情况 ${uiIcon("arrow-right")}</button></div>`,
              `<button type="button" class="subtle panel-action" data-action="open-all-records">全部记录</button>`
            )}
          </div>
        </div>
      </section>
    `;
  }

  function renderAllRecordsPage() {
    return renderFormalRecordsPage(true);
  }

  function renderFormalRecordsPage(showBackAction = false) {
    const records = recentWorkouts();
    return `
      <section class="content-page records-page">
        <div class="page-head records-page-head">
          <div class="page-title-group">
            <h1>训练记录</h1>
          </div>
          ${showBackAction ? `<button type="button" class="subtle" data-action="back-to-data">返回数据</button>` : ""}
        </div>
        ${records.length ? renderWeeklyRecordTimeline(records) : `<div class="empty-state">暂无正式训练记录。</div>`}
      </section>
    `;
  }

  // Keep the independent timer unloaded until the user starts it. Inspecting
  // today's movements neither starts a timer nor creates an execution record.
  function renderPendingTraining() {
    const pending = getAllTimerSessions().filter(item => getTimerSessionHandling(item).action === "draftable");
    if (!pending.length) return "";
    return `<section class="training-pending"><h2>待补训练记录</h2>
      ${pending.map((item,index) => {
        const session = item.data || item;
        return `${index === 3 ? '<details><summary>更多待补记录</summary>' : ""}<button type="button" data-action="draft-timer-session-training" data-session-id="${escapeHtml(session.id)}"><span>${escapeHtml(getTimerSessionTitle(session))} · ${escapeHtml(session.date)}</span>补充记录 →</button>`;
      }).join("")}
      ${pending.length > 3 ? "</details>" : ""}
    </section>`;
  }

  function renderTrainingHome() {
    const date = todayISO();
    const scheduled = todayRoutine(date);
    const routines = getRoutineLibraryEntries().filter(row => canExecuteCachedRoutine(row.id));
    const scenes = ["all","home","walk","recovery","travel"];
    const show = routines.filter(r => state.scene === "all" || r.data.scene === state.scene);
    if (scheduled) show.sort((a,b)=>Number(b.id===scheduled.id)-Number(a.id===scheduled.id));
    return `<section class="training-home">
      ${renderPageHead("训练", moves.library)}
      ${renderPendingTraining()}
      <div class="work-list">
        <div>
          <div class="scene-pick" aria-label="训练场景">${scenes.map(scene =>
            `<button type="button" data-scene="${scene}" aria-pressed="${state.scene===scene}">${scene==="all" ? "全部":getRoutineSceneLabel(scene)}</button>`).join("")}</div>
          ${show.map(({id,data}) => {
            const info = scoreView.describe(data);
            const lead = info.parts.find(p => p.title==="主练") || info.parts[0];
            return `<button type="button" class="plan-row" data-routine-peek="${escapeHtml(id)}" ${scheduled?.id === id ? "data-scheduled" : ""}>
              <span class="mini-art">${scoreView.pose(lead)}</span>
              <span><strong>${escapeHtml(data.title)}</strong>
                <small>${getRoutineSceneLabel(data.scene)} · ${info.scope} · ${scoreView.duration(info.seconds)}</small></span>
              ${scheduled?.id === id ? "<b>今天练</b>" : ""}${scoreView.arrow}</button>`;
          }).join("") || `<div class="plans-empty">${scoreView.art("march")}<div>
            <h2>${routines.length ? "这个场景还没有方案" : "想从哪儿开始？"}</h2>
            <p>告诉教练想达到的目标、手边的器械和今天的空闲时间。</p>
            <button type="button" class="score-cta" data-open-coach="${date}">请教练安排训练 ↗</button>
          </div></div>`}
        </div>
        <aside class="train-tools">
          <h2>跟练准备</h2>
          <button type="button" data-start-timer><span>打开计时器<small>选择方案或设置语音</small></span>${scoreView.arrow}</button>
          <button type="button" data-open-coach="${date}">${scoreView.wave}<span>身刻教练<small>时间不够，还是想换个动作？</small></span>${scoreView.arrow}</button>
          <h2>今天的记录</h2>
          <button type="button" data-today-edit="status">身体状态 ${scoreView.arrow}</button>
          <button type="button" data-today-edit="status" data-measure-key="weightKg">身体测量 ${scoreView.arrow}</button>
          <button type="button" data-today-edit="training">${getWorkoutByDate(date) ? "查看今日记录" : "手动记录"} ${scoreView.arrow}</button>
        </aside>
      </div>
    </section>`;
  }

  function renderTimerPage() {
    if (!state.timerFrameUrl && moves) return renderTrainingHome();
    const src = state.timerFrameUrl || buildTimerUrl();
    return `
      <section class="timer-embed-page" aria-label="计时器">
        <div class="timer-toolbar">
          <button type="button" data-close-timer><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>返回方案</button>
          <button type="button" data-timer-expand aria-pressed="${state.coachOpen}">${state.coachOpen ? "收起教练" : "身刻教练 ↗"}</button>
        </div>
        <iframe
          data-timer-frame
          class="timer-embed-frame"
          src="${escapeHtml(src)}"
          title="计时器"
          loading="eager"
          allow="screen-wake-lock; fullscreen; autoplay"
        ></iframe>
      </section>
    `;
  }

  function renderDateDrawer() {
    const date = state.selectedDate;
    const isPast = date < todayISO();
    const hasRecord = Boolean(getWorkoutByDate(date) || getMetricByDate(date));
    const hasEditableDate = date <= todayISO();
    const canEdit = canEditSelectedDate();
    const editorTitle = getEditorTitle(date, hasRecord, isPast);
    return `
      <div class="drawer-scrim" data-action="close-detail" aria-hidden="true"></div>
      <aside class="date-drawer" role="dialog" aria-modal="true" aria-labelledby="date-drawer-title" tabindex="-1">
        <div class="drawer-head">
          <div>
            <p class="drawer-kicker">${escapeHtml(canEdit ? editorTitle : getSelectedPanelTitle())}</p>
            <h2 id="date-drawer-title">${escapeHtml(date)}</h2>
          </div>
          <div class="drawer-actions">
            ${renderDrawerEditActions(date, isPast, hasEditableDate)}
            <button type="button" class="icon-button" data-action="close-detail" aria-label="关闭">×</button>
          </div>
        </div>
        <div class="drawer-body">
          ${canEdit ? `
            <section class="drawer-editor">
              ${renderEditor()}
            </section>
          ` : renderSelectedSummary()}
        </div>
      </aside>
    `;
  }

  function renderDrawerEditActions(date, isPast, hasEditableDate) {
    if (!hasEditableDate) return "";
    if (state.editMode) {
      return `<button type="button" class="subtle" data-action="cancel-edit">${isPast ? "取消修正" : "取消编辑"}</button>`;
    }
    const hasTraining = getWorkoutsByDate(date).length > 0;
    const hasStatus = Boolean(getMetricByDate(date));
    const trainingLabel = isPast ? "修正训练" : hasTraining ? "编辑训练" : "补训练";
    const statusLabel = isPast ? "修正状态" : hasStatus ? "编辑状态" : "补状态";
    return `
      <button type="button" class="subtle" data-action="enable-edit-status">${statusLabel}</button>
      <button type="button" class="subtle" data-action="enable-edit-training">${trainingLabel}</button>
    `;
  }

  function getEditorTitle(date, hasRecord, isPast) {
    const sections = getEditorSections();
    if (sections.status && !sections.training) return isPast ? "修正状态" : getMetricByDate(date) ? "编辑状态" : "补状态";
    if (sections.training && !sections.status) return isPast ? "修正训练" : getWorkoutsByDate(date).length ? "编辑训练" : "补训练";
    return isPast ? "修正记录" : hasRecord ? "编辑今天" : "记录今天";
  }

  function canEditSelectedDate() {
    return state.editMode && state.selectedDate <= todayISO();
  }

  function getSelectedPanelTitle() {
    const date = state.selectedDate;
    if (getWorkoutByDate(date) || getMetricByDate(date)) return "日期详情";
    if (getEffectivePlanForDate(date)) return date === todayISO() ? "今日安排" : "训练安排";
    if (date === todayISO()) return "今日建议";
    if (date > todayISO()) return "未来预测";
    return "日期详情";
  }

  function renderTypeIcon(type, className) {
    const glyph = {strength:"squat", easyWalk:"walk", qualityWalk:"walk", indoorCardio:"march", recovery:"stretch"}[type];
    return glyph ? `<span class="${className} type-mark" aria-hidden="true">${scoreView.art(glyph)}</span>` :
      type === "rest" ? `<span class="${className} type-mark" aria-hidden="true">${uiIcon("moon")}</span>` : "";
  }

  function renderAdviceCard(date, kind) {
    const recommendation = getDisplayRecommendation(date);
    const meta = TYPE_META[recommendation.type];
    const label = kind === "forecast" ? "预测" : "建议";
    return `
      <div class="suggestion advice-${kind}">
        <div class="suggestion-top">
          <div>
            <span class="suggestion-label">${label} · ${escapeHtml(recommendation.sourceLabel || "本地规则")} · ${escapeHtml(recommendation.label)}</span>
            <h2>${renderTypeIcon(recommendation.type, "title-icon-img")}${escapeHtml(recommendation.title)}</h2>
          </div>
          ${recommendation.minutes == null ? "" : `<div class="suggestion-time">${escapeHtml(recommendation.minutes)}<span class="sr-only">分钟</span></div>`}
        </div>
        <ul class="reason-list">
          ${recommendation.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}
        </ul>
      </div>
    `;
  }

  function renderOverview() {
    const today = todayISO();
    const last7 = getWindowWorkouts(today, 7);
    const last30 = getWindowWorkouts(today, 30);
    const completed = last30.filter(isCompletedRecord).length;
    const distance = last30.reduce((sum, item) => sum + (item.distanceKm || 0), 0);
    const strength = last7.filter((item) => item.type === "strength" && isCompletedRecord(item)).length;
    const aerobic = last7.filter((item) => ["easyWalk", "qualityWalk", "indoorCardio"].includes(item.type) && isCompletedRecord(item)).length;
    return `
      <div class="metric-row">
        <div class="metric"><strong>${state.workouts.length}</strong><span>总记录</span></div>
        <div class="metric"><strong>${completed}</strong><span>30 天完成</span></div>
        <div class="metric"><strong>${formatNumber(distance, 1)}</strong><span>30 天公里</span></div>
        <div class="metric"><strong>${strength}/${aerobic}</strong><span>7 天力/有氧</span></div>
      </div>
    `;
  }

  function renderWeightTrend() {
    return renderBodyTrend({
      key: "weightKg",
      title: "体重趋势",
      unit: "kg",
      emptyText: "还没有体重记录。编辑某一天时填写体重后，这里会显示趋势。",
      rangeFloor: 0.8,
      deltaThreshold: 0.05,
      className: "weight-trend-chart"
    });
  }

  function getBodyTrendRecords(key) {
    return state.bodyMetrics
      .filter((item) => item[key] !== null && item[key] !== undefined)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-30);
  }

  function renderDataTrendPanel(title, subtitle, key, renderTrend) {
    return getBodyTrendRecords(key).length ? panel(title, "", renderTrend(), "", "trend-panel has-data") : "";
  }

  function renderWaistTrend() {
    return renderBodyTrend({
      key: "waistCm",
      title: "腰围趋势",
      unit: "cm",
      emptyText: "还没有腰围记录。编辑状态记录时填写腰围后，这里会显示趋势。",
      rangeFloor: 1,
      deltaThreshold: 0.1,
      className: "waist-trend-chart"
    });
  }

  function renderBodyFatTrend() {
    return renderBodyTrend({
      key: "bodyFatPct",
      title: "体脂率趋势",
      unit: "%",
      emptyText: "还没有体脂率记录。编辑状态记录时填写体脂率后，这里会显示趋势。",
      rangeFloor: 0.8,
      deltaThreshold: 0.1,
      className: "body-fat-trend-chart"
    });
  }

  function renderMuscleTrend() {
    return renderBodyTrend({
      key: "muscleKg",
      title: "肌肉量趋势",
      unit: "kg",
      emptyText: "还没有肌肉量记录。编辑状态记录时填写肌肉量后，这里会显示趋势。",
      rangeFloor: 0.8,
      deltaThreshold: 0.05,
      className: "muscle-trend-chart"
    });
  }

  function renderBodyTrend({ key, title, unit, emptyText, rangeFloor, deltaThreshold, className }) {
    const records = getBodyTrendRecords(key);

    if (!records.length) {
      return `<div class="empty-state">${escapeHtml(emptyText)}</div>`;
    }

    const latest = records[records.length - 1];
    const first = records[0];
    const delta = latest[key] - first[key];
    const values = records.map((item) => item[key]);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const range = Math.max(rangeFloor, maxValue - minValue);
    const chartMin = minValue - range * 0.16;
    const chartMax = maxValue + range * 0.16;
    const chartRange = chartMax - chartMin;
    const width = 620;
    const height = 220;
    const padLeft = 42;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 34;
    const innerWidth = width - padLeft - padRight;
    const innerHeight = height - padTop - padBottom;
    const points = records.map((item, index) => {
      const x = records.length === 1 ? padLeft + innerWidth / 2 : padLeft + (index / (records.length - 1)) * innerWidth;
      const y = padTop + ((chartMax - item[key]) / chartRange) * innerHeight;
      return { x, y, item };
    });
    const linePoints = points.map((point) => `${formatNumber(point.x, 1)},${formatNumber(point.y, 1)}`).join(" ");
    const yTicks = [chartMax, (chartMax + chartMin) / 2, chartMin];
    const deltaText = `${delta > 0 ? "+" : ""}${formatNumber(delta, 1)} ${unit}`;
    const deltaClass = delta > deltaThreshold ? "trend-up" : delta < -deltaThreshold ? "trend-down" : "trend-flat";
    const latestPoint = points[points.length - 1];

    const summary = `
      <div class="trend-summary">
        <div class="trend-stat primary-stat">
          <span>最新</span>
          <strong>${formatNumber(latest[key], 1)} ${unit}</strong>
          <small>${formatShortDate(latest.date)}</small>
        </div>
        <div class="trend-stat">
          <span>区间变化</span>
          <strong class="${deltaClass}">${deltaText}</strong>
          <small>${formatShortDate(first.date)} - ${formatShortDate(latest.date)}</small>
        </div>
        <div class="trend-stat">
          <span>记录数</span>
          <strong>${records.length}</strong>
          <small>最近 ${records.length} 条</small>
        </div>
      </div>
    `;

    if (records.length === 1) {
      return `
        <div class="weight-trend body-trend ${className} trend-insufficient">
          ${summary}
          <div class="trend-insufficient-note">再记录一次后显示连线趋势。</div>
        </div>
      `;
    }

    return `
      <div class="weight-trend body-trend ${className}">
        ${summary}
        <svg class="trend-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(title)}">
          ${yTicks.map((tick) => {
            const y = padTop + ((chartMax - tick) / chartRange) * innerHeight;
            return `
              <line class="trend-grid" x1="${padLeft}" y1="${formatNumber(y, 1)}" x2="${width - padRight}" y2="${formatNumber(y, 1)}"></line>
              <text class="trend-y-label" x="8" y="${formatNumber(y + 4, 1)}">${formatNumber(tick, 1)}</text>
            `;
          }).join("")}
          <polyline class="trend-line" points="${linePoints}"></polyline>
          ${records.length === 1 ? `<circle class="trend-dot" cx="${formatNumber(latestPoint.x, 1)}" cy="${formatNumber(latestPoint.y, 1)}" r="5"></circle>` : ""}
          <circle class="trend-dot latest-dot" cx="${formatNumber(latestPoint.x, 1)}" cy="${formatNumber(latestPoint.y, 1)}" r="5"></circle>
          <text class="trend-x-label" x="${padLeft}" y="${height - 8}">${formatShortDate(first.date)}</text>
          <text class="trend-x-label end" x="${width - padRight}" y="${height - 8}">${formatShortDate(latest.date)}</text>
        </svg>
      </div>
    `;
  }

  function trainingFeelings(result, effort, disabled) {
    const choices = ["轻松","合适","吃力"];
    if (result && !choices.includes(result)) choices.push(result);
    return `<fieldset class="training-feel" ${disabled ? "hidden disabled" : ""}>
      <legend>练完感觉如何？<small>选填</small></legend>
      <input type="hidden" name="subjectiveResult" value="${escapeHtml(result)}">
      <div class="feel-options">${choices.map(value =>
        `<button type="button" data-feel="${escapeHtml(value)}" aria-pressed="${value===result}">${escapeHtml(value)}</button>`
      ).join("")}</div>
      <label>体感强度 <small>1 到 10 分</small>
        <input name="perceivedEffort" inputmode="numeric" type="number" min="1" max="10" step="1"
          placeholder="选填" value="${escapeHtml(effort)}">
      </label>
    </fieldset>`;
  }

  function syncEffortControls(form) {
    const group = form.querySelector(".training-feel");
    if (!group) return;
    group.hidden = group.disabled = form.elements.namedItem("type").value === "rest" ||
      form.elements.namedItem("status").value === "skipped";
    const selected = form.elements.namedItem("subjectiveResult").value;
    group.querySelectorAll("[data-feel]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.feel === selected)));
  }

  function renderEditor() {
    const record = getWorkoutByDate(state.selectedDate);
    const metric = getMetricByDate(state.selectedDate);
    const draft = getEditorDraft(state.selectedDate);
    const trainingDraft = draft?.training || {};
    const statusDraft = draft?.status || {};
    const effectivePlan = getEffectivePlanForDate(state.selectedDate);
    const effectivePlanData = effectivePlan?.data || null;
    const plannedType = effectivePlanData ? toLegacyTrainingType(effectivePlanData.trainingType || effectivePlanData.type) : null;
    const plannedDurationMin = effectivePlanData && effectivePlanData.estimatedMinutes ? effectivePlanData.estimatedMinutes : "";
    const recommendedType = plannedType || getDisplayRecommendation(state.selectedDate).type;
    const type = TYPE_META[draftValue(trainingDraft, "type", record ? record.type : recommendedType)] ? draftValue(trainingDraft, "type", record ? record.type : recommendedType) : recommendedType;
    const status = getStatusForType(type, draftValue(trainingDraft, "status", record ? record.status : "completed"));
    const trainingDate = draftValue(trainingDraft, "date", state.selectedDate);
    const durationMin = draftValue(trainingDraft, "durationMin", record ? (record.durationSec == null ? "" : Math.round(record.durationSec / 60)) : plannedDurationMin);
    const distanceKm = draftValue(trainingDraft, "distanceKm", record?.distanceKm != null ? record.distanceKm : "");
    const avgHeartRate = draftValue(trainingDraft, "avgHeartRate", record?.avgHeartRate != null ? record.avgHeartRate : "");
    const trainingNotes = draftValue(trainingDraft, "trainingNotes", record ? record.notes : "");
    const trainingLogId = draftValue(trainingDraft, "trainingLogId", record ? record.trainingLogId : "");
    const dailyPlanItemId = draftValue(trainingDraft, "dailyPlanItemId", record ? record.dailyPlanItemId : effectivePlanData?.dailyPlanItemId || effectivePlanData?.id || "");
    const timerSessionId = draftValue(trainingDraft, "timerSessionId", record ? record.timerSessionId : "");
    const timerSessionIds = draftValue(trainingDraft, "timerSessionIds", record ? record.timerSessionIds : []);
    const trainingSource = draftValue(trainingDraft, "source", record ? record.source : "");
    const timerSessionJson = draftValue(trainingDraft, "timerSessionJson", record?.rawJson?.timerSession || "");
    const pain = metric ? metric.pain : { calf: null, back: null, wrist: null, outerThigh: null };
    const fatigue = metric ? metric.fatigue : null;
    const measurementOnly = isMeasurementOnlyRecord(metric?.bodyMetricId);
    const weightKg = draftValue(statusDraft, "weightKg", metric && metric.weightKg !== null ? metric.weightKg : "");
    const waistCm = draftValue(statusDraft, "waistCm", metric && metric.waistCm !== null ? metric.waistCm : "");
    const bodyFatPct = draftValue(statusDraft, "bodyFatPct", metric && metric.bodyFatPct !== null ? metric.bodyFatPct : "");
    const muscleKg = draftValue(statusDraft, "muscleKg", metric && metric.muscleKg !== null ? metric.muscleKg : "");
    const sleepQuality = statusDraftValue(statusDraft, "sleepLevel", metric ? metric.sleepQuality : null);
    const energy = statusDraftValue(statusDraft, "energy", metric ? metric.energy : null);
    const fatigueLevel = statusDraftValue(statusDraft, "fatigueLevel", fatigue);
    const painCalf = draftValue(statusDraft, "painCalf", pain.calf);
    const painBack = draftValue(statusDraft, "painBack", pain.back);
    const painWrist = draftValue(statusDraft, "painWrist", pain.wrist);
    const painOuterThigh = draftValue(statusDraft, "painOuterThigh", pain.outerThigh);
    const statusNotes = draftValue(statusDraft, "statusNotes", metric ? metric.notes : "");
    const hasRecord = Boolean(record && (trainingLogId ? record.trainingLogId === trainingLogId :
      !timerSessionId || record.timerSessionId === timerSessionId));
    const fact = timerSessionId && !trainingLogId && findTimerSessionById(timerSessionId)?.data;
    const effort = draftValue(trainingDraft, "perceivedEffort", hasRecord ? record.perceivedEffort ?? "" : "");
    const feeling = draftValue(trainingDraft, "subjectiveResult", hasRecord ? record.subjectiveResult ?? "" : "");
    const visibleSections = getEditorSections();

    return `
      ${visibleSections.training ? `<form class="editor-form" id="training-form">
        ${renderTrainingHiddenFields({
          trainingLogId,
          dailyPlanItemId,
          timerSessionId,
          timerSessionIds,
          source: trainingSource,
          timerSessionJson
        })}
        ${fact ? `<div class="training-fact">
          <span>本次计时</span><strong>${escapeHtml(getTimerSessionTitle(fact))}</strong>
          <b>${scoreView.duration(fact.actualSeconds)}</b>
          <small>保留计时原值，修改分钟数可调整记录时长。</small>
        </div>` : ""}
        ${formSection(fact ? "核对训练记录" : "训练记录", fact ? "" : "只填已经发生的训练数据。", `
          <div class="form-grid">
            ${field("日期", `<input name="date" type="date" value="${escapeHtml(trainingDate)}">`)}
            ${field("训练类型", renderSelect("type", TYPE_META, type))}
            ${field("完成状态", renderSelect("status", getStatusOptionsForType(type), status))}
            ${field("时长（分钟）", `<input name="durationMin" type="number" min="0" step="1" value="${escapeHtml(durationMin)}">`)}
            ${field("距离（公里）", `<input name="distanceKm" type="number" min="0" step="0.01" value="${escapeHtml(distanceKm)}">`)}
            ${field("平均心率", `<input name="avgHeartRate" type="number" min="0" step="1" value="${escapeHtml(avgHeartRate)}">`)}
          </div>
        `)}
        ${trainingFeelings(feeling, effort, type==="rest" || status==="skipped")}
        ${field("备注", `<textarea name="trainingNotes" rows="2" placeholder="哪里吃力，或者有什么想记下来的？">${escapeHtml(trainingNotes)}</textarea>`, true)}
        <div class="button-row form-actions">
          <button type="submit" class="primary">保存训练</button>
          ${hasRecord ? `<button type="button" class="danger" data-action="delete-date">删除当天</button>` : ""}
        </div>
      </form>` : ""}
      ${visibleSections.status ? `<form class="editor-form" id="status-form">
        <input name="date" type="hidden" value="${state.selectedDate}">
        <input name="bodyMetricId" type="hidden" value="${escapeHtml(metric?.bodyMetricId || "")}">
        ${formSection("晨起状态", "按当天起床后的状态填写，主要用于调整当天建议。", `
          <div class="status-editor">
            <div class="status-primary-grid">
            ${field("体重（kg）", `<input name="weightKg" type="number" min="0" step="0.1" value="${escapeHtml(weightKg)}">`)}
            ${field("腰围（cm）", `<input name="waistCm" type="number" min="0" step="0.1" value="${escapeHtml(waistCm)}">`)}
            ${field("体脂率（%）", `<input name="bodyFatPct" type="number" min="0" max="80" step="0.1" value="${escapeHtml(bodyFatPct)}">`)}
            ${field("肌肉量（kg）", `<input name="muscleKg" type="number" min="0" step="0.1" value="${escapeHtml(muscleKg)}">`)}
              ${!measurementOnly ? `${sleepRangeField(sleepQuality)}
              ${rangeField("今日精力", "energy", energy, 1, 5, `${energy}/5`, "低", "高")}
              ${fatigueRangeField(fatigueLevel)}` : ""}
            </div>
            ${!measurementOnly ? `<div class="status-pain-grid">
              ${painField("小腿", "painCalf", painCalf)}
              ${painField("腰背", "painBack", painBack)}
              ${painField("手腕", "painWrist", painWrist)}
              ${painField("大腿外侧", "painOuterThigh", painOuterThigh)}
            </div>` : `<p>此处仅编辑身体测量；手机晨起状态独立保存，在日期详情中只读查看。</p>`}
          </div>
        `)}
        ${formSection("状态备注", "", `
          ${field("备注", `<textarea name="statusNotes">${escapeHtml(statusNotes)}</textarea>`, true)}
        `)}
        <div class="button-row form-actions">
          <button type="submit" class="primary">保存状态</button>
        </div>
      </form>` : ""}
    `;
  }

  function renderTrainingHiddenFields(values) {
    return Object.entries(values)
      .filter(([, value]) => value !== null && value !== undefined && value !== "")
      .map(([name, value]) => `<input name="${name}" type="hidden" value="${escapeHtml(serializeHiddenValue(value))}">`)
      .join("");
  }

  function serializeHiddenValue(value) {
    if (Array.isArray(value) || (value && typeof value === "object")) return JSON.stringify(value);
    return String(value);
  }

  function formSection(title, description, body) {
    return `
      <section class="form-section">
        <div class="form-section-head">
          <h3>${escapeHtml(title)}</h3>
          ${description ? `<p>${escapeHtml(description)}</p>` : ""}
        </div>
        ${body}
      </section>
    `;
  }

  function field(label, input, full) {
    const name = input.match(/\bname="([^"]+)"/)?.[1];
    const id = name ? `field-${name}` : "";
    const control = id ? input.replace(/<(input|select|textarea)\b/, `<$1 id="${escapeHtml(id)}"`) : input;
    return `
      <div class="form-field ${full ? "full" : ""}">
        <label ${id ? `for="${escapeHtml(id)}"` : ""}>${escapeHtml(label)}</label>
        ${control}
      </div>
    `;
  }

  function rangeField(label, name, value, min, max, valueText, lowLabel, highLabel, kind = name, wide = false) {
    const missing = toNullableNumber(value) === null;
    const current = clamp(Math.round(toNullableNumber(value) || min), min, max);
    return `
      <div class="range-field range-${kind} tone-${rangeTone(kind, current)} ${wide ? "range-wide" : ""}" style="--range-fill: ${rangeFill(current, min, max)}%;">
        <div class="range-head">
          <label for="range-${name}">${escapeHtml(label)}</label>
          <span class="range-value" data-range-output>${escapeHtml(missing ? "未记录" : valueText)}</span>
        </div>
        <input id="range-${name}" class="range-input" name="${name}" type="range" min="${min}" max="${max}" step="1" value="${current}" data-range-input data-range-kind="${kind}">
        <input type="hidden" name="${name}Recorded" value="${!missing}">
        <input type="hidden" name="${name}Changed" value="false">
        <div class="range-scale"><span>${escapeHtml(lowLabel)}</span><span>${escapeHtml(highLabel)}</span></div>
      </div>
    `;
  }

  function sleepRangeField(level) {
    if (level == null || level === "") return rangeField("昨晚睡眠", "sleepLevel", null, 1, SLEEP_ORDER.length, "未记录", SLEEP_META.poor, SLEEP_META.good, "sleep");
    const current = /^\d+$/.test(String(level)) ? clamp(Math.round(Number(level)), 1, SLEEP_ORDER.length) : sleepRangeValue(SLEEP_META[level] ? level : "normal");
    const currentLevel = sleepFromRange(current);
    return rangeField("昨晚睡眠", "sleepLevel", current, 1, SLEEP_ORDER.length, SLEEP_META[currentLevel], SLEEP_META.poor, SLEEP_META.good, "sleep");
  }

  function fatigueRangeField(level) {
    if (level == null || level === "") return rangeField("当前疲劳", "fatigueLevel", null, 1, FATIGUE_SLIDER_ORDER.length, "未记录", FATIGUE_META.severe, FATIGUE_META.low, "fatigue", true);
    const current = /^\d+$/.test(String(level)) ? clamp(Math.round(Number(level)), 1, FATIGUE_SLIDER_ORDER.length) : fatigueRangeValue(FATIGUE_META[level] ? level : "normal");
    const currentLevel = fatigueFromRange(current);
    return rangeField("当前疲劳", "fatigueLevel", current, 1, FATIGUE_SLIDER_ORDER.length, FATIGUE_META[currentLevel], FATIGUE_META.severe, FATIGUE_META.low, "fatigue", true);
  }

  function painField(label, name, value) {
    const current = toNullableNumber(value) === null ? null : Math.min(3, clampPain(value));
    return `
      <div class="pain-field">
        <label>${escapeHtml(label)}</label>
        <input type="hidden" name="${name}" value="${current ?? ""}" data-pain-input="${name}">
        <input type="hidden" name="${name}Changed" value="false">
        <div class="segmented-control" role="group" aria-label="${escapeHtml(label)}不适程度">
          ${PAIN_LEVELS.map((level) => `
            <button type="button" class="segment-button ${current === level.value ? "active" : ""}" aria-pressed="${current === level.value}" data-pain-option="${name}" data-value="${level.value}">
              ${escapeHtml(level.label)}
            </button>
          `).join("")}
        </div>
      </div>
    `;
  }

  function renderSelect(name, meta, selected) {
    return `
      <select name="${name}">
        ${Object.entries(meta).map(([value, option]) => {
          const label = typeof option === "string" ? option : option.label;
          return `<option value="${value}" ${selected === value ? "selected" : ""}>${escapeHtml(label)}</option>`;
        }).join("")}
      </select>
    `;
  }

  function getStatusOptionsForType(type) {
    return STATUS_OPTIONS_BY_TYPE[type] || STATUS_OPTIONS_BY_TYPE.easyWalk;
  }

  function getStatusForType(type, status) {
    const options = getStatusOptionsForType(type);
    if (Object.prototype.hasOwnProperty.call(options, status)) return status;
    if (type === "rest") return "skipped";
    if (type === "recovery" && status === "short") return "completed";
    return "completed";
  }

  function getStatusLabel(status, type) {
    return getStatusOptionsForType(type)[status] || STATUS_META[status] || String(status || "");
  }

  function fatigueRangeValue(level) {
    return Math.max(1, FATIGUE_SLIDER_ORDER.indexOf(level) + 1);
  }

  function fatigueFromRange(value) {
    const index = clamp(Math.round(toNullableNumber(value) || 3), 1, FATIGUE_SLIDER_ORDER.length) - 1;
    return FATIGUE_SLIDER_ORDER[index] || "normal";
  }

  function sleepRangeValue(level) {
    return Math.max(1, SLEEP_ORDER.indexOf(level) + 1);
  }

  function sleepFromRange(value) {
    const index = clamp(Math.round(toNullableNumber(value) || 2), 1, SLEEP_ORDER.length) - 1;
    return SLEEP_ORDER[index] || "normal";
  }

  function rangeFill(value, min, max) {
    if (max <= min) return 100;
    return Math.round(((value - min) / (max - min)) * 100);
  }

  function rangeTone(kind, value) {
    const number = Math.round(toNullableNumber(value) || 0);
    if (kind === "fatigue") {
      if (number <= 1) return "risk";
      if (number === 2) return "warning";
      if (number === 3) return "steady";
      return "good";
    }
    if (kind === "sleep") {
      if (number <= 1) return "risk";
      if (number === 2) return "steady";
      return "good";
    }
    if (kind === "energy") {
      if (number <= 2) return "risk";
      if (number === 3) return "steady";
      return "good";
    }
    return "steady";
  }

  function rangeDisplayText(kind, value) {
    if (kind === "fatigue") return FATIGUE_META[fatigueFromRange(value)];
    if (kind === "sleep") return SLEEP_META[sleepFromRange(value)];
    return `${value}/5`;
  }

  function updateStatusOptions(select, type, currentStatus, previousType) {
    const nextStatus = previousType === "rest" && type !== "rest" ? "completed" : currentStatus;
    const status = getStatusForType(type, nextStatus);
    select.innerHTML = Object.entries(getStatusOptionsForType(type)).map(([value, label]) => {
      return `<option value="${value}" ${status === value ? "selected" : ""}>${escapeHtml(label)}</option>`;
    }).join("");
    select.value = status;
    select.dataset.statusType = type;
  }

  function buildMonthCalendarEntries(year, month) {
    const entries = new Map();
    const daysInMonth = new Date(year, month, 0).getDate();
    const today = todayISO();
    const monthStart = `${year}-${pad(month)}-01`;
    const monthEnd = `${year}-${pad(month)}-${pad(daysInMonth)}`;
    const virtualWorkouts = state.workouts.filter(item => item.countsTowardTraining !== false && item.calendarVisible !== false).map(item => ({ ...item }));

    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${year}-${pad(month)}-${pad(day)}`;
      const record = getWorkoutByDate(date);
      if (record) {
        entries.set(date, calendarEntryFromRecord(record));
      } else {
        const effectivePlan = getEffectivePlanForDate(date);
        if (effectivePlan?.source === "adjustment") {
          entries.set(date, calendarEntryFromPlanAdjustment(effectivePlan.envelope));
        } else if (effectivePlan?.source === "plan") {
          entries.set(date, calendarEntryFromPlanItem(effectivePlan.envelope));
        }
      }
    }

    if (monthEnd >= today) {
      const cursor = parseIsoDate(today);
      const end = parseIsoDate(monthEnd);
      while (cursor <= end) {
        const date = dateToISO(cursor);
        const record = getWorkoutByDate(date);
        if (!record) {
          const effectivePlan = getEffectivePlanForDate(date);
          if (effectivePlan) {
            virtualWorkouts.push(makeVirtualWorkoutFromEffectivePlan(date, effectivePlan));
          } else {
            const recommendation = getRecommendation(date, virtualWorkouts);
            if (date >= monthStart && !entries.has(date)) {
              const kind = date === today ? "suggestion" : "forecast";
              entries.set(date, calendarEntryFromRecommendation(date, recommendation, kind));
            }
            virtualWorkouts.push(makeVirtualWorkout(date, recommendation));
          }
        }
        cursor.setDate(cursor.getDate() + 1);
      }
    }

    return entries;
  }

  function getDisplayRecommendation(date) {
    return date > todayISO() ? getRollingRecommendation(date) : getRecommendation(date);
  }

  function getRollingRecommendation(date) {
    const today = todayISO();
    const virtualWorkouts = state.workouts.filter(item => item.countsTowardTraining !== false && item.calendarVisible !== false).map(item => ({ ...item }));
    const cursor = parseIsoDate(today);
    const target = parseIsoDate(date);
    let recommendation = getRecommendation(date, virtualWorkouts);

    while (cursor <= target) {
      const current = dateToISO(cursor);
      const record = getWorkoutByDate(current);
      if (!record) {
        const effectivePlan = getEffectivePlanForDate(current);
        if (effectivePlan) {
          virtualWorkouts.push(makeVirtualWorkoutFromEffectivePlan(current, effectivePlan));
        } else {
          const nextRecommendation = getRecommendation(current, virtualWorkouts);
          if (current === date) return nextRecommendation;
          virtualWorkouts.push(makeVirtualWorkout(current, nextRecommendation));
        }
      }
      cursor.setDate(cursor.getDate() + 1);
    }

    return recommendation;
  }

  function calendarEntryFromRecord(record) {
    const meta = TYPE_META[record.type];
    const done = isCompletedRecord(record);
    const statusLabel = getStatusLabel(record.status, record.type);
    return {
      kind: "actual",
      type: record.type,
      icon: meta.icon,
      marker: statusLabel,
      text: formatCalendarRecord(record),
      className: meta.className,
      statusClass: done ? "status-done" : `status-${record.status}`
    };
  }

  function calendarEntryFromRecommendation(date, recommendation, kind) {
    const meta = TYPE_META[recommendation.type];
    return {
      kind,
      type: recommendation.type,
      icon: meta.icon,
      marker: "建议",
      text: meta.label,
      className: meta.className
    };
  }

  function calendarEntryFromTimerSession(envelope) {
    const data = envelope.data || {};
    const type = toLegacyTrainingType(data.trainingType || data.type);
    const meta = TYPE_META[type] || TYPE_META.easyWalk;
    return {
      kind: "timer",
      type,
      icon: meta.icon,
      marker: "计时",
      text: "计时器记录",
      className: meta.className,
      statusClass: "status-fact"
    };
  }

  function calendarEntryFromPlanItem(envelope) {
    const data = envelope.data || {};
    return calendarEntryFromPlanData(data, "plan", "计划");
  }

  function calendarEntryFromPlanAdjustment(envelope) {
    return calendarEntryFromPlanData(getPlanAdjustmentEffectiveData(envelope), "adjustment", "计划");
  }

  function calendarEntryFromPlanData(data, kind, marker) {
    const type = toLegacyTrainingType(data.trainingType || data.type);
    const meta = TYPE_META[type] || TYPE_META.easyWalk;
    return {
      kind,
      type,
      icon: meta.icon,
      marker,
      text: formatCalendarPlanText(data, meta),
      className: meta.className,
      statusClass: `status-${data.status || "planned"}`
    };
  }

  function makeVirtualWorkout(date, recommendation) {
    return {
      id: `forecast-${date}`,
      date,
      type: recommendation.type,
      status: recommendation.type === "rest" ? "skipped" : "completed",
      source: "forecast",
      durationSec: recommendation.minutes == null ? null : recommendation.minutes * 60,
      fatigue: "normal",
      pain: { calf: 0, back: 0, wrist: 0, outerThigh: 0 },
      notes: ""
    };
  }

  function makeVirtualWorkoutFromEffectivePlan(date, effectivePlan) {
    const data = effectivePlan?.data || {};
    const type = toLegacyTrainingType(data.trainingType || data.type);
    const estimatedMinutes = toNullableNumber(data.estimatedMinutes ?? data.estimated_minutes) || 0;
    return {
      id: `forecast-plan-${effectivePlan?.envelope?.id || date}`,
      date,
      type,
      status: type === "rest" ? "skipped" : "completed",
      source: "forecast",
      forecastBasis: "formalPlan",
      durationSec: estimatedMinutes * 60,
      fatigue: "normal",
      pain: { calf: 0, back: 0, wrist: 0, outerThigh: 0 },
      notes: ""
    };
  }

  function renderDayFocus(date, entry) {
    const today = todayISO(), now = date === today;
    const day = parseIsoDate(date);
    const label = (day.getMonth()+1)+"月"+day.getDate()+"日 周"+"日一二三四五六"[day.getDay()];
    const actual = getWorkoutByDate(date);
    const plan = actual ? null : getEffectivePlanForDate(date)?.data;
    const routine = plan ? todayRoutine(date) : null;
    const info = routine ? scoreView.describe(routine) : null;
    const hint = entry && !actual && !plan;
    const title = actual ? recordedTitle(actual) : getPlanItemDisplayTitle(plan || {}) || entry?.text;
    const seconds = actual ? actual.durationSec : info ? info.seconds : plan?.estimatedMinutes * 60;
    const week = weekSummary(date);
    const show = info?.parts.find(part=>part.title==="主练") || info?.parts[0];
    const art = show ? scoreView.pose(show) : entry ? renderTypeIcon(entry.type,"calendar-art") : "";
    const status = actual ? getStatusLabel(actual.status,actual.type) : plan ? "已安排" : hint ? "建议" : "没有记录或安排";
    return `<section class="day-focus" aria-label="所选日期">
      <div class="progress-head"><h2>${label}</h2><button type="button" class="score-link" data-date="${date}">详情 ${scoreView.arrow}</button></div>
      <div class="focus-info"><div><b>${escapeHtml(status)}</b><h3>${escapeHtml(title || "这天还空着")}</h3>
        ${seconds>0 ? `<p>${!actual && !info?"约 ":""}${scoreView.duration(Math.round(seconds))}</p>`:""}</div>${art}</div>
      <div class="focus-actions">
        ${now && routine ? `<button type="button" class="score-cta" data-start-day>${scoreView.play}开始训练</button>
          <button type="button" class="score-link" data-routine-peek="${escapeHtml(routine.id)}" data-scheduled>看动作 ${scoreView.arrow}</button>` :
          `<button class="score-link" type="button" data-open-coach="${date}">${actual?"和教练复盘":plan?"找教练调整":"跟教练聊聊"} ↗</button>`}
      </div>
      ${date<=today ? `<button type="button" class="progress-row" data-date="${date}"><span>${actual?"查看当日记录":"记下实际情况"}
      <small>${actual?"训练详情与身体测量":"训练、休息或没练"}</small></span>${scoreView.arrow}</button>` : ""}
      <div class="focus-week"><div><small>${week.label}</small><strong>${week.count ? "训练 "+week.count+" 次"+(week.timed?" · "+scoreView.duration(week.seconds):"") : "这周暂无训练记录"}</strong></div>
      <button type="button" class="score-link" data-tab="data">进展 ${scoreView.arrow}</button></div>
    </section>`;
  }

  function renderCalendar() {
    const [year, month] = state.visibleMonth.split("-").map(Number);
    const first = new Date(year, month - 1, 1);
    const daysInMonth = new Date(year, month, 0).getDate();
    const offset = (first.getDay() + 6) % 7;
    const weekCount = Math.max(5, Math.ceil((offset + daysInMonth) / 7));
    const entries = buildMonthCalendarEntries(year, month);
    const cells = [];

    for (let i = 0; i < offset; i += 1) {
      cells.push(`<button type="button" class="ink-day empty" aria-hidden="true" tabindex="-1" disabled></button>`);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${year}-${pad(month)}-${pad(day)}`;
      const entry = entries.get(date);
      const classes = ["ink-day"];
      if (entry) classes.push(entry.className, `calendar-${entry.kind}`, entry.statusClass || "");
      if (date === todayISO()) classes.push("today");
      if (date === state.selectedDate) classes.push("selected");
      const selected = date === state.selectedDate;
      cells.push(`
        <button type="button" class="${classes.join(" ")}" data-date="${date}" aria-pressed="${selected}" ${date === todayISO() ? 'aria-current="date"' : ""}
          aria-label="${escapeHtml([date,entry?.marker,entry?.text,selected && "查看详情"].filter(Boolean).join("，"))}">
          <span>${day}</span>
          ${entry ? `<small>${escapeHtml(entry.text)}</small>` : ""}
        </button>
      `);
    }

    const trailingDays = weekCount * 7 - offset - daysInMonth;
    for (let i = 0; i < trailingDays; i += 1) {
      cells.push(`<button type="button" class="ink-day empty" aria-hidden="true" tabindex="-1" disabled></button>`);
    }

    const selected = state.selectedDate?.startsWith(state.visibleMonth) ? state.selectedDate : state.visibleMonth+"-01";
    return `
      <div class="page-head">
        <h1>${year} 年 ${month} 月</h1>
        <div class="month-switcher">
          <button type="button" data-action="month-prev" aria-label="上个月">‹</button>
          <button type="button" data-action="month-current">今天</button>
          <button type="button" data-action="month-next" aria-label="下个月">›</button>
        </div>
      </div>
      <div class="calendar-spread">
        <div class="ink-month">
          <div class="ink-days" style="--weeks:${weekCount}">
            ${["一", "二", "三", "四", "五", "六", "日"].map(d => `<b>${d}</b>`).join("")}
            ${cells.join("")}
          </div>
          <div class="ink-legend"><span>已记录</span><b>有计划</b><span>建议</span><small>选中日期后再点一次查看详情</small></div>
        </div>
        ${renderDayFocus(selected,entries.get(selected))}
      </div>
    `;
  }

  function renderSelectedSummary() {
    const date = state.selectedDate;
    const records = getWorkoutsByDate(date);
    const metric = getMetricByDate(date);
    const timerSessions = getTimerSessionsForDate(date);
    const visibleTimerSessions = timerSessions.filter((session) => (
      getTimerSessionHandling(session).action !== "logged" &&
      isTimerSessionCalendarVisible(session.data || session)
    ));
    const sections = [];
    const hasActualRecords = records.length > 0;
    const effectivePlan = getEffectivePlanForDate(date);

    if (!hasActualRecords && effectivePlan) {
      const body = effectivePlan.source === "adjustment"
        ? renderPlanAdjustmentCard(effectivePlan.envelope)
        : renderPlanItemCard(effectivePlan.envelope);
      sections.push(renderLayerSection(date === todayISO() ? "今日安排" : "训练安排", body));
    } else if (!hasActualRecords && date >= todayISO()) {
      sections.push(renderLayerSection(date === todayISO() ? "今日建议" : "未来预测", renderAdviceCard(date, date === todayISO() ? "suggestion" : "forecast")));
    }

    if (hasActualRecords) {
      sections.push(renderLayerSection("正式训练记录", records.map(renderRecordCard).join("")));
    }
    if (coach && (hasActualRecords || date >= todayISO())) {
      sections.push(renderLayerSection("身刻教练", coach.summary(date)));
    }

    if (visibleTimerSessions.length) {
      sections.push(renderLayerSection("计时器记录", visibleTimerSessions.map(renderTimerSessionCard).join("")));
    }

    if (metric) {
      sections.push(renderLayerSection("身体状态", renderMetricCard(metric)));
    }
    const morning = getMorningCheckinForDate(date);
    if (morning) sections.push(renderLayerSection("手机晨起状态", renderMorningCheckin(morning)));

    if (!sections.length) {
      return `<div class="empty-state">这一天还没有记录。</div>`;
    }

    return `<div class="detail-layer-list">${sections.join("")}</div>`;
  }

  function renderLayerSection(title, body) {
    return `
      <section class="detail-layer">
        <h3>${escapeHtml(title)}</h3>
        <div class="detail-layer-body">${body}</div>
      </section>
    `;
  }

  function renderPlanItemCard(envelope) {
    const data = envelope.data || {};
    const legacyType = toLegacyTrainingType(data.trainingType || data.type);
    const meta = TYPE_META[legacyType] || TYPE_META.easyWalk;
    const variant = getRoutineVariantLabel(data);
    const details = [
      data.estimatedMinutes ? `${data.estimatedMinutes} 分` : "",
      variant
    ].filter(Boolean).join(" · ");
    const notes = formatPublicNotes(data.notes);
    return `
      <article class="record-card plan-card">
        <div class="record-top">
          <h3>${renderTypeIcon(legacyType, "record-type-icon")}${escapeHtml(getPlanItemDisplayTitle(data) || meta.label)}</h3>
          <span class="tag">计划</span>
        </div>
        ${details ? `<p>${escapeHtml(details)}</p>` : ""}
        ${moves?.links(data.movementIds) || ""}
        ${data.goal ? `<p>${escapeHtml(data.goal)}</p>` : ""}
        ${notes ? `<p>${escapeHtml(notes)}</p>` : ""}
        ${canExecuteCachedRoutine(data.routineId) ? `
          <div class="button-row compact-actions">
            <button type="button" data-action="open-timer-plan" data-plan-id="${escapeHtml(data.id)}">打开计时器</button>
          </div>
        ` : ""}
      </article>
    `;
  }

  function renderPlanAdjustmentCard(envelope) {
    const data = envelope.data || {};
    const planData = getPlanAdjustmentEffectiveData(envelope);
    const legacyType = toLegacyTrainingType(planData.trainingType || planData.type);
    const meta = TYPE_META[legacyType] || TYPE_META.easyWalk;
    const variant = getRoutineVariantLabel(planData);
    const details = [
      planData.estimatedMinutes ? `${planData.estimatedMinutes} 分` : "",
      variant
    ].filter(Boolean).join(" · ");
    const notes = formatPublicNotes(planData.notes);
    return `
      <article class="record-card plan-card adjustment-card">
        <div class="record-top">
          <h3>${renderTypeIcon(legacyType, "record-type-icon")}${escapeHtml(getPlanItemDisplayTitle(planData) || meta.label)}</h3>
          <span class="tag">计划</span>
        </div>
        ${details ? `<p>${escapeHtml(details)}</p>` : ""}
        ${moves?.links(planData.movementIds) || ""}
        ${planData.goal ? `<p>${escapeHtml(planData.goal)}</p>` : ""}
        ${notes ? `<p>${escapeHtml(notes)}</p>` : ""}
        ${canExecuteCachedRoutine(planData.routineId) ? `
          <div class="button-row compact-actions">
            <button type="button" data-action="open-timer-adjustment" data-adjustment-id="${escapeHtml(data.id)}">打开计时器</button>
          </div>
        ` : ""}
      </article>
    `;
  }

  function renderTimerSessionCard(envelope) {
    const data = envelope.data || {};
    const timerMeta = getTimerTypeMeta(data.trainingType);
    const legacyType = timerMeta.legacyType;
    const handling = getTimerSessionHandling(envelope);
    const variant = getRoutineVariantLabel(data);
    const notes = formatPublicNotes(data.notes);
    const details = [
      data.startedAt ? `开始 ${formatLocalDateTime(data.startedAt)}` : "",
      data.actualSeconds ? formatDuration(data.actualSeconds) : "",
      variant,
      data.completion ? getTimerCompletionLabel(data.completion) : ""
    ].filter(Boolean).join(" · ");
    return `
      <article class="record-card timer-card timer-${handling.action}">
        <div class="record-top">
          <h3>${renderTypeIcon(legacyType, "record-type-icon")}${escapeHtml(timerMeta.label)} · ${escapeHtml(getTimerSessionTitle(data))}</h3>
          <span class="tag">${escapeHtml(handling.label)}</span>
        </div>
        ${details ? `<p>${escapeHtml(details)}</p>` : ""}
        ${notes ? `<p>${escapeHtml(notes)}</p>` : ""}
        ${renderTimerSessionActions(envelope)}
      </article>
    `;
  }

  function renderMetricCard(metric) {
    const painSummary = formatPainSummary(metric.pain);
    const measureSummary = formatBodyMeasureSummary(metric);
    const measurementOnly = isMeasurementOnlyRecord(metric.bodyMetricId);
    return `
      <div class="record-card">
        <div class="record-top">
          <h3>${measurementOnly ? "身体测量" : "晨起状态"}</h3>
          <span class="tag">${escapeHtml(formatMetricTag(metric))}</span>
        </div>
        ${!measurementOnly ? `<p>疲劳 ${FATIGUE_META[metric.fatigue] || "未记录"}，昨晚睡眠 ${SLEEP_META[metric.sleepQuality] || "未记录"}，今日精力 ${metric.energy == null ? "未记录" : `${metric.energy}/5`}。</p>` : ""}
        ${measureSummary ? `<p>${escapeHtml(measureSummary)}</p>` : ""}
        ${!measurementOnly ? `<p>不适：${escapeHtml(painSummary || (Object.values(metric.pain || {}).every(value => value != null) ? "无" : "未记录"))}。</p>` : ""}
        ${metric.notes ? `<p>${escapeHtml(metric.notes)}</p>` : ""}
      </div>
    `;
  }

  function getMorningCheckinForDate(date) {
    return (state.records.status_checkins || []).filter(item => !item.deletedAt && item.data?.date === date && item.data.kind === "morning")
      .sort((a, b) => String(b.data.observedAt).localeCompare(String(a.data.observedAt)))[0]?.data || null;
  }

  function renderMorningCheckin(data) {
    const labels = { neck_shoulder: "颈肩", wrist: "手腕", lower_back: "腰背", hip_glute: "髋臀", thigh_knee: "大腿/膝", calf_ankle: "小腿/踝", other: "其他" };
    const pain = Array.isArray(data.pain) ? (data.pain.length ? data.pain.map(item => `${labels[item.region] || "其他"} ${item.severity}/5`).join("、") : "无") : "未记录";
    const scale = key => data[key] == null ? "未记录" : `${data[key]}/5`;
    return `<article class="record-card"><h3>晨起状态（只读）</h3>
      <p>睡眠时长 ${escapeHtml(data.sleepDurationMinutes == null ? "未记录" : `${data.sleepDurationMinutes} 分钟`)}，深睡 ${escapeHtml(data.deepSleepMinutes == null ? "未记录" : `${data.deepSleepMinutes} 分钟`)}。</p>
      <p>睡眠感受 ${escapeHtml(scale("sleepQuality"))}，精力 ${escapeHtml(scale("energy"))}，疲劳 ${escapeHtml(scale("fatigue"))}。</p>
      <p>不适：${escapeHtml(pain)}</p>${data.note ? `<p>${escapeHtml(data.note)}</p>` : ""}</article>`;
  }

  function renderTimerSessionsPage() {
    const sessions = getFilteredTimerSessions();
    const selected = getSelectedTimerSession(sessions);
    return `
      <section class="content-page records-log-page">
        ${renderPageHead("计时记录")}
        ${renderTimerStats()}
        <div class="timer-workspace">
          <section class="panel timer-list-panel">
            <div class="panel-header timer-panel-header">
              <div>
                <h2 class="panel-title">最近计时</h2>
                <p class="panel-subtitle">来自计时器的执行事实，需要时带入正式训练记录</p>
              </div>
              ${renderTimerFilters()}
            </div>
            <div class="panel-body">${renderTimerSessionList(sessions)}</div>
          </section>
          <section class="panel timer-detail-panel">
            <div class="panel-header">
              <div>
                <h2 class="panel-title">计时详情</h2>
                <p class="panel-subtitle">只读计时事实，不在这里直接生成训练日志</p>
              </div>
            </div>
            <div class="panel-body">${renderTimerSessionDetail(selected)}</div>
          </section>
        </div>
      </section>
    `;
  }

  function renderTimerStats() {
    const sessions = getAllTimerSessions();
    const today = todayISO();
    const todayDraftable = sessions.filter((item) => item.data?.date === today && getTimerSessionHandling(item).action === "draftable").length;
    const recent7 = sessions.filter((item) => dateWithinDays(item.data?.date, today, 7)).length;
    const logged = sessions.filter((item) => getTimerSessionHandling(item).action === "logged").length;
    const short = sessions.filter((item) => isShortTimerSession(item.data)).length;
    return `
      <div class="timer-stat-grid">
        <div class="metric"><strong>${todayDraftable}</strong><span>今日可补</span></div>
        <div class="metric"><strong>${recent7}</strong><span>最近 7 天</span></div>
        <div class="metric"><strong>${logged}</strong><span>已成记录</span></div>
        <div class="metric"><strong>${short}</strong><span>过短/测试</span></div>
      </div>
    `;
  }

  function renderTimerFilters() {
    const filters = state.timerFilters;
    const typeOptions = getTimerTypeOptions();
    const statusFilter = normalizeTimerStatusFilter(filters.status);
    const statusOptions = [
      ["all", "全部"],
      ["draftable", "可补训练"],
      ["logged", "已成记录"],
      ["support", "辅助事实"],
      ["short", "过短/测试"],
      ["fact", "计时事实"]
    ];
    return `
      <div class="timer-filters">
        <label>
          <span>日期</span>
          <input type="date" data-timer-filter="date" value="${escapeHtml(filters.date || "")}">
        </label>
        <label>
          <span>类型</span>
          <select data-timer-filter="type">
            ${typeOptions.map(([value, label]) => `<option value="${escapeHtml(value)}" ${filters.type === value ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>状态</span>
          <select data-timer-filter="status">
            ${statusOptions.map(([value, label]) => `<option value="${escapeHtml(value)}" ${statusFilter === value ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
          </select>
        </label>
      </div>
    `;
  }

  function renderTimerSessionList(sessions) {
    if (!sessions.length) {
      return `<div class="empty-state">没有符合条件的运动记录。</div>`;
    }
    return `
      <div class="timer-table">
        <div class="timer-table-head">
          <span>日期</span>
          <span>开始</span>
          <span>类型</span>
          <span>流程</span>
          <span>时长</span>
          <span>完成</span>
          <span>状态</span>
          <span>操作</span>
        </div>
        ${sessions.map(renderTimerSessionRow).join("")}
      </div>
    `;
  }

  function renderTimerSessionRow(envelope) {
    const data = envelope.data || {};
    const typeMeta = getTimerTypeMeta(data.trainingType);
    const handling = getTimerSessionHandling(envelope);
    const selected = state.timerFilters.selectedSessionId === data.id;
    const canDraft = handling.action === "draftable";
    return `
      <article class="timer-table-row ${selected ? "selected" : ""}" data-session-id="${escapeHtml(data.id)}">
        <button type="button" class="timer-row-main" data-action="select-timer-session" data-session-id="${escapeHtml(data.id)}">
          <span>${escapeHtml(data.date)}</span>
          <span>${escapeHtml(formatTimeOnly(data.startedAt))}</span>
          <span>${escapeHtml(typeMeta.label)}</span>
          <span>${escapeHtml(getTimerSessionTitle(data))}</span>
          <span>${escapeHtml(formatDuration(data.actualSeconds) || "-")}</span>
          <span>${escapeHtml(getTimerCompletionLabel(data.completion))}</span>
          <span><i class="timer-status-dot status-${handling.action}"></i>${escapeHtml(handling.label)}</span>
        </button>
        <div class="timer-row-actions">
          ${canDraft ? `<button type="button" data-action="draft-timer-session-training" data-session-id="${escapeHtml(data.id)}">补训练</button>` : ""}
        </div>
      </article>
    `;
  }

  function renderTimerSessionDetail(envelope) {
    if (!envelope) {
      return `<div class="empty-state">选择一条运动记录查看详情。</div>`;
    }
    const data = envelope.data || {};
    const typeMeta = getTimerTypeMeta(data.trainingType);
    const handling = getTimerSessionHandling(envelope);
    const variant = getRoutineVariantLabel(data);
    const notes = formatPublicNotes(data.notes);
    const details = [
      ["日期", data.date],
      ["开始时间", formatLocalDateTime(data.startedAt)],
      ["结束时间", data.endedAt ? formatLocalDateTime(data.endedAt) : "-"],
      ["类型", typeMeta.label],
      ["流程", getTimerSessionTitle(data)],
      variant ? ["版本", variant] : null,
      ["实际时长", formatDuration(data.actualSeconds) || "-"],
      ["完成状态", getTimerCompletionLabel(data.completion)],
      ["记录状态", handling.label]
    ].filter(Boolean);
    return `
      <div class="timer-detail">
        <div class="timer-detail-title">
          <h3>${escapeHtml(typeMeta.label)} · ${escapeHtml(getTimerSessionTitle(data))}</h3>
          <span class="tag">${escapeHtml(handling.label)}</span>
        </div>
        <dl class="timer-detail-grid">
          ${details.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}
        </dl>
        ${notes ? `<p class="timer-note">${escapeHtml(notes)}</p>` : ""}
        ${renderTimerSessionActions(envelope)}
      </div>
    `;
  }

  function renderTimerSessionActions(envelope) {
    const data = envelope.data || {};
    const handling = getTimerSessionHandling(envelope);
    if (handling.action === "logged") {
      return `<p class="timer-note">这条计时已经进入正式训练记录，详情以训练记录为准。</p>`;
    }
    const canDraft = handling.action === "draftable";
    return `
      ${canDraft ? `
        <div class="button-row timer-action-row">
          <button type="button" class="primary" data-action="draft-timer-session-training" data-session-id="${escapeHtml(data.id)}">带入补训练</button>
        </div>
      ` : `<p class="timer-note">这条记录只作为计时事实保留；热身、拉伸、过短测试不单独生成正式训练。</p>`}
    `;
  }

  function renderDataPanel() {
    const snapshotSize = JSON.stringify({
      records: state.records
    }).length;
    return `
      <div class="local-data-panel">
        <div class="data-grid local-data-summary">
          <div class="metric"><strong>${state.workouts.length}</strong><span>训练记录</span></div>
          <div class="metric"><strong>${state.bodyMetrics.length}</strong><span>身体记录</span></div>
          <div class="metric"><strong>${Math.ceil(snapshotSize / 1024)}</strong><span>KB 本地数据</span></div>
        </div>
          <div class="button-row settings-actions local-data-actions">
            <button type="button" class="primary" data-action="export">保存备份</button>
            <label class="file-button">
              从备份恢复
              <input type="file" accept="application/json,.json" data-action="import">
            </label>
          </div>
      </div>
    `;
  }

  function getRoutineTemplateLifecycle(envelope) {
    if (envelope?.deletedAt) return "deleted";
    return normalizeRoutineTemplateLifecycle(envelope?.data?.lifecycle || envelope?.data?.status);
  }

  function getRoutineTemplateLifecycleMeta(lifecycle) {
    if (lifecycle === "archived") return { label: "已停用", className: "archived" };
    if (lifecycle === "deleted") return { label: "已删除", className: "deleted" };
    return { label: "现行", className: "active" };
  }

  function getRoutineLibraryEntries() {
    const order = { published: 0, draft: 1, archived: 2 };
    return (state.records.routine_templates || [])
      .filter((item) => !item.deletedAt && !item.data?.deletedAt)
      .sort((left, right) => {
      const lifecycleOrder = (order[getRoutineTemplateLifecycle(left)] ?? 3) - (order[getRoutineTemplateLifecycle(right)] ?? 3);
      if (lifecycleOrder) return lifecycleOrder;
      return getPlanItemDisplayTitle(left.data || {}).localeCompare(getPlanItemDisplayTitle(right.data || {}), "zh-Hans-CN");
    });
  }

  function getRoutineSceneLabel(value) {
    return ({ home: "居家", walk: "健走", recovery: "恢复", travel: "外出" })[value] || "其他";
  }

  function getRoutineLibraryGroups(entries) {
    const sceneOrder = ["home", "walk", "recovery", "travel"];
    const groups = new Map();
    entries.forEach((envelope) => {
      const data = envelope.data || {};
      const scene = normalizeRoutineScene(data.scene, data.trainingType || data.type, getPlanItemDisplayTitle(data), data.routineId || data.id);
      if (!groups.has(scene)) groups.set(scene, { scene, entries: [] });
      groups.get(scene).entries.push(envelope);
    });
    return Array.from(groups.values()).sort((left, right) => {
      return (sceneOrder.indexOf(left.scene) + 1 || sceneOrder.length + 1) - (sceneOrder.indexOf(right.scene) + 1 || sceneOrder.length + 1);
    });
  }

  function getRoutineLibraryTitle(data, peers) {
    const title = getPlanItemDisplayTitle(data) || "未命名方案";
    const variant = getRoutineVariantLabel(data);
    if (variant) return `${title} · ${variant}`;
    const sameTitleCount = peers.filter((item) => getPlanItemDisplayTitle(item.data || {}) === title).length;
    if (sameTitleCount < 2) return title;
    const minutes = toNullableNumber(data.estimatedMinutes);
    if (minutes && minutes <= 8) return `${title} · 简版`;
    if (minutes && minutes >= 11) return `${title} · 完整版`;
    return `${title} · ${minutes ? `${minutes} 分钟版` : "不同版本"}`;
  }

  function renderRoutineLibraryRow(envelope, peers = []) {
    const data = envelope.data || {};
    const lifecycle = getRoutineTemplateLifecycle(envelope);
    const meta = getRoutineTemplateLifecycleMeta(lifecycle);
    const type = getTimerTypeMeta(inferRoutineTrainingType(data.trainingType || data.type, getPlanItemDisplayTitle(data), data.routineId || data.id)).label;
    const title = getRoutineLibraryTitle(data, peers);
    const minutes = toNullableNumber(data.estimatedMinutes);
    const visibility = data.timerVisible === false || lifecycle !== "published" ? "不显示在计时器" : "计时器可用";
    return `
      <div class="routine-library-row is-${meta.className}">
        <div class="routine-library-main">
          <div class="routine-library-title"><strong>${escapeHtml(title)}</strong><span class="routine-lifecycle-tag ${meta.className}">${meta.label}</span></div>
          <span>${escapeHtml(type)}${minutes ? ` · ${minutes} 分` : ""} · ${visibility}</span>
          ${moves?.steps(data.steps) || ""}
        </div>
        <div class="routine-library-actions">
          ${lifecycle === "published" && data.timerVisible ? `<button type="button" data-coach-routine="${escapeHtml(envelope.id)}">请教练调整</button>` : ""}
          ${lifecycle === "published" ? `<button type="button" data-action="archive-routine-template" data-routine-id="${escapeHtml(envelope.id)}">停用</button>` : ""}
          ${lifecycle === "archived" ? `<button type="button" data-action="activate-routine-template" data-routine-id="${escapeHtml(envelope.id)}">启用</button>` : ""}
          ${lifecycle !== "deleted" ? `<button type="button" class="danger subtle-danger" data-action="delete-routine-template" data-routine-id="${escapeHtml(envelope.id)}">删除</button>` : ""}
        </div>
      </div>
    `;
  }

  function renderRoutineLibrary() {
    const entries = getRoutineLibraryEntries();
    if (!entries.length) return `<section><h2>方案库</h2><p>还没有训练方案。同步已有方案后，可以请教练调整动作。</p></section>`;
    const counts = entries.reduce((result, item) => {
      result[getRoutineTemplateLifecycle(item)] += 1;
      return result;
    }, { published: 0, draft: 0, archived: 0 });
    return `
      <section class="routine-library" aria-label="方案库">
        <div class="settings-subsection-head">
          <div>
            <strong>方案库</strong>
            <span>停用后保留历史记录。</span>
          </div>
          <div class="routine-library-counts">
            <span>现行 ${counts.published}</span>
            <span>已停用 ${counts.archived}</span>
          </div>
        </div>
        <div class="routine-library-groups">
          ${getRoutineLibraryGroups(entries).map((group) => `
            <section class="routine-library-group">
              <div class="routine-library-group-head"><strong>${getRoutineSceneLabel(group.scene)}</strong><span>${group.entries.length} 项</span></div>
              <div class="routine-library-list">${group.entries.map((entry) => renderRoutineLibraryRow(entry, group.entries)).join("")}</div>
            </section>
          `).join("")}
        </div>
      </section>
    `;
  }

  function renderRecordList(records, className = "") {
    if (!records.length) {
      return `<div class="empty-state">暂无记录。</div>`;
    }
    return `<div class="record-list ${className}">${records.map(renderRecordCard).join("")}</div>`;
  }

  function renderWeeklyRecordTimeline(records) {
    const weeks = groupRecordsByWeek(records);
    return `
      <div class="records-timeline">
        ${weeks.map((week) => `
          <section class="week-group">
            <div class="week-head">
              <h2>${escapeHtml(week.label)}</h2>
              <span>${week.records.length} 条</span>
            </div>
            <div class="record-list timeline-record-list">
              ${week.records.map(renderRecordCard).join("")}
            </div>
          </section>
        `).join("")}
      </div>
    `;
  }

  function groupRecordsByWeek(records) {
    const map = new Map();
    records.forEach((record) => {
      const weekStart = getWeekStartISO(record.date);
      if (!map.has(weekStart)) {
        map.set(weekStart, {
          start: weekStart,
          label: formatWeekLabel(weekStart),
          records: []
        });
      }
      map.get(weekStart).records.push(record);
    });
    return Array.from(map.values()).sort((a, b) => b.start.localeCompare(a.start));
  }

  function getWeekStartISO(date) {
    const parsed = parseIsoDate(date);
    const offset = (parsed.getDay() + 6) % 7;
    parsed.setDate(parsed.getDate() - offset);
    return dateToISO(parsed);
  }

  function formatWeekLabel(weekStart) {
    const start = parseIsoDate(weekStart);
    const end = parseIsoDate(weekStart);
    end.setDate(end.getDate() + 6);
    return `${dateToISO(start).replace(/-/g, "/")} - ${formatShortDate(dateToISO(end))}`;
  }

  function renderRecordCard(record) {
    const meta = TYPE_META[record.type];
    const notes = formatPublicNotes(record.notes);
    const details = [
      record.durationSec ? formatDuration(record.durationSec) : "",
      record.distanceKm ? `${formatNumber(record.distanceKm, 2)} km` : "",
      record.avgHeartRate ? `均心 ${record.avgHeartRate}` : "",
      record.subjectiveResult || "",
      record.perceivedEffort != null ? `体感强度 ${record.perceivedEffort}/10` : "",
      getPace(record) ? `配速 ${getPace(record)}` : ""
    ].filter(Boolean).join(" · ");

    return `
      <article class="record-card">
        <div class="record-top">
          <h3>${renderTypeIcon(record.type, "record-type-icon")}${record.date} ${escapeHtml(meta.label)}</h3>
          <span class="tag">${escapeHtml(getStatusLabel(record.status, record.type))}</span>
        </div>
        <p>${escapeHtml(details || "无运动数据")}</p>
        ${notes ? `<p>${escapeHtml(notes)}</p>` : ""}
      </article>
    `;
  }

  function formatPainSummary(pain) {
    const labels = {
      calf: "小腿",
      back: "腰背",
      wrist: "手腕",
      outerThigh: "大腿外侧"
    };
    return Object.entries(labels).map(([key, label]) => {
      const level = clampPain(pain && pain[key]);
      if (!level) return "";
      const meta = PAIN_LEVELS.find((item) => item.value === level);
      return `${label}${meta ? meta.label : level}`;
    }).filter(Boolean).join("、");
  }

  function formatMetricTag(metric) {
    if (metric.weightKg !== null && metric.weightKg !== undefined) return `${formatNumber(metric.weightKg, 1)} kg`;
    if (metric.waistCm !== null && metric.waistCm !== undefined) return `${formatNumber(metric.waistCm, 1)} cm`;
    if (metric.bodyFatPct !== null && metric.bodyFatPct !== undefined) return `${formatNumber(metric.bodyFatPct, 1)}%`;
    if (metric.muscleKg !== null && metric.muscleKg !== undefined) return `${formatNumber(metric.muscleKg, 1)} kg`;
    return FATIGUE_META[metric.fatigue] || "未记录";
  }

  function formatBodyMeasureSummary(metric) {
    return [
      metric.weightKg !== null && metric.weightKg !== undefined ? `体重 ${formatNumber(metric.weightKg, 1)} kg` : "",
      metric.waistCm !== null && metric.waistCm !== undefined ? `腰围 ${formatNumber(metric.waistCm, 1)} cm` : "",
      metric.bodyFatPct !== null && metric.bodyFatPct !== undefined ? `体脂率 ${formatNumber(metric.bodyFatPct, 1)}%` : "",
      metric.muscleKg !== null && metric.muscleKg !== undefined ? `肌肉量 ${formatNumber(metric.muscleKg, 1)} kg` : ""
    ].filter(Boolean).join("，");
  }

  function formatCalendarRecord(record) {
    const meta = TYPE_META[record.type];
    if (record.status === "skipped") return meta.label;
    if (record.status === "stretchOnly") return "只拉伸";
    if (record.distanceKm) return `${meta.label} ${formatNumber(record.distanceKm, 1)}km`;
    if (record.durationSec) return `${meta.label} ${Math.round(record.durationSec / 60)}分`;
    return meta.label;
  }

  function formatCalendarPlanText(data, meta) {
    const title = getPlanItemDisplayTitle(data) || meta.label;
    const minutes = toNullableNumber(data.estimatedMinutes ?? data.estimated_minutes);
    return minutes ? `${title} ${Math.round(minutes)}分` : title;
  }

  function isCompletedRecord(record) {
    return record.type === "rest" || record.status === "completed" || record.status === "short" || record.status === "stretchOnly";
  }

  function renderSyncPanel() {
    const config = state.syncConfig || {};
    const dirtyCount = getDirtySharedRecords().length;
    const totalCount = getAllSharedRecords().length;
    const conflictCount = getConflictRecords().length;
    const lastSyncAt = config.lastSyncAt ? formatLocalDateTime(config.lastSyncAt) : "未连接";
    const apiBase = config.apiBase || "";
    const timerUrl = config.timerUrl || DEFAULT_TIMER_URL;
    const token = config.token || "";
    const timerToken = config.timerToken || "";
    const configProfileId = config.configProfileId || "";
    const status = state.syncStatus.busy ? "云端读写中..." : state.syncStatus.lastResult || "未连接";
    const error = state.syncStatus.lastError;
    const retryText = state.syncStatus.retryAt ? `，下次自动重试 ${formatLocalDateTime(state.syncStatus.retryAt)}` : "";
    return `
      <form class="sync-form" id="sync-config-form">
        <section class="settings-block sync-config-block">
          <div class="settings-block-head">
            <strong>连接配置</strong>
            <span>仅首次连接或更换服务时修改。</span>
          </div>
          <div class="settings-block-content">
            <div class="settings-form-grid">
            <label>
              <span>API 地址</span>
              <input type="url" name="apiBase" placeholder="https://api.shenk.top/api" value="${escapeHtml(apiBase)}">
            </label>
            <label>
              <span>计时器地址</span>
              <input type="url" name="timerUrl" placeholder="${DEFAULT_TIMER_URL}" value="${escapeHtml(timerUrl)}">
            </label>
            <label>
              <span>身刻访问密钥</span>
              <input type="password" name="token" autocomplete="off" placeholder="连接身刻云端的密钥" value="${escapeHtml(token)}">
            </label>
            <label>
              <span>计时器访问密钥</span>
              <input type="password" name="timerToken" autocomplete="off" placeholder="仅在本机保存" value="${escapeHtml(timerToken)}">
            </label>
            </div>
            <div class="button-row settings-actions">
              <button type="submit" class="primary">保存配置</button>
              <button type="button" data-action="sync-health">测试连接</button>
            </div>
          </div>
        </section>

        <section class="settings-block sync-status-block">
          <div class="settings-block-head">
            <strong>同步状态</strong>
            ${!token ? "<span>连接后自动同步</span>" : ""}
          </div>
          ${token || totalCount || dirtyCount || conflictCount ? `<div class="data-grid sync-metrics">
            <div class="metric"><strong>${dirtyCount}</strong><span>待写入云端</span></div>
            <div class="metric"><strong>${totalCount}</strong><span>共享记录</span></div>
            <div class="metric"><strong>${conflictCount}</strong><span>冲突</span></div>
            <div class="metric"><strong>${escapeHtml(lastSyncAt)}</strong><span>最近云端读写</span></div>
          </div>` : `<p class="panel-subtitle">首次使用可填写连接信息，或使用已有设备生成的迁移码。</p>`}
          <div class="button-row settings-actions">
            <button type="button" class="primary" data-action="sync-now">云端同步</button>
          </div>
          <details class="sync-advanced">
            <summary>手动同步</summary>
            <div class="button-row settings-actions secondary-actions">
              <button type="button" data-action="sync-pull">只读取云端</button>
              <button type="button" data-action="sync-push">只写入云端</button>
            </div>
          </details>
          ${conflictCount ? `
            <div class="button-row settings-actions conflict-actions">
            <button type="button" data-action="resolve-conflicts-cloud">使用云端</button>
            <button type="button" data-action="resolve-conflicts-local">使用本地覆盖</button>
            </div>
          ` : ""}
          <p class="sync-status ${error ? "sync-error" : ""}">${escapeHtml(`${error || status}${retryText}`)}</p>
        </section>

        <section class="settings-block sync-transfer sync-profile-block">
          <div class="settings-block-head">
            <strong>多端配置</strong>
            <span>用一段迁移码连接新浏览器</span>
          </div>
          <p>旧浏览器生成迁移码；新浏览器粘贴后即可读取配置。云端只保存加密数据和迁移码哈希，不保存明文密钥。</p>
          <label class="sync-transfer-code">
            <span>迁移码</span>
            <input type="text" data-sync-transfer-code autocomplete="off" spellcheck="false" placeholder="在旧浏览器生成，或粘贴已有迁移码" value="${escapeHtml(configProfileId ? state.syncConfig.profileAccessKey || "" : "")}">
          </label>
          <div class="sync-migration-actions">
            <div class="sync-migration-action">
              <span>旧浏览器</span>
              <button type="button" class="primary" data-action="save-sync-profile">生成迁移码</button>
            </div>
            <div class="sync-migration-action">
              <span>新浏览器</span>
              <button type="button" data-action="load-sync-profile">读取迁移码</button>
            </div>
          </div>
          <p class="sync-transfer-note">迁移码等同于新设备的钥匙，请只粘贴到自己的浏览器。</p>
        </section>
      </form>
    `;
  }

  function canLeaveTimer() {
    const phase = app.querySelector("[data-timer-frame]")?.dataset?.phase;
    return !["running", "paused"].includes(phase) || window.confirm("离开会结束本次计时，已练的时间会保留。现在结束吗？");
  }

  function bindNavigation(root) {
    root.querySelectorAll("[data-chat-toggle]").forEach(button => button.addEventListener("click", () => {
      if (state.coachOpen) coach.close();
      else coach.openConversation();
    }));
    root.querySelectorAll("[data-tab]").forEach((button) => {
      button.addEventListener("click", () => {
        if (!["plan","timer"].includes(button.dataset.tab) && !canLeaveTimer()) return;
        state.coachDetails = button.dataset.tab === "plan";
        state.coachOpen = state.coachDetails || (!!desktop?.matches && state.coachOpen);
        state.coachFocus = false;
        if (!state.coachDetails || !app.querySelector("[data-timer-frame]")) state.activeTab = button.dataset.tab;
        if (state.activeTab === "data") state.dataView = "summary";
        if (button.dataset.tab === "timer" && !app.querySelector("[data-timer-frame]")) state.timerFrameUrl = "";
        if (state.activeTab === "settings" && !SETTINGS_SECTION_META[state.settingsSection]) state.settingsSection = "cloud";
        state.detailOpen = false;
        state.editMode = false;
        clearEditorDrafts();
        state.message = "";
        if (["today", "calendar", "records", "data"].includes(state.activeTab)) schedulePassiveCloudRefresh(200);
        render();
        const target = "#main-content";
        app.querySelector(target)?.focus({ preventScroll: true });
        window.scrollTo?.(0, 0);
      });
    });
  }

  function bindEvents() {
    coach?.bind();
    app.querySelectorAll("[data-prev-week]").forEach(button=>button.addEventListener("click",()=>{
      state.previousWeek = button.dataset.prevWeek === "true";
      state.weekRecords = false;
      render();
      app.querySelector('[data-prev-week][aria-pressed=true]')?.focus({preventScroll:true});
    }));
    app.querySelector("[data-week-records]")?.addEventListener("click",()=>{
      state.weekRecords = !state.weekRecords;
      render();
      app.querySelector("[data-week-records]")?.focus({preventScroll:true});
    });
    app.querySelectorAll("[data-trend]").forEach(b=>b.addEventListener("click",()=>{
      state.dataView = "trends";
      render();
      const main = app.querySelector("#main-content");
      if (main) main.scrollTop = 0;
      main?.focus({preventScroll:true});
    }));
    app.querySelector("[data-add-progress]")?.addEventListener("click",()=>{
      state.activeTab = "plan";
      state.coachDetails = state.coachOpen = true;
      render();
      const editor = app.querySelector('.plan-page [data-record-note="milestone"]');
      if (!editor) return;
      editor.closest("details").open = true;
      editor.querySelector("textarea").focus();
    });
    app.querySelectorAll("[data-today-metric]").forEach(button => button.addEventListener("click", () => {
      state.todayMetric = button.dataset.todayMetric;
      render();
      app.querySelector(`[data-today-metric="${state.todayMetric}"]`)?.focus();
    }));
    app.querySelectorAll("[data-today-edit]").forEach(button => button.addEventListener("click", () => {
      const section = button.dataset.todayEdit;
      openDateDrawer(todayISO());
      detailReturnAction = section;
      if (section === "training" && getWorkoutByDate(todayISO())) return;
      enableSelectedEditorSection(section);
      const form = app.querySelector(`#${section === "status" ? "status" : "training"}-form`);
      const field = button.dataset.measureKey || (section === "status" ? "energy" : "durationMin");
      (form?.elements.namedItem(field) || form?.querySelector('input:not([type="hidden"])'))?.focus();
    }));
    bindNavigation(app);

    app.querySelectorAll("[data-settings-section]").forEach((button) => {
      button.addEventListener("click", () => {
        state.settingsSection = SETTINGS_SECTION_META[button.dataset.settingsSection] ? button.dataset.settingsSection : "cloud";
        render();
      });
    });

    app.querySelectorAll("[data-action='export']").forEach((button) => {
      button.addEventListener("click", exportJson);
    });

    app.querySelectorAll("[data-action='import']").forEach((input) => {
      input.addEventListener("change", importJson);
    });

    const syncForm = app.querySelector("#sync-config-form");
    if (syncForm) {
      syncForm.addEventListener("submit", handleSyncConfigSubmit);
    }

    app.querySelectorAll("[data-scene]").forEach(button => button.addEventListener("click", () => {
      state.scene = button.dataset.scene;
      render();
      app.querySelector('[data-scene="'+state.scene+'"]')?.focus({preventScroll:true});
    }));
    app.querySelectorAll("[data-routine-peek]").forEach(button => button.addEventListener("click", () => {
      const id = button.dataset.routinePeek, date = todayISO();
      const selected = findSharedRecord("routine_templates", id);
      if (!selected || !canExecuteCachedRoutine(id)) return;
      const scheduled = button.hasAttribute("data-scheduled");
      const signature = () => JSON.stringify([findSharedRecord("routine_templates", id)?.data,
        scheduled && getEffectivePlanForDate(todayISO())?.data]);
      const before = signature();
      scoreView.preview(selected.data, button, () => {
        if (date !== todayISO() || before !== signature() || !canExecuteCachedRoutine(id) ||
            scheduled && todayRoutine(date)?.id !== id) {
          state.message = "安排已变动，请重新查看方案。";
          render();
          return;
        }
        openTimerUrl(scheduled ? getEffectivePlanForDate(date).data : {routineId:id});
      }, () => coach.open(date,id));
    }));
    app.querySelector("[data-start-day]")?.addEventListener("click", () => {
      const plan = getEffectivePlanForDate(todayISO())?.data;
      if (plan?.routineId && !getWorkoutByDate(todayISO())) openTimerUrl(plan);
    });
    app.querySelector("[data-start-timer]")?.addEventListener("click", () => openTimerUrl({}));

    const timerFrame = app.querySelector("[data-timer-frame]");
    if (timerFrame) {
      app.querySelector("[data-close-timer]")?.addEventListener("click", () => {
        if (!canLeaveTimer()) return;
        state.timerFrameUrl = "";
        state.coachOpen = !!desktop?.matches && state.coachOpen;
        state.coachFocus = false;
        render();
      });
      app.querySelector("[data-timer-expand]")?.addEventListener("click", () => {
        if (state.coachOpen) coach.close();
        else coach.openConversation();
      });
      const sendConfig = () => sendTimerConfigToFrame(timerFrame);
      timerFrame.addEventListener("load", sendConfig);
      [50, 250, 900, 1800].forEach((delay) => window.setTimeout(() => {
        if (timerFrame.isConnected) sendConfig();
      }, delay));
    }

    app.querySelectorAll("[data-action='sync-health']").forEach((button) => {
      button.addEventListener("click", testSyncConnection);
    });

    app.querySelectorAll("[data-action='sync-pull']").forEach((button) => {
      button.addEventListener("click", pullCloudRecords);
    });

    app.querySelectorAll("[data-action='sync-push']").forEach((button) => {
      button.addEventListener("click", pushDirtyRecords);
    });

    app.querySelectorAll("[data-action='sync-now']").forEach((button) => {
      button.addEventListener("click", syncNow);
    });

    app.querySelectorAll("[data-action='save-sync-profile']").forEach((button) => {
      button.addEventListener("click", saveEncryptedSyncProfile);
    });

    app.querySelectorAll("[data-action='load-sync-profile']").forEach((button) => {
      button.addEventListener("click", loadEncryptedSyncProfile);
    });

    app.querySelectorAll("[data-action='create-mcp-pairing']").forEach((button) => {
      button.addEventListener("click", requestMcpPairingCode);
    });

    app.querySelectorAll("[data-action='copy-mcp-url']").forEach((button) => {
      button.addEventListener("click", () => copyTextWithFallback(getMcpServerUrl(), "MCP 地址已复制"));
    });

    app.querySelectorAll("[data-action='copy-mcp-pairing']").forEach((button) => {
      button.addEventListener("click", () => copyTextWithFallback(state.mcpPairing?.code || "", "配对码已复制"));
    });

    app.querySelectorAll("[data-timer-filter]").forEach((input) => {
      input.addEventListener("change", () => {
        state.timerFilters[input.dataset.timerFilter] = input.value || (input.dataset.timerFilter === "date" ? "" : "all");
        state.timerFilters.selectedSessionId = "";
        render();
      });
    });

    app.querySelectorAll("[data-date]").forEach((button) => {
      button.addEventListener("click", () => {
        if (button.classList.contains("ink-day") && button.dataset.date !== state.selectedDate) {
          focusCalendarDate(button.dataset.date);
        } else openDateDrawer(button.dataset.date);
      });
      if (button.classList.contains("ink-day")) button.addEventListener("keydown", (event) => handleCalendarKeydown(event, button.dataset.date));
    });

    const calendarArea = app.querySelector("[data-calendar-area]");
    if (calendarArea) {
      calendarArea.addEventListener("click", (event) => {
        if (!state.detailOpen) return;
        if (event.target.closest("[data-date]")) return;
        closeDetail();
      });
    }

    app.querySelectorAll("[data-pain-option]").forEach((button) => {
      button.addEventListener("click", () => {
        const name = button.dataset.painOption;
        const input = app.querySelector(`[data-pain-input="${name}"]`);
        if (input) input.value = button.dataset.value;
        const changed = input?.form?.querySelector(`[name="${name}Changed"]`);
        if (changed) changed.value = "true";
        app.querySelectorAll(`[data-pain-option="${name}"]`).forEach((option) => {
          option.classList.toggle("active", option === button);
          option.setAttribute("aria-pressed", String(option === button));
        });
      });
    });

    app.querySelectorAll("[data-range-input]").forEach((input) => {
      input.addEventListener("input", () => updateRangeOutput(input));
    });

    const trainingForm = app.querySelector("#training-form");
    if (trainingForm) {
      trainingForm.addEventListener("submit", event => {
        event.preventDefault();
        const currentTarget = event.currentTarget;
        runUiAction(() => handleTrainingSubmit({ preventDefault() {}, currentTarget }));
      });
      const typeSelect = trainingForm.querySelector('select[name="type"]');
      const statusSelect = trainingForm.querySelector('select[name="status"]');
      if (typeSelect && statusSelect) {
        statusSelect.dataset.statusType = typeSelect.value;
        typeSelect.addEventListener("change", () => {
          updateStatusOptions(statusSelect, typeSelect.value, statusSelect.value, statusSelect.dataset.statusType);
          syncEffortControls(trainingForm);
        });
        statusSelect.addEventListener("change", () => syncEffortControls(trainingForm));
        trainingForm.querySelectorAll("[data-feel]").forEach(button => button.addEventListener("click", () => {
          const value = trainingForm.elements.namedItem("subjectiveResult");
          value.value = value.value === button.dataset.feel ? "" : button.dataset.feel;
          syncEffortControls(trainingForm);
        }));
      }
    }

    const statusForm = app.querySelector("#status-form");
    if (statusForm) {
      statusForm.addEventListener("submit", event => {
        event.preventDefault();
        const currentTarget = event.currentTarget;
        runUiAction(() => handleStatusSubmit({ preventDefault() {}, currentTarget }));
      });
    }

    bindAction("month-prev", () => shiftMonth(-1));
    bindAction("month-current", () => focusCalendarDate(todayISO()));
    bindAction("month-next", () => shiftMonth(1));
    bindAction("close-detail", closeDetail);
    bindAction("enable-edit", enableSelectedEdit);
    bindAction("enable-edit-training", () => enableSelectedEditorSection("training"));
    bindAction("enable-edit-status", () => enableSelectedEditorSection("status"));
    bindAction("cancel-edit", cancelSelectedEdit);
    bindAction("delete-date", deleteSelectedDate);
    bindAction("select-timer-session", selectTimerSession);
    bindAction("draft-timer-session-training", openTimerSessionTrainingDraft);
    bindAction("open-timer-plan", openTimerFromPlan);
    bindAction("open-timer-adjustment", openTimerFromAdjustment);
    bindAction("open-all-records", openAllRecords);
    bindAction("back-to-data", backToDataSummary);
    bindAction("activate-routine-template", (button) => setRoutineTemplateLifecycle(button.dataset.routineId, "active"));
    bindAction("archive-routine-template", (button) => setRoutineTemplateLifecycle(button.dataset.routineId, "archived"));
    bindAction("delete-routine-template", (button) => deleteRoutineTemplate(button.dataset.routineId));
    bindAction("resolve-conflicts-cloud", resolveConflictsWithCloud);
    bindAction("resolve-conflicts-local", resolveConflictsWithLocal);
  }

  function bindAction(action, handler) {
    app.querySelectorAll(`[data-action="${action}"]`).forEach((element) => {
      element.addEventListener("click", () => runUiAction(() => handler(element)));
    });
  }

  function captureEditorDrafts() {
    const trainingForm = app.querySelector("#training-form");
    const statusForm = app.querySelector("#status-form");
    if (!trainingForm && !statusForm) {
      clearEditorDrafts();
      return;
    }
    state.editorDrafts = {
      date: state.selectedDate,
      training: trainingForm ? Object.fromEntries(new FormData(trainingForm).entries()) : {},
      status: statusForm ? Object.fromEntries(new FormData(statusForm).entries()) : {}
    };
  }

  function getEditorDraft(date) {
    return state.editorDrafts && state.editorDrafts.date === date ? state.editorDrafts : null;
  }

  function getEditorSections() {
    return state.editorSections || { training: true, status: true };
  }

  function openAllEditorSections() {
    state.editorSections = { training: true, status: true };
  }

  function openEditorSection(section) {
    state.editorSections = {
      training: section === "training",
      status: section === "status"
    };
  }

  function closeEditorSection(section) {
    const sections = { ...getEditorSections(), [section]: false };
    state.editorSections = sections;
    clearEditorDraftSection(section);
    if (!sections.training && !sections.status) {
      state.editMode = false;
      clearEditorDrafts();
    }
  }

  function clearEditorDraftSection(section) {
    if (!state.editorDrafts) return;
    state.editorDrafts = {
      ...state.editorDrafts,
      [section]: {}
    };
  }

  function clearEditorDrafts() {
    state.editorDrafts = null;
    state.editorSections = null;
  }

  function draftValue(draft, key, fallback) {
    return draft && Object.prototype.hasOwnProperty.call(draft, key) ? draft[key] : fallback;
  }

  function statusDraftValue(draft, key, fallback) {
    return draft[`${key}Recorded`] === "false" ? null : draftValue(draft, key, fallback);
  }

  function updateRangeOutput(input, record = true) {
    const field = input.closest(".range-field");
    const output = field?.querySelector("[data-range-output]");
    if (!output) return;
    const kind = input.dataset.rangeKind;
    const recorded = input.form?.querySelector(`[name="${input.name}Recorded"]`);
    if (record && recorded) recorded.value = "true";
    const changed = input.form?.querySelector(`[name="${input.name}Changed"]`);
    if (record && changed) changed.value = "true";
    output.textContent = recorded?.value === "false" ? "未记录" : rangeDisplayText(kind, input.value);
    field.style.setProperty("--range-fill", `${rangeFill(Number(input.value), Number(input.min), Number(input.max))}%`);
    field.classList.remove("tone-good", "tone-steady", "tone-warning", "tone-risk");
    field.classList.add(`tone-${rangeTone(kind, input.value)}`);
  }

  function openAllRecords() {
    state.activeTab = "records";
    state.detailOpen = false;
    state.editMode = false;
    clearEditorDrafts();
    render();
  }

  function backToDataSummary() {
    state.activeTab = "data";
    state.dataView = "summary";
    state.detailOpen = false;
    state.editMode = false;
    clearEditorDrafts();
    render();
  }

  function buildFeedbackExport(days) {
    const period = getPeriodForRecentDays(days);
    const dates = enumerateDates(period.from, period.to);
    const workouts = state.workouts.filter((item) => dateInRange(item.date, period.from, period.to));
    const metrics = state.bodyMetrics.filter((item) => dateInRange(item.date, period.from, period.to));
    const timerSessions = getAllTimerSessions().filter((item) => dateInRange(item.data?.date, period.from, period.to));
    const planItems = (state.records.daily_plan_items || []).filter((item) => !item.deletedAt && dateInRange(item.data?.date, period.from, period.to));
    const adjustments = (state.records.plan_adjustments || []).filter((item) => !item.deletedAt && dateInRange(item.data?.date, period.from, period.to));
    const todayRecommendation = recommendationToFeedback(todayISO(), getDisplayRecommendation(todayISO()));
    const upcomingRecommendations = dates
      .filter((date) => date >= todayISO())
      .slice(0, 7)
      .map((date) => recommendationToFeedback(date, getDisplayRecommendation(date)));
    const generatedAt = new Date().toISOString();
    const summary = {
      id: `feedback_${period.from}_${period.to}`,
      schema: "shenk_feedback_summary",
      schemaVersion: "1.0",
      generatedAt,
      period,
      currentPlan: getCurrentPlanForFeedback(),
      actualSummary: summarizeFeedbackWorkouts(workouts),
      planSummary: summarizeFeedbackPlans(planItems, adjustments, dates, workouts),
      timerSessions: timerSessions.map(timerSessionToFeedback),
      trainingLogs: workouts.map(workoutToFeedback),
      bodyMetrics: metrics.map(metricToFeedback),
      bodyTrend: summarizeBodyTrend(metrics),
      painTrend: summarizePainTrend(metrics),
      localRecommendations: {
        today: todayRecommendation,
        upcoming: upcomingRecommendations
      },
      openQuestions: buildFeedbackOpenQuestions(workouts, metrics, timerSessions)
    };
    return {
      period,
      summary,
      text: renderFeedbackMarkdown(summary)
    };
  }

  function getPeriodForRecentDays(days) {
    const to = todayISO();
    const start = parseIsoDate(to);
    start.setDate(start.getDate() - Math.max(1, days) + 1);
    return { from: dateToISO(start), to, days };
  }

  function enumerateDates(from, to) {
    const dates = [];
    const cursor = parseIsoDate(from);
    const end = parseIsoDate(to);
    while (cursor <= end) {
      dates.push(dateToISO(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    return dates;
  }

  function dateInRange(date, from, to) {
    return isIsoDate(date) && date >= from && date <= to;
  }

  function workoutToFeedback(record) {
    const meta = TYPE_META[record.type] || TYPE_META.easyWalk;
    return {
      date: record.date,
      type: toSharedTrainingType(record.type),
      typeLabel: meta.label,
      status: toSharedCompletionStatus(record.status, toSharedTrainingType(record.type)),
      statusLabel: getStatusLabel(record.status, record.type),
      source: record.source || "manual",
      durationSec: toNullableNumber(record.durationSec),
      distanceKm: toNullableNumber(record.distanceKm),
      avgHeartRate: toNullableNumber(record.avgHeartRate),
      avgPace: getPace(record) || "",
      timerLinked: Boolean(record.timerSessionId || (Array.isArray(record.timerSessionIds) && record.timerSessionIds.length)),
      notes: formatPublicNotes(record.notes)
    };
  }

  function metricToFeedback(metric) {
    const recordedFatigue = findSharedRecord("body_metrics", metric.bodyMetricId)?.data?.fatigue ?? metric.fatigue;
    return {
      date: metric.date,
      weightKg: toNullableNumber(metric.weightKg),
      waistCm: toNullableNumber(metric.waistCm),
      bodyFatPct: toNullableNumber(metric.bodyFatPct),
      muscleKg: toNullableNumber(metric.muscleKg),
      sleepQuality: metric.sleepQuality ?? null,
      sleepLabel: SLEEP_META[metric.sleepQuality] || "未记录",
      energy: toNullableNumber(metric.energy),
      fatigue: recordedFatigue == null ? null : typeof recordedFatigue === "number" ? recordedFatigue : normalizeSharedFatigue(recordedFatigue),
      fatigueLabel: metric.fatigue == null ? "未记录" : FATIGUE_META[metric.fatigue] || FATIGUE_META[sharedFatigueToLegacy(metric.fatigue)] || "未记录",
      painSummary: formatPainSummary(metric.pain) || (Object.values(metric.pain || {}).length && Object.values(metric.pain).every(value => value != null) ? "无" : "未记录"),
      notes: formatPublicNotes(metric.notes)
    };
  }

  function timerSessionToFeedback(envelope) {
    const data = envelope.data || {};
    const handling = getTimerSessionHandling(envelope);
    return {
      date: data.date,
      title: getTimerSessionTitle(data),
      type: data.trainingType || "",
      typeLabel: getTimerTypeMeta(data.trainingType).label,
      startedAt: data.startedAt || "",
      endedAt: data.endedAt || "",
      actualSeconds: toNullableNumber(data.actualSeconds),
      duration: data.actualSeconds ? formatDuration(data.actualSeconds) : "",
      completion: data.completion || "",
      completionLabel: getTimerCompletionLabel(data.completion),
      handling: handling.action,
      handlingLabel: handling.label,
      role: handling.role || "",
      roleLabel: handling.roleLabel || "",
      notes: formatPublicNotes(data.notes)
    };
  }

  function recommendationToFeedback(date, recommendation) {
    const type = recommendation.type || "easyWalk";
    return {
      date,
      type: toSharedTrainingType(type),
      typeLabel: TYPE_META[type]?.label || getTimerTypeMeta(type).label,
      title: recommendation.title || TYPE_META[type]?.label || "普通走",
      label: recommendation.label || "",
      minutes: recommendation.minutes || null,
      reasons: Array.isArray(recommendation.reasons) ? recommendation.reasons : [],
      sourceLabel: recommendation.sourceLabel || "本地规则"
    };
  }

  function summarizeFeedbackWorkouts(workouts) {
    const completed = workouts.filter(isCompletedRecord).length;
    const distanceKm = workouts.reduce((sum, item) => sum + (toNullableNumber(item.distanceKm) || 0), 0);
    const durationSec = workouts.reduce((sum, item) => sum + (toNullableNumber(item.durationSec) || 0), 0);
    return {
      total: workouts.length,
      completed,
      skipped: workouts.filter((item) => item.status === "skipped").length,
      short: workouts.filter((item) => item.status === "short").length,
      stretchOnly: workouts.filter((item) => item.status === "stretchOnly").length,
      distanceKm: Number(distanceKm.toFixed(2)),
      durationSec,
      byType: countBy(workouts, (item) => TYPE_META[item.type]?.label || item.type)
    };
  }

  function summarizeFeedbackPlans(planItems, adjustments, dates, workouts) {
    const workoutDates = new Set(workouts.map((item) => item.date));
    const plannedDates = new Set(planItems.map((item) => item.data?.date).filter(Boolean));
    return {
      plannedDays: plannedDates.size,
      adjustmentCount: adjustments.length,
      plannedWithoutActual: Array.from(plannedDates).filter((date) => date <= todayISO() && !workoutDates.has(date)),
      fallbackDays: dates.filter((date) => !plannedDates.has(date) && !workoutDates.has(date)).length,
      planItems: planItems.map((item) => {
        const data = item.data || {};
        return {
          date: data.date,
          title: getPlanItemDisplayTitle(data) || data.title || "",
          trainingType: data.trainingType || "",
          estimatedMinutes: toNullableNumber(data.estimatedMinutes),
          status: data.status || "planned",
          notes: formatPublicNotes(data.notes)
        };
      }),
      adjustments: adjustments.map((item) => {
        const data = item.data || {};
        return {
          date: data.date,
          reason: formatPublicNotes(data.reason),
          from: getPlanItemDisplayTitle(data.fromSnapshot || {}) || data.fromSnapshot?.title || "",
          to: getPlanItemDisplayTitle(data.toSnapshot || {}) || data.toSnapshot?.title || ""
        };
      })
    };
  }

  function summarizeBodyTrend(metrics) {
    return {
      count: metrics.length,
      weight: numericTrend(metrics, "weightKg", "kg"),
      waist: numericTrend(metrics, "waistCm", "cm"),
      bodyFat: numericTrend(metrics, "bodyFatPct", "%"),
      muscle: numericTrend(metrics, "muscleKg", "kg")
    };
  }

  function numericTrend(records, key, unit) {
    const values = records.filter((item) => item[key] !== null && item[key] !== undefined);
    if (!values.length) return null;
    const first = values[0];
    const latest = values[values.length - 1];
    const delta = latest[key] - first[key];
    return {
      first: { date: first.date, value: first[key] },
      latest: { date: latest.date, value: latest[key] },
      delta: Number(delta.toFixed(1)),
      unit
    };
  }

  function summarizePainTrend(metrics) {
    return metrics
      .map((metric) => ({ date: metric.date, pain: formatPainSummary(metric.pain), fatigue: FATIGUE_META[metric.fatigue] || "未记录" }))
      .filter((item) => item.pain || item.fatigue !== "正常");
  }

  function getCurrentPlanForFeedback() {
    const plans = (state.records.plan_templates || []).filter((item) => !item.deletedAt).map((item) => item.data || {});
    if (!plans.length) return null;
    const active = plans.find((item) => item.status === "active") || plans.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))[0];
    return {
      title: active.title || "",
      version: active.version || "",
      status: active.status || "",
      effectiveFrom: active.effectiveFrom || null,
      effectiveTo: active.effectiveTo || null,
      goal: active.goal || [],
      rules: active.rules || {}
    };
  }

  function buildFeedbackOpenQuestions(workouts, metrics, timerSessions) {
    const questions = [];
    const recentPain = metrics.filter((item) => formatPainSummary(item.pain)).slice(-3);
    if (recentPain.length) questions.push("近期仍有疼痛记录，是否需要继续降低提高走或力量密度？");
    if (workouts.some((item) => item.status === "skipped" || item.status === "short")) questions.push("最近存在跳过或缩短训练，是否需要调整下一阶段计划容量？");
    if (timerSessions.some((item) => getTimerSessionHandling(item).action === "draftable")) questions.push("仍有计时器记录可带入补训练，是否先补齐正式训练记录再改计划？");
    return questions;
  }

  function countBy(items, keyFn) {
    return items.reduce((acc, item) => {
      const key = keyFn(item) || "其他";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
  }

  function renderFeedbackMarkdown(summary) {
    const actual = summary.actualSummary;
    const body = summary.bodyTrend;
    const recommendation = summary.localRecommendations.today;
    const lines = [
      "# 身刻反馈摘要",
      "",
      `范围：${summary.period.from} 至 ${summary.period.to}（${summary.period.days} 天）`,
      `生成时间：${summary.generatedAt}`,
      "",
      "## 快速概览",
      `- 训练记录：${actual.total} 条，完成 ${actual.completed} 条，跳过 ${actual.skipped} 条，短版 ${actual.short} 条，只拉伸 ${actual.stretchOnly} 条。`,
      `- 训练总量：${formatDuration(actual.durationSec)}，距离 ${formatNumber(actual.distanceKm, 2)} km。`,
      `- 计时器记录：${summary.timerSessions.length} 条，其中可补训练 ${summary.timerSessions.filter((item) => item.handling === "draftable").length} 条。`,
      `- 状态记录：${summary.bodyMetrics.length} 条。`,
      body.weight ? `- 体重：${body.weight.latest.value} ${body.weight.unit}，区间变化 ${body.weight.delta} ${body.weight.unit}。` : "- 体重：无记录。",
      body.waist ? `- 腰围：${body.waist.latest.value} ${body.waist.unit}，区间变化 ${body.waist.delta} ${body.waist.unit}。` : "- 腰围：无记录。",
      "",
      "## 今日本地建议",
      `- ${recommendation.title}${recommendation.minutes ? `，${recommendation.minutes} 分钟` : ""}。`,
      ...recommendation.reasons.map((reason) => `- ${reason}`),
      "",
      "## 最近训练",
      ...(summary.trainingLogs.length ? summary.trainingLogs.map((item) => `- ${item.date}：${item.typeLabel}，${item.statusLabel}${item.durationSec ? `，${formatDuration(item.durationSec)}` : ""}${item.distanceKm ? `，${formatNumber(item.distanceKm, 2)} km` : ""}${item.notes ? `。备注：${item.notes}` : ""}`) : ["- 无训练记录。"]),
      "",
      "## 身体状态",
      ...(summary.bodyMetrics.length ? summary.bodyMetrics.map((item) => `- ${item.date}：睡眠${item.sleepLabel}，精力 ${item.energy || "-"}，疲劳${item.fatigueLabel}，疼痛 ${item.painSummary}${item.weightKg ? `，体重 ${item.weightKg} kg` : ""}${item.waistCm ? `，腰围 ${item.waistCm} cm` : ""}${item.notes ? `。备注：${item.notes}` : ""}`) : ["- 无身体状态记录。"]),
      "",
      "## 结构化 JSON",
      "```json",
      JSON.stringify(summary, null, 2),
      "```"
    ];
    return lines.join("\n");
  }

  function downloadTextFile(filename, text, type) {
    const blob = new Blob([text], { type: type || "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function applyPlanPatchFromPreview() {
    const patch = state.planPatchPreview?.patch || extractCoachPlanPatch(state.planPatchText);
    const preview = previewPlanPatch(patch);
    if (!preview.valid) {
      state.planPatchPreview = { patch, error: null };
      state.message = "计划草案未通过校验";
      render();
      return;
    }
    if (!window.confirm(`确认写入计划草案？将新增 ${preview.totals.add} 条，更新 ${preview.totals.update} 条，删除 ${preview.totals.delete} 条。`)) return;
    if (preview.deleteCount && !window.confirm(`本次包含 ${preview.deleteCount} 条删除。删除只会处理草案里明确 operation: "delete" 或 deletedAt 的记录。确认继续？`)) return;
    const result = await commitRecordMutation(() => applyCoachPlanPatch(patch));
    state.planPatchText = "";
    state.planPatchPreview = null;
    if (result.firstDate) state.visibleMonth = result.firstDate.slice(0, 7);
    const calendarChanged = result.calendarAdded + result.calendarUpdated + result.calendarDeleted;
    const dailyMessage = calendarChanged
      ? `，日历安排新增 ${result.calendarAdded}，更新 ${result.calendarUpdated}，删除 ${result.calendarDeleted}`
      : "，日历安排未变化";
    const message = `计划草案已写入：新增 ${result.added}，更新 ${result.updated}，删除 ${result.deleted}${dailyMessage}`;
    syncAfterLocalSave(message);
  }

  function extractCoachPlanPatch(text) {
    const candidates = extractJsonCandidates(String(text || ""));
    for (const candidate of candidates) {
      try {
        const parsed = JSON.parse(candidate);
        const patch = unwrapCoachPlanPatch(parsed);
        if (patch) return patch;
      } catch (error) {
        // Keep trying later JSON candidates from the pasted Codex reply.
      }
    }
    throw new Error("未找到 schema 为 coach_plan_patch 的 JSON。");
  }

  function extractJsonCandidates(text) {
    const codeBlocks = Array.from(text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)).map((match) => match[1].trim());
    const candidates = [...codeBlocks];
    let start = -1;
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (inString) {
        if (escape) {
          escape = false;
        } else if (char === "\\") {
          escape = true;
        } else if (char === "\"") {
          inString = false;
        }
        continue;
      }
      if (char === "\"") {
        inString = true;
      } else if (char === "{") {
        if (depth === 0) start = index;
        depth += 1;
      } else if (char === "}") {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          candidates.push(text.slice(start, index + 1));
          start = -1;
        }
      }
    }
    return candidates.length ? candidates : [text.trim()];
  }

  function unwrapCoachPlanPatch(parsed) {
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.schema === "coach_plan_patch") return parsed;
    if (parsed.coach_plan_patch) return unwrapCoachPlanPatch(parsed.coach_plan_patch);
    if (parsed.patch) return unwrapCoachPlanPatch(parsed.patch);
    return null;
  }

  function getPatchArray(patch, key) {
    const value = patch?.[key];
    return Array.isArray(value) && value.length ? value : [];
  }

  function getPatchPlanTemplates(patch) {
    return getPatchArray(patch, "planTemplates");
  }

  function isNonEmptyObject(value) {
    return value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0;
  }

  function getPatchItemId(item) {
    if (!item || typeof item !== "object") return "";
    return String(item.id || item.routineId || item.routine_id || "").trim();
  }

  function isPatchDeleteItem(item) {
    if (!item || typeof item !== "object") return false;
    const operation = String(item.operation || "").trim().toLowerCase();
    return operation === "delete" || Boolean(item.deletedAt || item.deleted_at);
  }

  function findSharedRecordById(entity, id, includeDeleted = false) {
    if (!id) return null;
    return (state.records[entity] || []).find((item) => {
      if (!includeDeleted && item.deletedAt) return false;
      return item.id === id || item.data?.id === id;
    }) || null;
  }

  function buildPatchEntityPreview(entity, rawItems, normalizeItem, options = {}) {
    const rows = [];
    const counts = { add: 0, update: 0, delete: 0, skipped: 0, invalid: 0, rows };
    rawItems.forEach((item, index) => {
      const id = getPatchItemId(item);
      if (isPatchDeleteItem(item)) {
        if (!id) {
          counts.invalid += 1;
          rows.push({ entity, id: "", action: "无效删除", reason: `${options.label || entity}[${index}] 缺少 id。` });
          return;
        }
        const existing = findSharedRecordById(entity, id, true);
        if (!existing || existing.deletedAt) {
          counts.skipped += 1;
          rows.push({ entity, id, action: "跳过", reason: "记录不存在或已删除。" });
          return;
        }
        const deleteInvalidReason = options.deleteInvalidReason ? options.deleteInvalidReason(existing, item, index) : "";
        if (deleteInvalidReason) {
          counts.invalid += 1;
          rows.push({ entity, id, action: "无效删除", reason: deleteInvalidReason });
          return;
        }
        counts.delete += 1;
        rows.push({ entity, id, action: "删除", reason: "" });
        return;
      }

      if (options.requireInputId && !id) {
        counts.invalid += 1;
        rows.push({ entity, id: "", action: "无效", reason: `${options.label || entity}[${index}] 缺少 id。` });
        return;
      }

      const normalized = normalizeItem(item);
      if (!normalized?.id) {
        counts.invalid += 1;
        rows.push({ entity, id, action: "无效", reason: `${options.label || entity}[${index}] 缺少必填字段。` });
        return;
      }
      const invalidReason = options.invalidReason ? options.invalidReason(normalized, item, index) : "";
      if (invalidReason) {
        counts.invalid += 1;
        rows.push({ entity, id: normalized.id, action: "无效", reason: invalidReason });
        return;
      }
      const skipReason = options.skipReason ? options.skipReason(normalized) : "";
      if (skipReason) {
        counts.skipped += 1;
        rows.push({ entity, id: normalized.id, action: "跳过", reason: skipReason });
        return;
      }
      const existing = findSharedRecordById(entity, normalized.id, true);
      if (existing && !existing.deletedAt) {
        counts.update += 1;
        rows.push({ entity, id: normalized.id, action: "更新", reason: "" });
      } else {
        counts.add += 1;
        rows.push({ entity, id: normalized.id, action: "新增", reason: "" });
      }
    });
    return counts;
  }

  function sumPatchCounts(counts) {
    return counts.reduce((total, item) => ({
      add: total.add + item.add,
      update: total.update + item.update,
      delete: total.delete + item.delete,
      skipped: total.skipped + item.skipped,
      invalid: total.invalid + item.invalid
    }), { add: 0, update: 0, delete: 0, skipped: 0, invalid: 0 });
  }

  function formatPatchCounts(counts) {
    return `新增 ${counts.add}，更新 ${counts.update}，删除 ${counts.delete}`;
  }

  function getPatchCalendarDateStats(patch) {
    const dates = [
      ...getPatchArray(patch, "dailyPlanItems"),
      ...getPatchArray(patch, "planAdjustments")
    ].filter((item) => !isPatchDeleteItem(item) && isIsoDate(item?.date))
      .map((item) => item.date)
      .sort();
    return {
      count: dates.length,
      first: dates[0] || "",
      last: dates[dates.length - 1] || ""
    };
  }

  function buildPlanPatchCoverageWarnings(patch, dailyPreviewCounts, adjustmentPreview) {
    const warnings = [];
    const calendarStats = getPatchCalendarDateStats(patch);
    const calendarChangeCount = dailyPreviewCounts.add + dailyPreviewCounts.update + adjustmentPreview.add + adjustmentPreview.update;
    const hasNonCalendarChanges = getPatchPlanTemplates(patch).length || getPatchArray(patch, "routineTemplates").length;
    if (!calendarStats.count && hasNonCalendarChanges) {
      warnings.push("本次草案没有 dailyPlanItems 或 planAdjustments，不会改变日历格。");
      return warnings;
    }
    if (calendarStats.count) {
      warnings.push(`本次日历安排覆盖 ${calendarStats.first} 至 ${calendarStats.last}，未包含的日期保持现有计划或本地建议。`);
    }
    if (patch.effectiveTo && calendarStats.last && calendarStats.last < patch.effectiveTo) {
      warnings.push(`草案有效期到 ${patch.effectiveTo}，但日历安排只到 ${calendarStats.last}；之后会继续显示现有计划或建议。`);
    }
    if (calendarStats.count && !calendarChangeCount) {
      warnings.push("本次包含日历安排，但全部被跳过或无变化，请检查是否已有实际训练或日期已过。");
    }
    return warnings;
  }

  function getAvailableRoutineIdsForPatch(patch) {
    const ids = new Set();
    const deletedIds = new Set();
    getPatchArray(patch, "routineTemplates").forEach((item) => {
      const id = getPatchItemId(item);
      if (!id) return;
      if (isPatchDeleteItem(item)) deletedIds.add(id);
      else ids.add(id);
    });
    (state.records.routine_templates || []).forEach((item) => {
      const id = item.data?.id || item.id;
      if (!id || item.deletedAt || deletedIds.has(id)) return;
      ids.add(id);
    });
    return ids;
  }

  function isPublishedTemplate(data) {
    if (!data || typeof data !== "object") return false;
    return data.immutable === true || data.lifecycle === "published" || Boolean(data.publishedAt || data.published_at);
  }

  function getPublishedTemplateMutationIssue(entity, normalizedData) {
    const existing = findSharedRecordById(entity, normalizedData?.id, true);
    if (!existing || existing.deletedAt || !isPublishedTemplate(existing.data)) return "";
    return "已发布模板不可原地修改，请创建新 id 和新 version。";
  }

  function getPublishedTemplateDeleteIssue(existing) {
    return isPublishedTemplate(existing?.data) ? "已发布模板不可删除，请创建替代模板并归档旧版本。" : "";
  }

  function getDailyPlanRoutineIssue(item, availableRoutineIds) {
    if (!item) return "";
    const routineId = String(item.routineId || item.routine_id || "").trim();
    if ((item.needsTimer || item.needs_timer) && !routineId) return "需要计时器执行的日计划缺少 routineId。";
    if (routineId && !availableRoutineIds.has(routineId)) return `routineId 未找到对应的 routine_templates：${routineId}`;
    return "";
  }

  function previewPlanPatch(patch) {
    const errors = validateCoachPlanPatch(patch);
    const warnings = [...errors];
    const now = new Date().toISOString();
    const availableRoutineIds = getAvailableRoutineIdsForPatch(patch);
    const planPreview = buildPatchEntityPreview(
      "plan_templates",
      getPatchPlanTemplates(patch),
      (item) => normalizeLooseSharedData({
        ...item,
        createdBy: item.createdBy || "coach",
        generatedBy: patch.generatedBy || "codex",
        effectiveFrom: item.effectiveFrom || patch.effectiveFrom,
        effectiveTo: item.effectiveTo ?? patch.effectiveTo ?? null,
        updatedAt: now,
        createdAt: item.createdAt || now
      }, "plan"),
      {
        label: "planTemplates",
        requireInputId: true,
        invalidReason: (item) => getPublishedTemplateMutationIssue("plan_templates", item),
        deleteInvalidReason: getPublishedTemplateDeleteIssue
      }
    );
    const routinePreview = buildPatchEntityPreview(
      "routine_templates",
      getPatchArray(patch, "routineTemplates"),
      (item) => normalizeRoutineTemplateData({ ...item, updatedAt: now, createdAt: item.createdAt || now }),
      {
        label: "routineTemplates",
        requireInputId: true,
        invalidReason: (item) => getPublishedTemplateMutationIssue("routine_templates", item),
        deleteInvalidReason: getPublishedTemplateDeleteIssue
      }
    );
    const dailyPreviewCounts = buildPatchEntityPreview(
      "daily_plan_items",
      getPatchArray(patch, "dailyPlanItems"),
      (item) => normalizeDailyPlanItemData({ ...item, updatedAt: now, createdAt: item.createdAt || now }),
      {
        label: "dailyPlanItems",
        invalidReason: (item) => getDailyPlanRoutineIssue(item, availableRoutineIds),
        skipReason: (item) => {
          if (item.date < todayISO()) return "过去日期不改写。";
          if (getWorkoutsByDate(item.date).length) return "已有实际训练记录，不覆盖。";
          return "";
        }
      }
    );
    const adjustmentPreview = buildPatchEntityPreview(
      "plan_adjustments",
      getPatchArray(patch, "planAdjustments"),
      (item) => normalizePlanAdjustmentData({
        ...item,
        adjustedBy: item.adjustedBy || patch.generatedBy || "coach",
        reason: item.reason || patch.reason || "",
        updatedAt: now,
        createdAt: item.createdAt || now
      }),
      { label: "planAdjustments" }
    );
    const totals = sumPatchCounts([planPreview, routinePreview, dailyPreviewCounts, adjustmentPreview]);
    const previewRows = [
      ...planPreview.rows,
      ...routinePreview.rows,
      ...dailyPreviewCounts.rows,
      ...adjustmentPreview.rows
    ];
    previewRows.filter((row) => row.action === "无效" || row.action === "无效删除").forEach((row) => warnings.push(row.reason));
    warnings.push(...buildPlanPatchCoverageWarnings(patch, dailyPreviewCounts, adjustmentPreview));
    return {
      valid: !errors.length && totals.invalid === 0,
      warnings,
      planPreview,
      routinePreview,
      dailyPreviewCounts,
      adjustmentPreview,
      totals,
      deleteCount: totals.delete,
      newDailyCount: dailyPreviewCounts.add,
      updatedDailyCount: dailyPreviewCounts.update,
      skippedDailyCount: dailyPreviewCounts.skipped,
      adjustmentCount: adjustmentPreview.add + adjustmentPreview.update + adjustmentPreview.delete,
      skippedDates: dailyPreviewCounts.rows.filter((item) => item.action === "跳过").map((item) => item.id),
      dailyPreview: dailyPreviewCounts.rows.slice(0, 16),
      previewRows: previewRows.slice(0, 24)
    };
  }

  function validateCoachPlanPatch(patch) {
    const errors = [];
    if (!patch || typeof patch !== "object") return ["计划草案不是有效对象。"];
    if (patch.schema !== "coach_plan_patch") errors.push("schema 必须是 coach_plan_patch。");
    if (patch.contractVersion !== PLAN_PATCH_CONTRACT_VERSION) errors.push(`contractVersion 必须是 ${PLAN_PATCH_CONTRACT_VERSION}。`);
    if (!isIsoDate(patch.effectiveFrom)) errors.push("effectiveFrom 必须是 YYYY-MM-DD。");
    if (patch.effectiveTo && !isIsoDate(patch.effectiveTo)) errors.push("effectiveTo 必须是 YYYY-MM-DD。");
    if (patch.replaceMode === true) errors.push("计划草案只接受 merge/upsert，不接受 replaceMode: true。");
    if (patch.goalSets !== undefined && (!Array.isArray(patch.goalSets) || patch.goalSets.length)) errors.push("这份草案包含个人目标，请在手机端预览并确认整份草案。");
    if (patch.planTemplate !== undefined) errors.push("Contract v2 使用 planTemplates 数组，不再接受 planTemplate 单对象。");
    ["planTemplates", "routineTemplates", "dailyPlanItems", "planAdjustments"].forEach((field) => {
      if (patch[field] !== undefined && !Array.isArray(patch[field])) errors.push(`${field} 必须是数组。`);
    });
    const hasPlan = getPatchPlanTemplates(patch).length > 0;
    const hasRoutines = Array.isArray(patch.routineTemplates) && patch.routineTemplates.length;
    const hasDaily = Array.isArray(patch.dailyPlanItems) && patch.dailyPlanItems.length;
    const hasAdjustments = Array.isArray(patch.planAdjustments) && patch.planAdjustments.length;
    if (!hasPlan && !hasRoutines && !hasDaily && !hasAdjustments) errors.push("草案没有可写入的计划内容。");
    if (hasPlan) {
      patch.planTemplates.forEach((plan, index) => {
        const path = `planTemplates[${index}]`;
        if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
          errors.push(`${path} 不是有效对象。`);
          return;
        }
        if (!validatePatchOperation(plan, path, errors)) return;
        if (isPatchDeleteItem(plan)) return;
        if (!getPatchItemId(plan)) errors.push(`${path}.id 必填。`);
        if (!String(plan.title || "").trim()) errors.push(`${path}.title 必填。`);
      });
    }
    if (hasRoutines) {
      patch.routineTemplates.forEach((routine, routineIndex) => {
        if (!routine || typeof routine !== "object") {
          errors.push(`routineTemplates[${routineIndex}] 不是有效对象。`);
          return;
        }
        if (!validatePatchOperation(routine, `routineTemplates[${routineIndex}]`, errors)) return;
        if (isPatchDeleteItem(routine)) {
          if (!getPatchItemId(routine)) errors.push(`routineTemplates[${routineIndex}] 删除操作缺少 id。`);
          return;
        }
        validateRoutineTemplateAuthority(routine, routineIndex, errors);
        validateRoutineTemplateSteps(routine, routineIndex, errors);
      });
    }
    if (hasDaily) {
      patch.dailyPlanItems.forEach((item, index) => {
        if (!item || typeof item !== "object") {
          errors.push(`dailyPlanItems[${index}] 不是有效对象。`);
        } else if (!validatePatchOperation(item, `dailyPlanItems[${index}]`, errors)) {
          return;
        } else if (isPatchDeleteItem(item)) {
          if (!getPatchItemId(item)) errors.push(`dailyPlanItems[${index}] 删除操作缺少 id。`);
        } else {
          const path = `dailyPlanItems[${index}]`;
          if (!getPatchItemId(item)) errors.push(`${path}.id 必填。`);
          if (!isIsoDate(item.date)) errors.push(`${path}.date 必须是 YYYY-MM-DD。`);
          if (!String(item.title || "").trim()) errors.push(`${path}.title 必填。`);
          if (!ROUTINE_TRAINING_TYPES.has(String(item.trainingType || "").trim())) errors.push(`${path}.trainingType 无效。`);
          if (!COMPLETION_STATUSES.has(String(item.status || "").trim())) errors.push(`${path}.status 无效。`);
        }
      });
    }
    if (hasAdjustments) {
      patch.planAdjustments.forEach((adjustment, index) => {
        const path = `planAdjustments[${index}]`;
        if (!adjustment || typeof adjustment !== "object" || Array.isArray(adjustment)) {
          errors.push(`${path} 不是有效对象。`);
          return;
        }
        if (!validatePatchOperation(adjustment, path, errors)) return;
        if (isPatchDeleteItem(adjustment)) {
          if (!getPatchItemId(adjustment)) errors.push(`${path} 删除操作缺少 id。`);
          return;
        }
        if (!getPatchItemId(adjustment)) errors.push(`${path}.id 必填。`);
        if (!isIsoDate(adjustment.date)) errors.push(`${path}.date 必须是 YYYY-MM-DD。`);
        if (!String(adjustment.reason || "").trim()) errors.push(`${path}.reason 必填。`);
        if (!adjustment.toSnapshot || typeof adjustment.toSnapshot !== "object" || Array.isArray(adjustment.toSnapshot)) {
          errors.push(`${path}.toSnapshot 必须是完整计划快照。`);
        }
      });
    }
    return errors;
  }

  function validatePatchOperation(item, path, errors) {
    if (item.operation === undefined) return true;
    const operation = String(item.operation || "").trim().toLowerCase();
    if (operation === "upsert" || operation === "delete") return true;
    errors.push(`${path}.operation 只能是 upsert 或 delete。`);
    return false;
  }

  function validateRoutineTemplateAuthority(routine, routineIndex, errors) {
    const path = `routineTemplates[${routineIndex}]`;
    if (!getPatchItemId(routine)) errors.push(`${path}.id 必填。`);
    if (!String(routine.title || "").trim()) errors.push(`${path}.title 必填。`);
    const trainingType = String(routine.trainingType || "").trim();
    if (!ROUTINE_TRAINING_TYPES.has(trainingType)) errors.push(`${path}.trainingType 必须是受支持的显式值。`);
    const scene = String(routine.scene || "").trim();
    if (!ROUTINE_SCENES.has(scene)) errors.push(`${path}.scene 必须显式填写 home / walk / recovery / travel。`);
    const role = String(routine.role || "").trim();
    if (!ROUTINE_ROLES.has(role)) errors.push(`${path}.role 必须显式填写 main / warmup / stretch / cooldown / recovery / auxiliary。`);
    const lifecycle = String(routine.lifecycle || "").trim();
    if (!ROUTINE_LIFECYCLES.has(lifecycle)) errors.push(`${path}.lifecycle 必须显式填写 draft / published / archived；active 是旧值，不再接受。`);
    ["timerVisible", "calendarVisible", "countsTowardTraining"].forEach((field) => {
      if (typeof routine[field] !== "boolean") errors.push(`${path}.${field} 必须显式填写 true 或 false。`);
    });
    if (!Array.isArray(routine.steps) || !routine.steps.length) errors.push(`${path}.steps 必须是非空动作数组。`);
  }

  function validateRoutineTemplateSteps(routine, routineIndex, errors) {
    const steps = Array.isArray(routine.steps) ? routine.steps : parseJsonArrayValue(routine.stepsJson || routine.steps_json);
    steps.forEach((step, stepIndex) => {
      const stepPath = `routineTemplates[${routineIndex}].steps[${stepIndex}]`;
      if (!step || typeof step !== "object" || Array.isArray(step)) {
        errors.push(`${stepPath} 不是有效对象。`);
        return;
      }
      if (!String(step.stepId || "").trim()) errors.push(`${stepPath}.stepId 必填。`);
      if (!Number.isFinite(Number(step.durationSeconds)) || Number(step.durationSeconds) <= 0) {
        errors.push(`${stepPath}.durationSeconds 必须大于 0。`);
      }
      if (step.execution === undefined || step.execution === null) return;
      const execution = step.execution;
      const path = `${stepPath}.execution`;
      if (!execution || typeof execution !== "object" || Array.isArray(execution)) {
        errors.push(`${path} 必须是对象。`);
        return;
      }
      const mode = String(execution.mode || "simple").trim() || "simple";
      if (!ROUTINE_STEP_EXECUTION_MODES.has(mode)) {
        errors.push(`${path}.mode 不支持：${mode}。`);
      }
      [
        ["prepareSeconds", execution.prepareSeconds ?? execution.prepare_seconds, true],
        ["sideSeconds", execution.sideSeconds ?? execution.side_seconds, false],
        ["switchSeconds", execution.switchSeconds ?? execution.switch_seconds, true]
      ].forEach(([field, value, allowZero]) => {
        if (value === undefined || value === null || value === "") return;
        const numeric = Number(value);
        if (!Number.isFinite(numeric) || numeric < (allowZero ? 0 : 1)) {
          errors.push(`${path}.${field} 必须是${allowZero ? "非负" : "正"}秒数。`);
        }
      });
      if (execution.sides !== undefined) {
        const sides = Array.isArray(execution.sides) ? execution.sides.map((item) => String(item || "").trim()).filter(Boolean) : [];
        if (!sides.length) errors.push(`${path}.sides 必须是非空数组。`);
      }
    });
  }

  function applyCoachPlanPatch(patch) {
    const preview = previewPlanPatch(patch);
    if (!preview.valid) throw new Error("计划草案未通过校验。");
    const now = new Date().toISOString();
    const counters = {
      added: 0,
      updated: 0,
      deleted: 0,
      skipped: 0,
      calendarAdded: 0,
      calendarUpdated: 0,
      calendarDeleted: 0,
      calendarSkipped: 0
    };
    let firstDate = null;

    getPatchPlanTemplates(patch).forEach((item) => {
      if (!getPatchItemId(item)) {
        counters.skipped += 1;
        return;
      }
      const data = normalizeLooseSharedData({
        ...item,
        createdBy: item.createdBy || "coach",
        generatedBy: patch.generatedBy || "codex",
        effectiveFrom: item.effectiveFrom || patch.effectiveFrom,
        effectiveTo: item.effectiveTo ?? patch.effectiveTo ?? null,
        updatedAt: now,
        createdAt: item.createdAt || now
      }, "plan");
      applyPatchEntityRecord("plan_templates", item, data, counters, now);
    });

    getPatchArray(patch, "routineTemplates").forEach((routine) => {
      if (!getPatchItemId(routine)) {
        counters.skipped += 1;
        return;
      }
      const data = normalizeRoutineTemplateData({
        ...routine,
        updatedAt: now,
        createdAt: routine.createdAt || now
      });
      applyPatchEntityRecord("routine_templates", routine, data, counters, now);
    });

    getPatchArray(patch, "dailyPlanItems").forEach((item, index) => {
      const itemUpdatedAt = new Date(Date.parse(now) + index).toISOString();
      const data = normalizeDailyPlanItemData({
        ...item,
        updatedAt: itemUpdatedAt,
        createdAt: item.createdAt || now
      });
      if (!isPatchDeleteItem(item) && (!data || data.date < todayISO() || getWorkoutsByDate(data.date).length)) {
        counters.skipped += 1;
        counters.calendarSkipped += 1;
        return;
      }
      const result = applyPatchEntityRecord("daily_plan_items", item, data, counters, now);
      trackCalendarPatchResult(counters, result);
      if (result.applied && data?.date) firstDate = firstDate || data.date;
    });

    getPatchArray(patch, "planAdjustments").forEach((adjustment, index) => {
      const adjustmentUpdatedAt = new Date(Date.parse(now) + index).toISOString();
      const data = normalizePlanAdjustmentData({
        ...adjustment,
        adjustedBy: adjustment.adjustedBy || patch.generatedBy || "coach",
        reason: adjustment.reason || patch.reason || "",
        updatedAt: adjustmentUpdatedAt,
        createdAt: adjustment.createdAt || now
      });
      if (data && !adjustment.adjustedAt && !adjustment.adjusted_at) {
        data.adjustedAt = adjustmentUpdatedAt;
      }
      const result = applyPatchEntityRecord("plan_adjustments", adjustment, data, counters, now);
      trackCalendarPatchResult(counters, result);
      if (result.applied && data?.date) firstDate = firstDate || data.date;
    });

    return { ...counters, firstDate };
  }

  function trackCalendarPatchResult(counters, result) {
    if (!result?.applied) {
      counters.calendarSkipped += 1;
      return;
    }
    if (result.action === "added") counters.calendarAdded += 1;
    else if (result.action === "updated") counters.calendarUpdated += 1;
    else if (result.action === "deleted") counters.calendarDeleted += 1;
  }

  function applyPatchEntityRecord(entity, rawItem, normalizedData, counters, now) {
    if (isPatchDeleteItem(rawItem)) {
      const deleted = markSharedRecordDeleted(entity, rawItem, now, PLAN_PATCH_CONTRACT_VERSION);
      counters[deleted ? "deleted" : "skipped"] += 1;
      return { applied: deleted, action: deleted ? "deleted" : "skipped" };
    }
    if (!normalizedData?.id) {
      counters.skipped += 1;
      return { applied: false, action: "skipped" };
    }
    const existing = findSharedRecordById(entity, normalizedData.id, true);
    upsertSharedEnvelope(state.records, entity, normalizedData, existing, {
      contractVersion: PLAN_PATCH_CONTRACT_VERSION
    });
    const added = !existing || existing.deletedAt;
    counters[added ? "added" : "updated"] += 1;
    return { applied: true, action: added ? "added" : "updated" };
  }

  function markSharedRecordDeleted(entity, rawItem, now, contractVersion = null) {
    const id = getPatchItemId(rawItem);
    if (!id) return false;
    const existing = findSharedRecordById(entity, id, true);
    if (!existing || existing.deletedAt) return false;
    const deletedAt = rawItem.deletedAt || rawItem.deleted_at || now;
    const data = {
      ...(["coach_memories","goal_milestones"].includes(entity) ? {} : existing.data || {}),
      id,
      updatedAt: now,
      deletedAt
    };
    const envelope = {
      ...existing,
      contractVersion: contractVersion || existing.contractVersion || SHARED_CONTRACT_VERSION,
      data,
      updatedAt: now,
      deletedAt,
      syncState: "dirty",
      conflict: null
    };
    state.records[entity] = (state.records[entity] || [])
      .filter((item) => item.id !== existing.id && item.data?.id !== id)
      .concat(envelope)
      .sort(compareSharedEnvelopes);
    return true;
  }

  async function setRoutineTemplateLifecycle(id, lifecycle) {
    const existing = findSharedRecordById("routine_templates", id, true);
    if (!existing || existing.deletedAt) return;
    const nextLifecycle = lifecycle === "archived" ? "archived" : "published";
    const now = new Date().toISOString();
    const data = normalizeRoutineTemplateData({
      ...(existing.data || {}),
      id: existing.id,
      lifecycle: nextLifecycle,
      timerVisible: nextLifecycle === "published",
      needsTimer: nextLifecycle === "published",
      archivedAt: nextLifecycle === "archived" ? now : null,
      updatedAt: now
    });
    await commitRecordMutation(() => upsertSharedEnvelope(state.records, "routine_templates", data, existing));
    syncAfterLocalSave(nextLifecycle === "published" ? "方案已启用" : "方案已停用");
  }

  async function deleteRoutineTemplate(id) {
    const existing = findSharedRecordById("routine_templates", id, true);
    if (!existing || existing.deletedAt) return;
    const title = getPlanItemDisplayTitle(existing.data || {}) || "该方案";
    if (!window.confirm(`删除“${title}”？历史训练记录不会受影响。`)) return;
    if (!await commitRecordMutation(() => markSharedRecordDeleted("routine_templates", { id }, new Date().toISOString()))) return;
    syncAfterLocalSave("方案已删除");
  }

  function previousDate(date) {
    if (!isIsoDate(date)) return null;
    const value = parseIsoDate(date);
    value.setDate(value.getDate() - 1);
    return dateToISO(value);
  }

  function findSharedRecord(entity, id) {
    if (!id) return null;
    return (state.records[entity] || []).find((item) => !item.deletedAt && (item.id === id || item.data?.id === id)) || null;
  }

  function findPlanItemForDate(date) {
    return getPlanItemsByDate(date).at(-1) || null;
  }

  function getLatestPlanAdjustmentForDate(date) {
    return getPlanAdjustmentsByDate(date).at(-1) || null;
  }

  function getEffectivePlanForDate(date) {
    const adjustment = getLatestPlanAdjustmentForDate(date);
    if (adjustment) {
      return {
        source: "adjustment",
        envelope: adjustment,
        data: getPlanAdjustmentEffectiveData(adjustment)
      };
    }
    const plan = findPlanItemForDate(date);
    if (!plan) return null;
    return {
      source: "plan",
      envelope: plan,
      data: plan.data || {}
    };
  }

  function getPlanAdjustmentEffectiveData(envelope) {
    const data = envelope?.data || {};
    const snapshot = data.toSnapshot || data.to_snapshot || {};
    const dailyPlanItemId = data.targetDailyPlanItemId || data.target_daily_plan_item_id || snapshot.dailyPlanItemId || snapshot.daily_plan_item_id || snapshot.id || "";
    return {
      ...snapshot,
      date: snapshot.date || data.date,
      id: snapshot.id || dailyPlanItemId || data.id,
      dailyPlanItemId,
      adjustedBy: data.adjustedBy || data.adjusted_by || "",
      adjustedAt: data.adjustedAt || data.adjusted_at || ""
    };
  }

  async function handleTrainingSubmit(event) {
    event.preventDefault();
    const previousTrainingDraft = state.editorDrafts?.training || {};
    captureEditorDrafts();
    const data = new FormData(event.currentTarget);
    const date = String(data.get("date"));
    if (!isIsoDate(date)) return;
    const requestedTrainingLogId = optionalString(data.get("trainingLogId") || previousTrainingDraft.trainingLogId);
    const requestedTimerSessionId = optionalString(data.get("timerSessionId") || previousTrainingDraft.timerSessionId);
    const existing = findWorkoutForTrainingSubmit(date, requestedTrainingLogId, requestedTimerSessionId);
    const now = new Date().toISOString();
    const durationMin = toNullableNumber(data.get("durationMin"));
    const workoutType = TYPE_META[String(data.get("type"))] ? String(data.get("type")) : "easyWalk";
    const workoutStatus = getStatusForType(workoutType, String(data.get("status")));
    const isRest = workoutType === "rest";
    const trained = !isRest && workoutStatus !== "skipped";
    const effort = trained ? toNullableNumber(data.get("perceivedEffort")) : null;
    const feeling = trained ? String(data.get("subjectiveResult") || "").trim() : "";
    if (effort !== null && (!Number.isInteger(effort) || effort < 1 || effort > 10)) throw new Error("体感强度请填 1 到 10 的整数，或留空。");
    const timerSessionIds = collectTimerSessionIds(
      data.get("timerSessionIds") || previousTrainingDraft.timerSessionIds,
      requestedTimerSessionId,
      existing?.timerSessionIds
    );
    const dailyPlanItemId = optionalString(data.get("dailyPlanItemId") || previousTrainingDraft.dailyPlanItemId || existing?.dailyPlanItemId);
    const source = optionalString(data.get("source") || previousTrainingDraft.source || existing?.source) || (requestedTimerSessionId ? "timer" : "manual");
    const rawJson = mergeTrainingRawJson(existing?.rawJson, data.get("timerSessionJson") || previousTrainingDraft.timerSessionJson);
    const workout = normalizeWorkout({
      id: existing ? existing.id : makeId(),
      trainingLogId: requestedTrainingLogId || existing?.trainingLogId || (requestedTimerSessionId ? `log_${date}_${safeIdPart(requestedTimerSessionId)}` : null),
      dailyPlanItemId,
      timerSessionId: requestedTimerSessionId || existing?.timerSessionId || null,
      timerSessionIds,
      date,
      type: workoutType,
      status: workoutStatus,
      source,
      durationSec: isRest || durationMin === null ? null : Math.round(durationMin * 60),
      distanceKm: isRest ? null : toNullableNumber(data.get("distanceKm")),
      avgHeartRate: isRest ? null : toNullableNumber(data.get("avgHeartRate")),
      perceivedEffort: effort,
      subjectiveResult: feeling,
      fatigue: existing ? existing.fatigue : null,
      pain: existing ? existing.pain : legacyPain(null),
      notes: String(data.get("trainingNotes") || "").trim(),
      rawJson,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now
    });

    await commitRecordMutation(() => {
      const original = existing?.trainingLogId ? findSharedRecord("training_logs", existing.trainingLogId) : null;
      if (requestedTrainingLogId && !original) throw new Error("原训练记录不可用，请保留输入并刷新");
      if (!original) {
        const fact = requestedTimerSessionId ? findTimerSessionById(requestedTimerSessionId) : null;
        if (requestedTimerSessionId && (!fact || !canDraftTimerSessionTraining(fact.data))) throw new Error("计时记录未显式允许计入训练，不能生成正式记录");
        if (!fact) { upsertWorkout(workout); return; }
        if (getTrainingLogForTimerSession(requestedTimerSessionId)) throw new Error("这次计时已补过训练记录，请刷新后查看");
        const record = workoutToTrainingLogData(workout);
        const measured = toNullableNumber(fact.data.actualSeconds);
        if (!isRest && measured !== null && durationMin === Math.round(measured / 60)) record.durationSec = measured;
        record.calendarVisible = fact.data.calendarVisible;
        record.countsTowardTraining = fact.data.countsTowardTraining;
        const version = fact.contractVersion === "2.0" ? "2.0" : SHARED_CONTRACT_VERSION;
        if (version === "2.0") {
          record.source = fact.data.devicePlatform === "android" ? "native_timer" : "timer";
          if (record.avgHeartRate != null) record.averageHeartRate = record.avgHeartRate;
          delete record.avgHeartRate;
          Object.keys(record).forEach(key => { if (record[key] === null) delete record[key]; });
        }
        upsertSharedEnvelope(state.records, "training_logs", record, null, { contractVersion: version });
        return;
      }
      const edited = cloneJson(original.data);
      edited.date = date;
      if (workoutType !== existing.type) edited.type = toSharedTrainingType(workoutType);
      if (workoutStatus !== existing.status || workoutType !== existing.type) edited.status = toSharedCompletionStatus(workoutStatus, edited.type);
      applyNumericFormValue(edited, "durationSec", data.get("durationMin"), existing.durationSec == null ? "" : Math.round(existing.durationSec / 60), value => Math.round(value * 60));
      applyNumericFormValue(edited, "distanceKm", data.get("distanceKm"), existing.distanceKm ?? "");
      if (trained) {
        applyNumericFormValue(edited, "perceivedEffort", data.get("perceivedEffort"), existing.perceivedEffort ?? "");
        if (data.get("subjectiveResult") != null && feeling !== (existing.subjectiveResult ?? "")) {
          if (feeling) edited.subjectiveResult = feeling;
          else delete edited.subjectiveResult;
        }
      }
      const heartField = original.contractVersion === "2.0" || "averageHeartRate" in edited ? "averageHeartRate" : "avgHeartRate";
      applyNumericFormValue(edited, heartField, data.get("avgHeartRate"), existing.avgHeartRate ?? "");
      if (heartField === "averageHeartRate" && "avgHeartRate" in edited && data.get("avgHeartRate") !== null && String(data.get("avgHeartRate")) !== String(existing.avgHeartRate ?? "")) {
        if (edited.averageHeartRate === undefined) delete edited.avgHeartRate; else edited.avgHeartRate = edited.averageHeartRate;
      }
      edited.notes = workout.notes;
      edited.updatedAt = now;
      upsertSharedEnvelope(state.records, "training_logs", edited, original);
    });
    state.selectedDate = date;
    state.visibleMonth = date.slice(0, 7);
    state.detailOpen = true;
    pendingDetailFocus = true;
    closeEditorSection("training");
    const message = `已保存训练 ${date}`;
    syncAfterLocalSave(message);
  }

  async function handleStatusSubmit(event) {
    event.preventDefault();
    captureEditorDrafts();
    const data = new FormData(event.currentTarget);
    const date = String(data.get("date"));
    if (!isIsoDate(date)) return;
    const requestedId = optionalString(data.get("bodyMetricId"));
    const existing = requestedId ? state.bodyMetrics.find(item => item.bodyMetricId === requestedId) : getMetricByDate(date);
    if (requestedId && !existing) throw new Error("原测量记录不可用，请保留输入并刷新");
    const now = new Date().toISOString();
    await commitRecordMutation(() => {
      const original = existing?.bodyMetricId ? findSharedRecord("body_metrics", existing.bodyMetricId) : null;
      const edited = original ? cloneJson(original.data) : { id: `metric_${date}`, date, createdAt: now };
      for (const key of ["weightKg", "waistCm", "bodyFatPct", "muscleKg"]) applyNumericFormValue(edited, key, data.get(key), existing?.[key] ?? "");
      if (!isMeasurementOnlyData(edited)) {
        const recorded = key => data.get(`${key}Recorded`) !== "false" && data.get(`${key}Changed`) !== "false" && toNullableNumber(data.get(key)) !== null;
        if (recorded("sleepLevel")) edited.sleepQuality = sleepFromRange(data.get("sleepLevel"));
        if (recorded("energy")) edited.energy = clamp(Number(data.get("energy")), 1, 5);
        if (recorded("fatigueLevel")) edited.fatigue = legacyFatigueToShared(fatigueFromRange(data.get("fatigueLevel")));
        const pain = { ...(edited.pain || {}) };
        Object.entries({ calf: "painCalf", back: "painBack", wrist: "painWrist", outerThigh: "painOuterThigh" }).forEach(([key, name]) => {
          if (data.get(`${name}Changed`) !== "false" && toNullableNumber(data.get(name)) !== null) {
            pain[key] = clampPain(data.get(name));
            const alias = { calf: "calfRightOuter", back: "backLeftLower", outerThigh: "hipRightOuter" }[key];
            if (alias && alias in pain) pain[alias] = pain[key];
          }
        });
        if (Object.keys(pain).length) edited.pain = pain;
      }
      if (data.get("statusNotes") !== null) edited.notes = String(data.get("statusNotes")).trim();
      edited.updatedAt = now;
      upsertSharedEnvelope(state.records, "body_metrics", edited, original);
    });
    state.selectedDate = date;
    state.visibleMonth = date.slice(0, 7);
    state.detailOpen = true;
    pendingDetailFocus = true;
    closeEditorSection("status");
    const message = `已保存状态 ${date}`;
    syncAfterLocalSave(message);
  }

  function findWorkoutForTrainingSubmit(date, trainingLogId, timerSessionId) {
    const workouts = getWorkoutsByDate(date);
    if (trainingLogId) {
      const byTrainingLogId = workouts.find((item) => item.trainingLogId === trainingLogId);
      if (byTrainingLogId) return byTrainingLogId;
    }
    if (timerSessionId) {
      const byTimerSessionId = workouts.find((item) => (
        item.timerSessionId === timerSessionId ||
        (Array.isArray(item.timerSessionIds) && item.timerSessionIds.includes(timerSessionId))
      ));
      if (byTimerSessionId) return byTimerSessionId;
      return null;
    }
    return workouts[0] || null;
  }

  function optionalString(value) {
    const text = String(value || "").trim();
    return text || null;
  }

  function collectTimerSessionIds(rawValue, primaryId, existingIds = []) {
    const ids = new Set(Array.isArray(existingIds) ? existingIds.filter(Boolean) : []);
    parseJsonArrayValue(rawValue).forEach((id) => {
      if (id) ids.add(String(id));
    });
    if (primaryId) ids.add(primaryId);
    return Array.from(ids);
  }

  function mergeTrainingRawJson(existingRawJson, timerSessionValue) {
    const rawJson = { ...(existingRawJson || {}) };
    const timerSession = parseJsonObjectValue(timerSessionValue);
    if (Object.keys(timerSession).length) rawJson.timerSession = timerSession;
    return rawJson;
  }

  function selectTimerSession(element) {
    state.timerFilters.selectedSessionId = element.dataset.sessionId || "";
    render();
  }

  function openTimerSessionTrainingDraft(element) {
    const envelope = findTimerSessionById(element.dataset.sessionId);
    if (!envelope) return;
    const session = envelope.data;
    if (getTrainingLogForTimerSession(session.id)) {
      state.message = "这条运动记录已进入正式训练记录";
      render();
      return;
    }
    if (!canDraftTimerSessionTraining(session)) return;

    const workout = timerSessionToWorkout(session);
    if (!workout) return;
    state.selectedDate = session.date;
    state.visibleMonth = session.date.slice(0, 7);
    state.activeTab = "calendar";
    state.detailOpen = true;
    state.editMode = true;
    detailReturnDate = session.date;
    pendingDetailFocus = true;
    state.timerFilters.selectedSessionId = session.id;
    openEditorSection("training");
    state.editorDrafts = {
      date: session.date,
      training: workoutToEditorTrainingDraft(workout),
      status: {}
    };
    state.message = "";
    render();
  }

  function timerSessionToWorkout(session) {
    const now = new Date().toISOString();
    const type = toLegacyTrainingType(session.trainingType || session.type);
    return normalizeWorkout({
      id: makeId(),
      // Fresh timer drafts receive their log id only after the user confirms.
      trainingLogId: null,
      timerSessionId: session.id,
      timerSessionIds: [session.id],
      dailyPlanItemId: session.dailyPlanItemId || null,
      date: session.date,
      type,
      status: timerCompletionToLegacyStatus(session),
      source: "timer",
      durationSec: toNullableNumber(session.actualSeconds),
      distanceKm: null,
      avgHeartRate: null,
      fatigue: null,
      pain: legacyPain(null),
      notes: timerSessionNote(session),
      rawJson: { timerSession: session },
      createdAt: now,
      updatedAt: now
    });
  }

  function workoutToEditorTrainingDraft(workout) {
    return {
      date: workout.date,
      type: workout.type,
      status: workout.status,
      durationMin: workout.durationSec ? String(Math.round(workout.durationSec / 60)) : "",
      distanceKm: workout.distanceKm ?? "",
      avgHeartRate: workout.avgHeartRate ?? "",
      trainingNotes: workout.notes || "",
      trainingLogId: workout.trainingLogId || "",
      dailyPlanItemId: workout.dailyPlanItemId || "",
      timerSessionId: workout.timerSessionId || "",
      timerSessionIds: workout.timerSessionIds || [],
      source: workout.source || "",
      timerSessionJson: workout.rawJson?.timerSession || ""
    };
  }

  function timerCompletionToLegacyStatus(session) {
    const completion = String(session.completion || "").toLowerCase();
    if (completion === "completed") return "completed";
    if (completion === "stopped") return toNullableNumber(session.actualSeconds) ? "short" : "skipped";
    return toNullableNumber(session.actualSeconds) ? "short" : "skipped";
  }

  function timerSessionNote(session) {
    const variant = getRoutineVariantLabel(session);
    return [
      `计时器：${getTimerSessionTitle(session)}`,
      variant,
      session.completion ? `完成状态：${getTimerCompletionLabel(session.completion)}` : "",
      formatPublicNotes(session.notes)
    ].filter(Boolean).join("；");
  }

  function mergeNotes(current, addition) {
    const left = String(current || "").trim();
    const right = String(addition || "").trim();
    if (!left) return right;
    if (!right || left.includes(right)) return left;
    return `${left}\n${right}`;
  }

  function safeIdPart(value) {
    return String(value || makeId()).replace(/[^a-zA-Z0-9_-]/g, "_");
  }

  function openTimerFromPlan(element) {
    const envelope = (state.records.daily_plan_items || []).find((item) => item.data?.id === element.dataset.planId || item.id === element.dataset.planId);
    if (!envelope) return;
    openTimerUrl(envelope.data || {});
  }

  function openTimerFromAdjustment(element) {
    const envelope = (state.records.plan_adjustments || []).find((item) => item.data?.id === element.dataset.adjustmentId || item.id === element.dataset.adjustmentId);
    if (!envelope) return;
    openTimerUrl(getPlanAdjustmentEffectiveData(envelope));
  }

  function openTimerUrl(planItem) {
    if (planItem.routineId && !canExecuteCachedRoutine(planItem.routineId)) {
      state.message = "方案未缓存或权威字段不完整，请同步或修正后再开始";
      render();
      return;
    }
    state.timerFrameUrl = buildTimerUrl(planItem);
    state.coachOpen = !!desktop?.matches && state.coachOpen;
    state.coachFocus = state.coachDetails = false;
    state.activeTab = "timer";
    state.detailOpen = false;
    state.editMode = false;
    clearEditorDrafts();
    render();
  }

  function canExecuteCachedRoutine(id) {
    const routine = findSharedRecord("routine_templates", id)?.data;
    if (!routine || routine.lifecycle !== "published" || routine.timerVisible !== true) return false;
    const errors = [];
    validateRoutineTemplateAuthority(routine, 0, errors);
    validateRoutineTemplateSteps(routine, 0, errors);
    return errors.length === 0;
  }

  function getBaseTimerUrl() {
    return normalizeTimerUrl(state.syncConfig.timerUrl || DEFAULT_TIMER_URL);
  }

  function buildTimerUrl(planItem = {}) {
    const url = new URL(getBaseTimerUrl(), window.location.href);
    const params = url.searchParams;
    const timerOptions = planItem.timerOptions && typeof planItem.timerOptions === "object" ? planItem.timerOptions : {};
    const preset = planItem.preset || timerOptions.preset;
    if (planItem.routineId) params.set("routineId", planItem.routineId);
    if (preset) params.set("preset", String(preset));
    if (planItem.date) params.set("date", planItem.date);
    if (planItem.dailyPlanItemId || planItem.id) params.set("dailyPlanItemId", planItem.dailyPlanItemId || planItem.id);
    if (planItem.planTemplateId || planItem.sourcePlanId) params.set("planTemplateId", planItem.planTemplateId || planItem.sourcePlanId);
    if (state.syncConfig.apiBase) params.set("cloudApiBase", state.syncConfig.apiBase);
    params.set("source", "shenk");
    return url.toString();
  }

  function applyNumericFormValue(target, key, input, previousDisplay, convert = value => value) {
    if (input === null || String(input) === String(previousDisplay)) return;
    const number = toNullableNumber(input);
    if (number === null) delete target[key]; else target[key] = convert(number);
  }

  function isMeasurementOnlyData(data) {
    return Boolean(data?.observedAt && data.context && data.source);
  }

  function isMeasurementOnlyRecord(id) {
    return isMeasurementOnlyData(findSharedRecord("body_metrics", id)?.data);
  }

  function upsertMetric(metric) {
    const data = bodyMetricToSharedData(metric);
    if (!data) return;
    upsertSharedEnvelope(state.records, "body_metrics", data);
    refreshLegacyCachesFromSharedRecords();
  }

  async function deleteSelectedDate() {
    if (!window.confirm(`删除 ${state.selectedDate} 的训练和身体记录？`)) return;
    const date = state.selectedDate;
    await commitRecordMutation(() => markSharedRecordsDeletedByDate(["training_logs", "body_metrics"], date));
    state.editMode = false;
    clearEditorDrafts();
    syncAfterLocalSave(`已删除 ${date}`);
  }



  function upsertWorkout(workout) {
    const data = workoutToTrainingLogData(workout);
    if (!data) return;
    upsertSharedEnvelope(state.records, "training_logs", data);
    refreshLegacyCachesFromSharedRecords();
  }

  function workoutKey(workout) {
    if (!workout) return "";
    return workout.trainingLogId || workout.timerSessionId || workout.id || workout.date;
  }

  function shiftMonth(delta) {
    const [year, month] = state.visibleMonth.split("-").map(Number);
    const next = new Date(year, month - 1 + delta, 1);
    state.visibleMonth = `${next.getFullYear()}-${pad(next.getMonth() + 1)}`;
    state.selectedDate = state.visibleMonth === todayISO().slice(0,7) ? todayISO() : state.visibleMonth + "-01";
    render();
  }

  function openDateDrawer(date) {
    if (!date) return;
    detailReturnAction = "";
    detailReturnDate = date;
    pendingDetailFocus = true;
    state.selectedDate = date;
    state.visibleMonth = date.slice(0, 7);
    state.detailOpen = true;
    state.editMode = false;
    clearEditorDrafts();
    render();
  }

  function manageDateDrawerFocus() {
    const drawer = app.querySelector(".date-drawer");
    if (!drawer) return;
    drawer.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDetail();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = getDrawerFocusableElements(drawer);
      if (!focusable.length) {
        event.preventDefault();
        drawer.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    if (!pendingDetailFocus) return;
    pendingDetailFocus = false;
    window.setTimeout(() => {
      const closeButton = drawer.querySelector("[data-action='close-detail']");
      (closeButton || drawer).focus();
    }, 0);
  }

  function getDrawerFocusableElements(drawer) {
    return [...drawer.querySelectorAll("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])")]
      .filter((element) => element.getClientRects().length > 0);
  }

  function handleCalendarKeydown(event, date) {
    const current = parseCalendarDate(date);
    if (!current) return;
    let next = null;
    if (event.key === "ArrowLeft") next = addCalendarDays(current, -1);
    if (event.key === "ArrowRight") next = addCalendarDays(current, 1);
    if (event.key === "ArrowUp") next = addCalendarDays(current, -7);
    if (event.key === "ArrowDown") next = addCalendarDays(current, 7);
    if (event.key === "Home") next = addCalendarDays(current, -((current.getDay() + 6) % 7));
    if (event.key === "End") next = addCalendarDays(current, 6 - ((current.getDay() + 6) % 7));
    if (event.key === "PageUp") next = addCalendarMonths(current, event.shiftKey ? -12 : -1);
    if (event.key === "PageDown") next = addCalendarMonths(current, event.shiftKey ? 12 : 1);
    if (!next) return;
    event.preventDefault();
    focusCalendarDate(formatCalendarDate(next));
  }

  function parseCalendarDate(date) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ""));
    if (!match) return null;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }

  function addCalendarDays(date, amount) {
    const next = new Date(date);
    next.setDate(next.getDate() + amount);
    return next;
  }

  function addCalendarMonths(date, amount) {
    const targetYear = date.getFullYear();
    const targetMonth = date.getMonth() + amount;
    const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
    return new Date(targetYear, targetMonth, Math.min(date.getDate(), lastDay));
  }

  function formatCalendarDate(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function focusCalendarDate(date) {
    state.selectedDate = date;
    state.visibleMonth = date.slice(0, 7);
    render();
    window.setTimeout(() => {
      app.querySelector(`[data-date="${date}"]`)?.focus();
    }, 0);
  }

  function closeDetail() {
    const returnDate = detailReturnDate || state.selectedDate;
    const returnAction = detailReturnAction;
    state.detailOpen = false;
    state.editMode = false;
    clearEditorDrafts();
    render();
    detailReturnDate = "";
    detailReturnAction = "";
    window.setTimeout(() => {
      const target = returnAction ? app.querySelector(`[data-today-edit="${returnAction}"]`) : app.querySelector(`[data-date="${returnDate}"]`);
      (target || app.querySelector("#main-content"))?.focus();
    }, 0);
  }

  function enableSelectedEdit() {
    clearEditorDrafts();
    openAllEditorSections();
    state.editMode = true;
    render();
  }

  function enableSelectedEditorSection(section) {
    clearEditorDrafts();
    openEditorSection(section);
    state.editMode = true;
    render();
  }

  function cancelSelectedEdit() {
    state.editMode = false;
    clearEditorDrafts();
    render();
  }

  function exportJson() {
    const payload = {
      ...buildSnapshot({ includeLegacy: true }),
      exportedAt: new Date().toISOString()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `training-assistant-v2-${todayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function importJson(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const payload = JSON.parse(String(reader.result));
        const hasLegacyPayload = Array.isArray(payload.workouts) || Array.isArray(payload.bodyMetrics);
        const hasSharedPayload = hasSharedRecordPayload(payload);
        if ((!hasLegacyPayload && !hasSharedPayload) || !window.confirm("从备份恢复会更新当前本地数据。继续？")) {
          event.target.value = "";
          return;
        }
        const snapshot = normalizeSnapshot(payload);
        const message = "备份已恢复";
        await commitRecordMutation(() => { state.records = mergeSharedRecords(state.records, snapshot.records); }, message);
        syncAfterLocalSave(message);
      } catch (error) {
        state.message = "备份恢复失败";
        render();
      } finally {
        event.target.value = "";
      }
    };
    reader.readAsText(file);
  }

  function loadSyncConfig() {
    try {
      const raw = window.localStorage.getItem(SYNC_CONFIG_KEY);
      const config = raw ? JSON.parse(raw) : {};
      return {
        apiBase: normalizeSyncApiBase(config.apiBase || DEFAULT_CLOUD_API_BASE),
        timerUrl: normalizeTimerUrl(config.timerUrl || DEFAULT_TIMER_URL),
        token: config.token || "",
        timerToken: config.timerToken || "",
        configProfileId: normalizeSyncProfileId(config.configProfileId || ""),
        profileAccessKey: normalizeSyncProfileAccessKey(config.profileAccessKey || ""),
        lastPullAt: config.lastPullAt || null,
        lastPushAt: config.lastPushAt || null,
        lastSyncAt: config.lastSyncAt || null
      };
    } catch (error) {
      return { apiBase: DEFAULT_CLOUD_API_BASE, timerUrl: DEFAULT_TIMER_URL, token: "", timerToken: "", configProfileId: "", profileAccessKey: "", lastPullAt: null, lastPushAt: null, lastSyncAt: null };
    }
  }

  function saveSyncConfig(config) {
    const next = {
      ...state.syncConfig,
      ...config,
      apiBase: normalizeSyncApiBase(config.apiBase ?? state.syncConfig.apiBase),
      timerUrl: normalizeTimerUrl(config.timerUrl ?? state.syncConfig.timerUrl),
      configProfileId: normalizeSyncProfileId(config.configProfileId ?? state.syncConfig.configProfileId ?? ""),
      profileAccessKey: normalizeSyncProfileAccessKey(config.profileAccessKey ?? state.syncConfig.profileAccessKey ?? "")
    };
    state.syncConfig = next;
    window.localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(next));
  }

  function normalizeSyncApiBase(value) {
    return SyncProfile.normalizeApiBase(value);
  }

  function normalizeTimerUrl(value) {
    return SyncProfile.normalizeTimerUrl(value);
  }

  function normalizeSyncProfileId(value) {
    return SyncProfile.normalizeProfileId(value);
  }

  function normalizeSyncProfileAccessKey(value) {
    return SyncProfile.normalizeAccessKey(value);
  }

  function assertSyncProfileAccessKey(value) {
    return SyncProfile.assertAccessKey(value);
  }

  function generateSyncProfileAccessKey() {
    return SyncProfile.generateAccessKey();
  }

  async function encryptSyncProfilePayload(payload, migrationCode) {
    return SyncProfile.encrypt(payload, migrationCode);
  }

  async function decryptSyncProfilePayload(profile, migrationCode) {
    return SyncProfile.decrypt(profile, migrationCode);
  }

  function createSyncProfilePayload() {
    return {
      schema: "shenke_config_v1",
      exportedAt: new Date().toISOString(),
      apiBase: state.syncConfig.apiBase || DEFAULT_CLOUD_API_BASE,
      timerUrl: state.syncConfig.timerUrl || DEFAULT_TIMER_URL,
      token: state.syncConfig.token || "",
      timerToken: state.syncConfig.timerToken || ""
    };
  }

  function hasCompleteSyncConfig() {
    return Boolean(state.syncConfig?.apiBase && state.syncConfig?.token && state.syncConfig?.timerToken);
  }

  function hasShenkSyncConfig() {
    return Boolean(state.syncConfig?.apiBase && state.syncConfig?.token);
  }

  function parseSyncConfigPayload(payload) {
    return SyncProfile.parseConfigPayload(payload);
  }

  function setSyncPanelMessage(message, isError = false) {
    state.syncStatus.lastResult = isError ? "" : message;
    state.syncStatus.lastError = isError ? message : "";
    state.message = message;
  }

  function getMcpServerUrl() {
    const apiBase = normalizeSyncApiBase(state.syncConfig?.apiBase || DEFAULT_CLOUD_API_BASE);
    return `${apiBase.replace(/\/api\/?$/i, "")}/mcp`;
  }

  function formatPairingExpiry(value) {
    const expiresAt = new Date(value);
    if (Number.isNaN(expiresAt.getTime())) return "10 分钟内有效，仅可使用一次";
    return `${formatLocalDateTime(expiresAt.toISOString())} 前有效，仅可使用一次`;
  }

  async function requestMcpPairingCode() {
    if (state.syncStatus.busy) return;
    state.syncStatus.busy = true;
    state.syncStatus.lastError = "";
    state.mcpPairing = null;
    render();
    try {
      const result = await syncRequest("/mcp/pairing-code", { method: "POST", body: {} });
      state.mcpPairing = {
        code: String(result.pairingCode || ""),
        expiresAt: String(result.expiresAt || "")
      };
      setSyncPanelMessage("一次性配对码已生成");
    } catch (error) {
      setSyncPanelMessage(error.message || "配对码生成失败", true);
    } finally {
      state.syncStatus.busy = false;
      render();
    }
  }

  async function copyTextWithFallback(value, successMessage) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      state.message = successMessage;
    } catch (error) {
      window.prompt("复制以下内容：", value);
      state.message = "浏览器未允许自动复制，已弹出文本";
    }
    render();
  }

  function getAllSharedRecords() {
    return getAllSharedRecordEnvelopes(state.records);
  }

  function getAllSharedRecordEnvelopes(records) {
    const source = records && typeof records === "object" ? records : {};
    return SHARED_ENTITIES.flatMap((entity) => Array.isArray(source[entity]) ? source[entity] : []);
  }

  function bucketSharedRecords(records) {
    const bucket = createEmptySharedRecords();
    (records || []).forEach((record) => {
      if (!record || !SHARED_ENTITIES.includes(record.entity)) return;
      bucket[record.entity].push(record);
    });
    return bucket;
  }

  function getConflictRecords() {
    return getAllSharedRecords().filter((item) => item && item.conflict);
  }

  function getDirtySharedRecords() {
    return getAllSharedRecords().filter((item) => (
      item &&
      SHENK_WRITE_ENTITIES.includes(item.entity) &&
      item.syncState !== "clean" &&
      !item.conflict
    ));
  }

  function getOutboxRecordsToPush() {
    // Committed record state mirrors the transactional outbox. A stale cached
    // subset of outbox rows must not suppress a newly committed operation.
    return getDirtySharedRecords();
  }

  function buildOutboxEntries(records = state.records) {
    return getAllSharedRecordEnvelopes(records).filter((item) => (
      item &&
      SHENK_WRITE_ENTITIES.includes(item.entity) &&
      item.syncState !== "clean" &&
      !item.conflict
    )).map((item) => ({
      key: `${item.entity}:${item.id}`,
      entity: item.entity,
      recordId: item.id,
      operation: item.deletedAt ? "delete" : "upsert",
      baseRevision: item.baseRevision ?? item.revision ?? 0,
      envelope: cloneJson(item),
      createdAt: item.createdAt || new Date().toISOString()
    }));
  }

  async function handleSyncConfigSubmit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    saveSyncConfig({
      apiBase: String(data.get("apiBase") || ""),
      timerUrl: String(data.get("timerUrl") || ""),
      token: String(data.get("token") || ""),
      timerToken: String(data.get("timerToken") || ""),
      configProfileId: state.syncConfig.configProfileId || ""
    });
    const message = "云数据库配置已保存";
    state.syncStatus.lastResult = message;
    state.syncStatus.lastError = "";
    if (hasShenkSyncConfig()) {
      await autoPushDirtyRecords(message);
    }
    render();
  }

  async function deriveSyncProfileIdFromTransferCode(transferCode) {
    return SyncProfile.deriveProfileId(transferCode);
  }

  async function readSyncTransferCode(options = {}) {
    const input = app.querySelector("[data-sync-transfer-code]");
    const transferCode = options.generate
      ? generateSyncProfileAccessKey()
      : assertSyncProfileAccessKey(input?.value || state.syncConfig.profileAccessKey);
    return {
      transferCode,
      profileId: await deriveSyncProfileIdFromTransferCode(transferCode)
    };
  }

  async function saveEncryptedSyncProfile() {
    try {
      if (!hasCompleteSyncConfig()) {
        throw new Error("请先保存 API 地址、身刻访问密钥和计时器访问密钥。");
      }
      const { profileId, transferCode } = await readSyncTransferCode({ generate: true });
      const profile = await encryptSyncProfilePayload(createSyncProfilePayload(), transferCode);
      await syncRequest(`/sync-profiles/${encodeURIComponent(profileId)}`, {
        method: "PUT",
        body: { profile, profileAccessKey: transferCode }
      });
      saveSyncConfig({ configProfileId: profileId, profileAccessKey: transferCode });
      setSyncPanelMessage("迁移码已生成，复制这段码到新浏览器后点击“读取迁移码”。");
    } catch (error) {
      setSyncPanelMessage(error.message || "加密配置档案保存失败", true);
    }
    render();
  }

  async function loadEncryptedSyncProfile() {
    try {
      const { profileId, transferCode } = await readSyncTransferCode();
      const result = await syncRequest(`/sync-profiles/${encodeURIComponent(profileId)}`, {
        method: "GET",
        auth: false,
        headers: { "X-Shenke-Profile-Key": transferCode }
      });
      const config = await decryptSyncProfilePayload(result.profile, transferCode);
      saveSyncConfig({
        ...config,
        configProfileId: profileId,
        profileAccessKey: transferCode,
        lastPullAt: null,
        lastPushAt: null,
        lastSyncAt: null
      });
      setSyncPanelMessage("迁移码已验证，配置已读取。现在可以进行云端同步。");
    } catch (error) {
      setSyncPanelMessage(error.message || "加密配置档案读取失败", true);
    }
    render();
  }


  function getTimerConfigPayload() {
    return {
      apiBase: state.syncConfig.apiBase || DEFAULT_CLOUD_API_BASE,
      cloudApiBase: state.syncConfig.apiBase || DEFAULT_CLOUD_API_BASE,
      timerToken: state.syncConfig.timerToken || "",
      token: state.syncConfig.timerToken || "",
      movementDemo: Boolean(moves?.ready),
      hostOrigin: window.location.origin === "null" ? "" : window.location.origin
    };
  }

  function getFrameTargetOrigin(frame) {
    try {
      const origin = new URL(frame.getAttribute("src") || frame.src, window.location.href).origin;
      return origin === "null" ? "*" : origin;
    } catch (error) {
      return window.location.origin;
    }
  }

  function sendTimerConfigToFrame(frame) {
    if (!frame?.contentWindow) return;
    frame.contentWindow.postMessage({
      type: "shenke.timer.config",
      payload: getTimerConfigPayload()
    }, getFrameTargetOrigin(frame));
  }

  async function testSyncConnection() {
    await runSyncTask(async () => {
      const result = await syncRequest("/health", { method: "GET", auth: false });
      state.syncStatus.lastResult = result.ok ? `连接正常：${new URL(state.syncConfig.apiBase || DEFAULT_CLOUD_API_BASE).host}` : "连接返回异常";
      state.syncStatus.lastError = "";
    });
  }

  async function syncNow() {
    await runSyncTask(async () => {
      await doPullCloudRecords();
      await doPushDirtyRecords();
      await doPullCloudRecords();
      const now = new Date().toISOString();
      saveSyncConfig({ lastSyncAt: now });
      state.syncStatus.lastResult = "云端读写完成";
      state.syncStatus.lastError = "";
    });
  }

  async function pullCloudRecords(options = {}) {
    const shouldRender = !options.silent;
    await runSyncTask(async () => {
      await doPullCloudRecords();
    }, shouldRender);
  }

  async function pushDirtyRecords(options = {}) {
    const shouldRender = !options.silent;
    await runSyncTask(async () => {
      await doPushDirtyRecords();
    }, shouldRender);
  }

  async function autoPushDirtyRecords(localMessage) {
    if (!hasShenkSyncConfig()) {
      clearAutoPushRetry();
      state.syncStatus.lastError = "云同步未配置，已仅保存到本地";
      state.syncStatus.lastResult = "";
      state.message = `${localMessage}（仅本地）`;
      return;
    }
    if (state.syncStatus.busy) {
      state.message = `${localMessage}，云端稍后同步`;
      scheduleAutoPushRetry(localMessage, 1200, false);
      return;
    }

    await pushDirtyRecords({ silent: true });
    if (state.syncStatus.lastError) {
      state.message = `${localMessage}，云端同步失败`;
      scheduleAutoPushRetry(localMessage);
      return;
    }
    if (getConflictRecords().length) {
      state.message = `${localMessage}，存在待处理冲突`;
      return;
    }
    if (getDirtySharedRecords().length) {
      state.message = `${localMessage}，云端稍后同步`;
      scheduleAutoPushRetry(localMessage, 1200, false);
      return;
    }
    clearAutoPushRetry();
    state.message = `${localMessage}，已同步云端`;
  }

  function scheduleAutoPushRetry(localMessage, overrideDelay = null, countAsFailure = true) {
    if (autoPushRetryTimer || !hasShenkSyncConfig()) return;
    const delay = overrideDelay ?? AUTO_PUSH_RETRY_DELAYS[Math.min(autoPushRetryCount, AUTO_PUSH_RETRY_DELAYS.length - 1)];
    if (countAsFailure) autoPushRetryCount += 1;
    state.syncStatus.retryAt = new Date(Date.now() + delay).toISOString();
    persistEntityStoreRetryAt(state.syncStatus.retryAt);
    autoPushRetryTimer = window.setTimeout(async () => {
      autoPushRetryTimer = null;
      state.syncStatus.retryAt = "";
      await autoPushDirtyRecords(localMessage);
      render();
    }, delay);
  }

  async function persistEntityStoreRetryAt(nextAttemptAt) {
    const entries = buildOutboxEntries();
    if (!entries.length) return;
    try {
      await EntityStore.scheduleRetry(entries, nextAttemptAt);
      const outbox = await EntityStore.loadOutbox();
      if (Array.isArray(outbox)) state.outbox = outbox;
    } catch (error) {
      // Retry scheduling remains usable in memory even when IndexedDB is unavailable.
    }
  }

  function clearAutoPushRetry() {
    if (autoPushRetryTimer) {
      window.clearTimeout(autoPushRetryTimer);
      autoPushRetryTimer = null;
    }
    autoPushRetryCount = 0;
    state.syncStatus.retryAt = "";
  }

  async function doPullCloudRecords() {
    const watermarkKey = `committed-pull-v2:${state.syncConfig.apiBase}`;
    const reconciliationKey = `cross-client-w2:${state.syncConfig.apiBase}`;
    // A new key safely reconciles records skipped by the old response-time cursor.
    const reconciled = state.entityStoreAvailable ? await EntityStore.getMetaValue(reconciliationKey) : false;
    const since = reconciled ? await EntityStore.getMetaValue(watermarkKey) : null;
    const records = [];
    let cursor = null;
    let result = null;
    let pageCount = 0;
    do {
      result = await syncRequest("/records/query", {
        body: {
          contractVersion: SHARED_CONTRACT_VERSION,
          deviceId: getDeviceId(),
          since,
          entities: SHARED_ENTITIES.filter(entity => entity !== "status_checkins" && !COACH_ENTITIES.includes(entity)),
          limit: 200,
          cursor
        }
      });
      records.push(...(Array.isArray(result.records) ? result.records : []));
      cursor = result.nextCursor || null;
      pageCount += 1;
      if (pageCount > 100 && cursor) throw new Error("云端增量记录过多，请稍后重试。");
    } while (cursor);
    const now = result?.serverTime || new Date().toISOString();
    const checkinKey = `status-checkins-v2:${state.syncConfig.apiBase}`;
    const checkinSince = state.entityStoreAvailable ? await EntityStore.getMetaValue(checkinKey) : null;
    let checkinCursor = null, checkinTime = checkinSince, checkinPages = 0;
    do {
      const page = await syncRequest("/records/query", { body: {
        contractVersion: "2.0", deviceId: getDeviceId(), entities: ["status_checkins"],
        since: checkinSince, cursor: checkinCursor, limit: 200
      } });
      records.push(...(page.records || []).filter(item => item.entity === "status_checkins"));
      checkinTime = page.serverTime || checkinTime;
      checkinCursor = page.nextCursor || null;
      if (++checkinPages > 100 && checkinCursor) throw new Error("晨起状态增量过多，请稍后重试");
    } while (checkinCursor);
    // This stream has its own watermark so existing clients also receive historical results.
    const coachKey = `coach-v2-u7:${state.syncConfig.apiBase}`;
    const coachSince = state.entityStoreAvailable ? await EntityStore.getMetaValue(coachKey) : null;
    let coachCursor = null, coachTime = coachSince, coachPages = 0;
    do {
      const page = await syncRequest("/records/query", { body: {
        contractVersion: "2.0", deviceId: getDeviceId(), entities: COACH_ENTITIES,
        since: coachSince, cursor: coachCursor, limit: 200
      } });
      records.push(...(page.records || []).filter(item => COACH_ENTITIES.includes(item.entity)));
      coachTime = page.serverTime || coachTime;
      coachCursor = page.nextCursor || null;
      if (++coachPages > 100 && coachCursor) throw new Error("教练记录增量过多，请稍后重试");
    } while (coachCursor);
    await commitRecordMutation(() => {
      if (records.length) state.records = mergeSharedRecords(state.records, recordsArrayToBucket(records), { source: "cloud" });
    }, null, { [watermarkKey]: now, [reconciliationKey]: true,
      ...(checkinTime ? { [checkinKey]: checkinTime } : {}), ...(coachTime ? { [coachKey]: coachTime } : {}) });
    const draftableTimers = countDraftableTimerSessions();
    state.syncStatus.lastResult = `已读取 ${records.length} 条云端记录${draftableTimers ? `，${draftableTimers} 条计时器记录可补训练` : ""}`;
    state.syncStatus.lastError = "";
    saveSyncConfig({ lastPullAt: now, lastSyncAt: now });
  }

  async function doPushDirtyRecords() {
    await recordMutationTail;
    // Visit each initially queued key once; edits made during this run stay queued.
    const pending = getOutboxRecordsToPush();
    if (pending.some(item => !["1.0", "2.0"].includes(item.contractVersion))) throw new Error("本地记录契约版本不支持，未发送");
    const batches = [];
    for (const version of ["1.0", "2.0"]) {
      const keys = pending.filter(item => item.contractVersion === version).map(item => `${item.entity}:${item.id}`);
      for (let offset = 0; offset < keys.length; offset += SYNC_BATCH_SIZE) batches.push({ version, keys: new Set(keys.slice(offset, offset + SYNC_BATCH_SIZE)) });
    }
    let accepted = 0, conflicts = 0, rejected = 0;
    for (const batch of batches) {
      await recordMutationTail;
      const records = cloneJson(getOutboxRecordsToPush().filter(item => item.contractVersion === batch.version && batch.keys.has(`${item.entity}:${item.id}`)));
      if (!records.length) continue;
      if (state.entityStoreAvailable) await EntityStore.assertCurrent(records);
      const result = await syncRequest("/records/upsert", {
        body: {
          contractVersion: batch.version,
          deviceId: getDeviceId(),
          records: records.map(toWireRecord)
        }
      });
      const sentKeys = new Set(records.map(item => `${item.entity}:${item.id}`));
      const validAccepted = (result.accepted || []).filter(item => Number.isInteger(item.revision) && item.revision > 0 && sentKeys.has(`${item.entity}:${item.id}`));
      const validConflicts = (result.conflicts || []).filter(item => sentKeys.has(`${item.entity}:${item.id}`));
      const acknowledged = new Set([...validAccepted, ...validConflicts.filter(item => item.serverRecord)].map(item => `${item.entity}:${item.id}`));
      await commitRecordMutation(() => {
        markAcceptedRecords(validAccepted, records);
        markConflictRecords(validConflicts, records);
      });
      accepted += validAccepted.length;
      conflicts += validConflicts.filter(item => item.serverRecord).length;
      rejected += records.filter(item => !acknowledged.has(`${item.entity}:${item.id}`)).length;
    }
    // Earlier batches are durable even when a later batch fails or rejects items.
    clearAutoPushRetry();
    const now = new Date().toISOString();
    saveSyncConfig({ lastPushAt: now, lastSyncAt: now });
    state.syncStatus.lastResult = `已写入 ${accepted} 条，冲突 ${conflicts} 条`;
    state.syncStatus.lastError = "";
    if (rejected) throw new Error(`云端有 ${rejected} 条拒绝或未确认，已保留本地待重试`);
  }

  function toWireRecord(item) {
    const wire = { ...item };
    for (const key of ["syncState", "lastSyncedAt", "conflict", "localChangeId"]) delete wire[key];
    return { ...wire, contractVersion: item.contractVersion || SHARED_CONTRACT_VERSION,
      baseRevision: item.baseRevision ?? item.revision ?? 0, revision: item.revision || 1,
      deviceId: item.deviceId || getDeviceId(), deletedAt: item.deletedAt || null };
  }

  async function runSyncTask(task, shouldRender = true) {
    if (state.syncStatus.busy) return;
    state.syncStatus.busy = true;
    state.syncStatus.lastError = "";
    if (shouldRender) render();
    try {
      await task();
    } catch (error) {
      state.syncStatus.lastError = error.message || "云端读写失败";
      state.syncStatus.lastResult = "";
      await recordEntityStoreFailure(state.syncStatus.lastError);
    } finally {
      state.syncStatus.busy = false;
      if (shouldRender) render();
    }
  }

  async function syncRequest(path, options = {}) {
    const apiBase = normalizeSyncApiBase(state.syncConfig.apiBase);
    if (!apiBase) throw new Error("请先填写云数据库 API 地址");
    const headers = { "Content-Type": "application/json" };
    const needsAuth = options.auth !== false;
    if (needsAuth) {
      if (!state.syncConfig.token) throw new Error("请先填写身刻访问密钥");
      headers.Authorization = `Bearer ${state.syncConfig.token}`;
    }
    Object.assign(headers, options.headers || {});
    headers["X-Shenke-Device-Id"] = getDeviceId();
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), SYNC_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${apiBase}${path}`, {
        method: options.method || "POST", headers, signal: controller.signal,
        ...(options.job ? { cache: "no-store", redirect: "error" } : {}),
        body: options.body ? JSON.stringify(options.body) : undefined
      });
      const text = await response.text();
      let payload = null;
      try {
        payload = text ? JSON.parse(text) : {};
      } catch (error) {
        throw new Error(`云端返回非 JSON：${response.status}`);
      }
      if (!response.ok || (payload.ok === false && !(options.job && ["RUNNING", "FAILED"].includes(payload.state)))) {
        throw new Error(payload.error || `请求失败：${response.status}`);
      }
      return payload;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function recordsArrayToBucket(records) {
    const bucket = createEmptySharedRecords();
    records.forEach((item) => {
      if (!item || !SHARED_ENTITIES.includes(item.entity)) return;
      bucket[item.entity].push({
        ...item,
        syncState: "clean",
        lastSyncedAt: item.updatedAt || new Date().toISOString()
      });
    });
    return bucket;
  }

  function recordOperationIdentity(record) {
    return record.localChangeId || JSON.stringify({ data: record.data, deletedAt: record.deletedAt, revision: record.revision, updatedAt: record.updatedAt });
  }

  function markAcceptedRecords(accepted, sentRecords) {
    const now = new Date().toISOString();
    const sent = new Map(sentRecords.map(item => [`${item.entity}:${item.id}`, item]));
    accepted.forEach((item) => {
      if (!item || !SHARED_ENTITIES.includes(item.entity)) return;
      const list = state.records[item.entity] || [];
      const record = list.find((entry) => entry.id === item.id);
      const original = sent.get(`${item.entity}:${item.id}`);
      if (!record || !original || record.conflict || record.revision > (item.revision || 0)) return;
      const isCurrent = recordOperationIdentity(record) === recordOperationIdentity(original);
      record.revision = Math.max(item.revision || 0, record.revision);
      record.baseRevision = record.revision;
      record.lastSyncedAt = item.updatedAt || now;
      if (isCurrent) {
        record.updatedAt = item.updatedAt || record.updatedAt;
        record.syncState = "clean";
        record.conflict = null;
      }
    });
  }

  function markConflictRecords(conflicts, sentRecords) {
    const keys = new Set(sentRecords.map(item => `${item.entity}:${item.id}`));
    conflicts.forEach((item) => {
      if (!item || !item.serverRecord || !keys.has(`${item.entity}:${item.id}`) || !SHARED_ENTITIES.includes(item.entity)) return;
      const list = state.records[item.entity] || [];
      const record = list.find((entry) => entry.id === item.id);
      if (!record) return;
      if (record.conflict) {
        Object.assign(record, updatePullConflict(record, item.serverRecord));
      } else if (item.serverRecord.revision >= record.revision) {
        Object.assign(record, buildPullConflict(record, item.serverRecord));
        record.conflict.reason = item.reason || "server_revision_newer";
      }
    });
  }

  async function resolveConflictsWithCloud() {
    const conflicts = getConflictRecords();
    if (!conflicts.length) return;
    if (!window.confirm(`使用云端版本替换 ${conflicts.length} 条冲突记录？`)) return;
    await commitRecordMutation(() => conflicts.forEach((old) => {
      const record = state.records[old.entity].find(item => item.id === old.id);
      if (!record?.conflict || JSON.stringify(record.conflict) !== JSON.stringify(old.conflict)) return;
      const serverRecord = record.conflict?.serverRecord;
      const normalized = normalizeSharedEnvelope(record.entity, serverRecord);
      if (!normalized) return;
      normalized.syncState = "clean";
      normalized.lastSyncedAt = normalized.updatedAt || new Date().toISOString();
      normalized.conflict = null;
      state.records[record.entity] = (state.records[record.entity] || [])
        .filter((item) => item.id !== normalized.id)
        .concat(normalized)
        .sort(compareSharedEnvelopes);
    }));
    state.syncStatus.lastResult = "已使用云端版本处理冲突";
    state.syncStatus.lastError = "";
    render();
  }

  async function resolveConflictsWithLocal() {
    const conflicts = getConflictRecords();
    if (!conflicts.length) return;
    if (!window.confirm(`使用本地版本覆盖 ${conflicts.length} 条云端冲突记录？`)) return;
    const now = new Date().toISOString();
    await commitRecordMutation(() => conflicts.forEach((old) => {
      const record = state.records[old.entity].find(item => item.id === old.id);
      if (!record?.conflict || JSON.stringify(record.conflict) !== JSON.stringify(old.conflict)) return;
      const serverRevision = toNullableNumber(record.conflict?.serverRecord?.revision);
      const local = record.conflict.localRecord;
      if (local) Object.assign(record, cloneJson(local));
      if (serverRevision) record.revision = record.baseRevision = serverRevision;
      record.updatedAt = now;
      if (record.data) record.data.updatedAt = now;
      record.syncState = "dirty";
      record.conflict = null;
    }));
    state.syncStatus.lastResult = "已标记本地版本覆盖，下一次写入云端生效";
    state.syncStatus.lastError = "";
    render();
  }

  function refreshLegacyCachesFromSharedRecords() {
    state.workouts = deriveLegacyWorkoutsFromSharedRecords(state.records);
    state.bodyMetrics = deriveLegacyMetricsFromSharedRecords(state.records);
  }

  function deriveLegacyWorkoutsFromSharedRecords(records) {
    const source = normalizeSharedRecords(records);
    return normalizeWorkouts(source.training_logs.map(trainingLogEnvelopeToWorkout).filter(Boolean));
  }

  function deriveLegacyMetricsFromSharedRecords(records) {
    const source = normalizeSharedRecords(records);
    return normalizeBodyMetrics(source.body_metrics.map(bodyMetricEnvelopeToLegacy).filter(Boolean));
  }

  function formatLocalDateTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value || "");
    return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function formatTimeOnly(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function getRecommendation(date, sourceWorkouts = state.workouts) {
    const suggestion = date === todayISO() && coach?.currentReview(date)?.localSuggestion;
    if (suggestion?.date === date && typeof suggestion.title === "string" && suggestion.title.trim()
      && Object.hasOwn(SHARED_TO_LEGACY_TYPE, suggestion.trainingType) && !getEffectivePlanForDate(date) && !getWorkoutByDate(date)) {
      return { type: toLegacyTrainingType(suggestion.trainingType), title: suggestion.title, coach: true,
        label: "今日建议", sourceLabel: "身刻教练", minutes: Number.isFinite(suggestion.estimatedMinutes) ? suggestion.estimatedMinutes : null,
        reasons: [String(suggestion.reason || "参考当天记录生成，按自己的状态调整。")] };
    }
    if (!window.ShenkeRecommendationEngine) {
      return {
        type: "easyWalk",
        label: "基础建议",
        title: "普通走",
        minutes: 35,
        reasons: ["建议模块暂未载入，先保持轻松活动。"],
        sourceLabel: "本地规则"
      };
    }
    const records = sourceWorkouts === state.workouts
      ? sourceWorkouts.filter(item => item.countsTowardTraining !== false && item.calendarVisible !== false) : sourceWorkouts;
    return window.ShenkeRecommendationEngine.getRecommendation(date, records, state.bodyMetrics);
  }

  function getWindowWorkouts(date, days) {
    return getWindowWorkoutsFrom(state.workouts, date, days);
  }

  function getWindowWorkoutsFrom(sourceWorkouts, date, days) {
    const end = parseIsoDate(date);
    const start = new Date(end);
    start.setDate(end.getDate() - days + 1);
    return sourceWorkouts.filter((item) => {
      const itemDate = parseIsoDate(item.date);
      return itemDate >= start && itemDate <= end;
    });
  }

  function getWorkoutByDate(date) {
    return getWorkoutsByDate(date)[0] || null;
  }

  function getMetricByDate(date) {
    return state.bodyMetrics.filter(item => item.date === date).sort((a, b) =>
      Number(b.context === "morning") - Number(a.context === "morning") || String(b.observedAt || b.createdAt || "").localeCompare(String(a.observedAt || a.createdAt || "")))[0] || null;
  }

  function getWorkoutsByDate(date) {
    return state.workouts.filter((item) => item.date === date && item.calendarVisible !== false).sort((a, b) => {
      const left = a.createdAt || a.updatedAt || "";
      const right = b.createdAt || b.updatedAt || "";
      return left.localeCompare(right);
    });
  }

  function getPlanItemsByDate(date) {
    return (state.records.daily_plan_items || [])
      .filter((item) => !item.deletedAt && item.data?.date === date)
      .sort(comparePlanEnvelopesByRecency);
  }

  function getPlanAdjustmentsByDate(date) {
    return (state.records.plan_adjustments || [])
      .filter((item) => !item.deletedAt && item.data?.date === date)
      .sort(comparePlanEnvelopesByRecency);
  }

  function comparePlanEnvelopesByRecency(a, b) {
    const timeComparison = getPlanEnvelopeEffectiveTime(a).localeCompare(getPlanEnvelopeEffectiveTime(b));
    if (timeComparison) return timeComparison;
    const revisionComparison = (a.revision || 0) - (b.revision || 0);
    if (revisionComparison) return revisionComparison;
    const createdComparison = String(a.createdAt || a.data?.createdAt || "")
      .localeCompare(String(b.createdAt || b.data?.createdAt || ""));
    return createdComparison || String(a.id || "").localeCompare(String(b.id || ""));
  }

  function getPlanEnvelopeEffectiveTime(envelope) {
    const data = envelope?.data || {};
    return String(
      data.adjustedAt
      || data.adjusted_at
      || data.updatedAt
      || data.updated_at
      || envelope?.updatedAt
      || data.createdAt
      || data.created_at
      || envelope?.createdAt
      || ""
    );
  }

  function getTimerSessionsForDate(date) {
    return (state.records.timer_sessions || [])
      .filter((item) => !item.deletedAt && item.data?.date === date)
      .sort(compareTimerSessionsForDate);
  }

  function compareTimerSessionsForDate(a, b) {
    return String(a.data?.startedAt || a.updatedAt || "").localeCompare(String(b.data?.startedAt || b.updatedAt || ""));
  }

  function getAllTimerSessions() {
    return (state.records.timer_sessions || [])
      .filter((item) => !item.deletedAt)
      .sort((a, b) => String(b.data?.startedAt || b.updatedAt || "").localeCompare(String(a.data?.startedAt || a.updatedAt || "")));
  }

  function getFilteredTimerSessions() {
    const filters = state.timerFilters;
    const statusFilter = normalizeTimerStatusFilter(filters.status);
    return getAllTimerSessions().filter((item) => {
      const data = item.data || {};
      const handling = getTimerSessionHandling(item);
      if (filters.date && data.date !== filters.date) return false;
      if (filters.type !== "all" && data.trainingType !== filters.type) return false;
      if (statusFilter !== "all" && handling.action !== statusFilter) return false;
      return true;
    });
  }

  function normalizeTimerStatusFilter(value) {
    if (["pending", "converted", "linked", "ignored"].includes(value)) return "all";
    return ["all", "draftable", "logged", "support", "short", "fact"].includes(value) ? value : "all";
  }

  function getSelectedTimerSession(sessions = getFilteredTimerSessions()) {
    const selectedId = state.timerFilters.selectedSessionId;
    return sessions.find((item) => item.data?.id === selectedId || item.id === selectedId) || sessions[0] || null;
  }

  function getTimerTypeOptions() {
    const observed = new Set(getAllTimerSessions().map((item) => item.data?.trainingType).filter(Boolean));
    const defaultTypes = ["warmup", "stretch", "recovery", "strength", "indoor_cardio", "travel_strength", "seat_recovery", "easy_walk", "quality_walk"];
    const values = ["all", ...defaultTypes, ...Array.from(observed).filter((value) => !defaultTypes.includes(value)).sort()];
    return values.map((value) => [value, value === "all" ? "全部类型" : getTimerTypeMeta(value).label]);
  }

  function getTimerTypeMeta(type) {
    const value = normalizeTimerTrainingType(type);
    if (TIMER_TYPE_META[value]) {
      return {
        ...TIMER_TYPE_META[value],
        label: TIMER_TYPE_DISPLAY_LABELS[value] || TIMER_TYPE_META[value].label
      };
    }
    const legacyType = toLegacyTrainingType(value);
    return {
      label: TYPE_META[legacyType]?.label || "其他",
      legacyType,
      defaultRole: "note",
      canConvert: false
    };
  }

  function getTimerSessionTitle(session) {
    const title = cleanUserRoutineName(session.title || session.routineTitle || session.routineName);
    const variant = cleanUserRoutineName(session.routineVariant || session.routine_variant);
    if (title && variant) return `${title} · ${variant}`;
    if (title) return title;
    const routine = getRoutineDisplayMeta(session);
    if (routine?.label) return routine.label;
    return getTimerTypeMeta(session.trainingType || session.type).label || "计时器记录";
  }

  function getRoutineDisplayMeta(source) {
    const routineId = typeof source === "string" ? source : source?.routineId || source?.routine_id || "";
    if (ROUTINE_DISPLAY_META[routineId]) return ROUTINE_DISPLAY_META[routineId];
    const title = typeof source === "string" ? "" : source?.routineTitle || source?.routine_title || source?.routineName || source?.title || "";
    if (ROUTINE_DISPLAY_META[title]) return ROUTINE_DISPLAY_META[title];
    return null;
  }

  function getRoutineVariantLabel(source) {
    const explicit = cleanUserRoutineName(typeof source === "string" ? "" : source?.routineVariant || source?.routine_variant);
    if (explicit) return explicit;
    const routine = getRoutineDisplayMeta(source);
    if (routine?.variant) return routine.variant;
    const routineId = typeof source === "string" ? source : source?.routineId || source?.routine_id || "";
    if (routineId.includes("_quick_")) return "简版";
    if (routineId.includes("_full_")) return "完整版";
    return "";
  }

  function getPlanItemDisplayTitle(data) {
    const routine = getRoutineDisplayMeta(data);
    if (routine?.label) return routine.label;
    const title = cleanUserRoutineName(data.title || data.name);
    if (title) return title;
    if (data.trainingType || data.type) return getTimerTypeMeta(data.trainingType || data.type).label;
    return "";
  }

  function cleanUserRoutineName(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    if (ROUTINE_DISPLAY_META[text]) return ROUTINE_DISPLAY_META[text].label;
    const cleaned = text
      .replace(/\s*[（(]?\s*(?:v|版本)\s*\d+(?:[._]\d+)*\s*[)）]?/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    return isInternalIdentifierText(cleaned) ? "" : cleaned;
  }

  function isInternalIdentifierText(value) {
    const text = String(value || "").trim();
    if (!text) return false;
    return /^routine_/i.test(text) || /^[a-z]+(?:_[a-z0-9]+)+$/i.test(text) || /\bv\d+(?:[._]\d+)*\b/i.test(text);
  }

  function formatPublicNotes(value) {
    const raw = Array.isArray(value) ? value.join("；") : String(value || "");
    return raw
      .split(/[；;\n]/)
      .map((item) => item.trim())
      .filter((item) => item && !/routine(?:Id|Version)?\s*[:：]/i.test(item))
      .filter((item) => item && !/completion\s*[:：]/i.test(item))
      .filter((item) => item && !isInternalIdentifierText(item))
      .join("；");
  }

  function getTimerSessionHandling(envelope) {
    const session = envelope?.data || envelope || {};
    const linkedLog = getTrainingLogForTimerSession(session.id);
    if (linkedLog) {
      const targetTrainingLogId = linkedLog.data?.id || linkedLog.trainingLogId || null;
      return {
        action: "logged",
        label: TIMER_LINK_ACTION_META.logged,
        role: "main",
        roleLabel: TIMER_LINK_ROLE_META.main,
        targetTrainingLogId,
        link: null
      };
    }
    if (!isTimerSessionCalendarVisible(session) || !timerSessionCountsTowardTraining(session)) {
      return {
        action: "fact",
        label: TIMER_LINK_ACTION_META.fact,
        role: "note",
        roleLabel: TIMER_LINK_ROLE_META.note,
        targetTrainingLogId: null,
        link: null
      };
    }
    if (isShortTimerSession(session)) {
      return {
        action: "short",
        label: TIMER_LINK_ACTION_META.short,
        role: "note",
        roleLabel: TIMER_LINK_ROLE_META.note,
        targetTrainingLogId: null,
        link: null
      };
    }
    if (!canDraftTimerSessionTraining(session)) {
      const role = getTimerTypeMeta(session.trainingType).defaultRole;
      return {
        action: role === "main" ? "fact" : "support",
        label: TIMER_LINK_ACTION_META[role === "main" ? "fact" : "support"],
        role,
        roleLabel: TIMER_LINK_ROLE_META[role],
        targetTrainingLogId: null,
        link: null
      };
    }
    return {
      action: "draftable",
      label: TIMER_LINK_ACTION_META.draftable,
      role: getTimerTypeMeta(session.trainingType).defaultRole,
      roleLabel: TIMER_LINK_ROLE_META[getTimerTypeMeta(session.trainingType).defaultRole],
      targetTrainingLogId: null,
      link: null
    };
  }

  function isShortTimerSession(session) {
    return toNullableNumber(session?.actualSeconds) !== null && toNullableNumber(session.actualSeconds) < 60;
  }

  function canConvertTimerSession(session) {
    if (!isConfirmableTimerSession(session)) return false;
    if (!isTimerSessionCalendarVisible(session) || !timerSessionCountsTowardTraining(session)) return false;
    const seconds = toNullableNumber(session.actualSeconds) || 0;
    if (seconds < 60) return false;
    const meta = getTimerTypeMeta(session.trainingType);
    if (seconds < 300) return false;
    return Boolean(meta.canConvert);
  }

  function canDraftTimerSessionTraining(session) {
    return canConvertTimerSession(session);
  }

  function getTimerSessionRoutineData(session) {
    const routineId = session?.routineId || session?.routine_id;
    if (!routineId) return null;
    return findSharedRecordById("routine_templates", routineId)?.data || null;
  }

  function isTimerSessionCalendarVisible(session) {
    return session?.calendarVisible === true;
  }

  function timerSessionCountsTowardTraining(session) {
    return session?.countsTowardTraining === true;
  }

  function dateWithinDays(date, endDate, days) {
    if (!isIsoDate(date) || !isIsoDate(endDate)) return false;
    const item = parseIsoDate(date);
    const end = parseIsoDate(endDate);
    const start = new Date(end);
    start.setDate(end.getDate() - days + 1);
    return item >= start && item <= end;
  }

  function timerSessionMatchScore(envelope, date) {
    const data = envelope.data || {};
    const plans = getPlanItemsByDate(date).map((item) => item.data || {});
    if (data.dailyPlanItemId && plans.some((item) => item.id === data.dailyPlanItemId)) return 0;
    if (data.routineId && plans.some((item) => item.routineId === data.routineId)) return 1;
    if (data.trainingType && plans.some((item) => item.trainingType === data.trainingType)) return 2;
    return 3;
  }

  function countDraftableTimerSessions() {
    return (state.records.timer_sessions || []).filter((item) => (
      !item.deletedAt &&
      isConfirmableTimerSession(item.data) &&
      getTimerSessionHandling(item).action === "draftable"
    )).length;
  }

  function findTimerSessionById(id) {
    return (state.records.timer_sessions || []).find((item) => item.data?.id === id || item.id === id) || null;
  }

  function getTrainingLogForTimerSession(sessionId) {
    if (!sessionId) return null;
    const sharedLog = (state.records.training_logs || []).find((item) => (
      !item.deletedAt &&
      (item.data?.timerSessionId === sessionId || (Array.isArray(item.data?.timerSessionIds) && item.data.timerSessionIds.includes(sessionId)))
    ));
    if (sharedLog) return sharedLog;
    return state.workouts.find((item) => item.timerSessionId === sessionId || (Array.isArray(item.timerSessionIds) && item.timerSessionIds.includes(sessionId))) || null;
  }

  function isConfirmableTimerSession(session) {
    if (!session) return false;
    const completion = String(session.completion || "").toLowerCase();
    return completion === "completed" || completion === "stopped";
  }

  function getTimerCompletionLabel(completion) {
    const value = String(completion || "").toLowerCase();
    if (value === "completed") return "已完成";
    if (value === "stopped") return "已停止";
    if (value === "skipped") return "已跳过";
    return completion || "计时";
  }

  function recentWorkouts(limit) {
    const records = [...state.workouts].sort((a, b) => b.date.localeCompare(a.date));
    return Number.isFinite(limit) ? records.slice(0, limit) : records;
  }

  function formatDuration(seconds) {
    if (!seconds) return "";
    const totalSeconds = Math.round(Number(seconds));
    const minutes = Math.floor(totalSeconds / 60);
    const remain = totalSeconds % 60;
    if (minutes >= 60) {
      return `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(remain)}`;
    }
    return `${minutes}:${pad(remain)}`;
  }

  function getPace(record) {
    const pace = record.avgPaceSecPerKm || (record.durationSec && record.distanceKm ? Math.round(record.durationSec / record.distanceKm) : null);
    if (!pace) return "";
    return `${Math.floor(pace / 60)}'${pad(pace % 60)}"`;
  }

  function toSharedTrainingType(type) {
    const value = String(type || "").trim();
    const alias = TRAINING_TYPE_ALIASES[value] || TRAINING_TYPE_ALIASES[value.replace(/-/g, "_")];
    if (alias) return alias;
    if (LEGACY_TO_SHARED_TYPE[value]) return LEGACY_TO_SHARED_TYPE[value];
    if (SHARED_TO_LEGACY_TYPE[value]) return value;
    return "easy_walk";
  }

  function normalizeTimerTrainingType(type) {
    const value = String(type || "").trim();
    if (!value) return "easy_walk";
    const alias = TRAINING_TYPE_ALIASES[value] || TRAINING_TYPE_ALIASES[value.replace(/-/g, "_")];
    if (alias) return alias;
    if (TIMER_TYPE_META[value]) return value;
    if (LEGACY_TO_SHARED_TYPE[value]) return LEGACY_TO_SHARED_TYPE[value];
    if (SHARED_TO_LEGACY_TYPE[value]) return value;
    return value;
  }

  function defaultTimerLinkRole(roleOrType) {
    if (TIMER_LINK_ROLE_META[roleOrType]) return roleOrType;
    return getTimerTypeMeta(roleOrType).defaultRole || "note";
  }

  function toLegacyTrainingType(type) {
    const value = String(type || "").trim();
    if (TYPE_META[value]) return value;
    const alias = TRAINING_TYPE_ALIASES[value] || TRAINING_TYPE_ALIASES[value.replace(/-/g, "_")];
    return SHARED_TO_LEGACY_TYPE[alias || value] || "easyWalk";
  }

  function toSharedCompletionStatus(status, sharedType) {
    if (sharedType === "rest" && status === "skipped") return "rested";
    return LEGACY_TO_SHARED_STATUS[status] || status || "completed";
  }

  function toLegacyCompletionStatus(status, legacyType) {
    const next = SHARED_TO_LEGACY_STATUS[status] || status || "completed";
    return getStatusForType(legacyType, next);
  }

  function normalizeLegacyFatigue(value) {
    if (FATIGUE_META[value]) return value;
    return sharedFatigueToLegacy(value);
  }

  function normalizeSharedFatigue(value) {
    if (FATIGUE_META[value]) return legacyFatigueToShared(value);
    return clamp(Math.round(toNullableNumber(value) || 2), 1, 4);
  }

  function legacyFatigueToShared(value) {
    return LEGACY_FATIGUE_TO_SHARED[value] || 2;
  }

  function sharedFatigueToLegacy(value) {
    if (toNullableNumber(value) === 0) return "low";
    return SHARED_FATIGUE_TO_LEGACY[clamp(Math.round(toNullableNumber(value) || 2), 1, 4)] || "normal";
  }

  function getDeviceId() {
    try {
      const existing = window.localStorage.getItem(DEVICE_KEY);
      if (existing) return existing;
      const next = `shenke_${makeId()}`;
      window.localStorage.setItem(DEVICE_KEY, next);
      return next;
    } catch (error) {
      return "shenke_local";
    }
  }

  function formatNumber(value, digits) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return "";
    return Number(value).toFixed(digits);
  }

  function formatShortDate(date) {
    if (!isIsoDate(date)) return "";
    return date.slice(5).replace("-", "/");
  }

  function todayISO() {
    const now = new Date();
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  function dateToISO(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function parseIsoDate(date) {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  function isIsoDate(value) {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  }

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function toNullableNumber(value) {
    if (value === "" || value === null || value === undefined) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function clampPain(value) {
    return clamp(Math.round(toNullableNumber(value) || 0), 0, 5);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function makeId() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }
})();
