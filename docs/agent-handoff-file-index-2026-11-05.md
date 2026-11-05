# 身刻逐文件交接索引（2026-11-05）

配合[完整交接](agent-handoff-2026-11-05.md)和[操作清单](agent-handoff-runbook-2026-11-05.md)。

整理前源码基线 `d895a09`；Git 跟踪文件 317 个，加本次3份交接材料，本清单覆盖 **320 个文件**。每个文件恰好列一次。包含冻结原型、二进制资源、CI、契约、全部测试；没有把忽略的输出目录当作源码。

此索引是2026-11-05快照，不会自动随未来提交更新。`git ls-files` 是未来核对入口。密钥、真实健康数据、备份、截图、APK、依赖缓存及本机配置不纳入文件包；查看位置与边界见完整交接第13节。

## 覆盖概览

| 分组 | 文件数 |
| --- | ---: |
| 01 仓库入口、治理与CI | 14 |
| 02 正式Web | 8 |
| 03 文档与ADR | 45 |
| 04 共享契约与脱敏fixtures | 8 |
| 05 Worker与D1迁移 | 6 |
| 06 Android app 生产源码与资源 | 45 |
| 07 Android 领域与数据层生产源码 | 21 |
| 08 原生计时引擎 | 2 |
| 09 Android 全部测试 | 46 |
| 10 Android 构建、CI脚本与Room schema | 21 |
| 11 Node 全部测试与测试适配器 | 18 |
| 12 Web/品牌静态资源 | 20 |
| 13 冻结 Capacitor 原型（勿生产扩展） | 66 |

## 01 仓库入口、治理与CI

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [.github/pull_request_template.md](../.github/pull_request_template.md) | 仓库协作配置/说明 |
| [.github/workflows/android-native.yml](../.github/workflows/android-native.yml) | GitHub Actions工作流；触发条件与验收以文件为准 |
| [.github/workflows/mobile-android.yml](../.github/workflows/mobile-android.yml) | GitHub Actions工作流；触发条件与验收以文件为准 |
| [.github/workflows/verify.yml](../.github/workflows/verify.yml) | GitHub Actions工作流；触发条件与验收以文件为准 |
| [.gitignore](../.gitignore) | Git忽略边界，禁止提交秘密和运行产物 |
| [AGENTS.md](../AGENTS.md) | 代理第一入口；硬约束、确认门槛、工作流程 |
| [PROJECT_STATE.md](../PROJECT_STATE.md) | 全项目状态、阶段历史、视觉/发布/修复证据；需区分时间顺序 |
| [README.md](../README.md) | 项目简介与交接入口 |
| [design-qa.md](../design-qa.md) | 原型与实装视觉验收记录；历史证据 |
| [governance/README.md](../governance/README.md) | 跨端治理说明 |
| [governance/guardrails.json](../governance/guardrails.json) | 机器可读硬约束、owner、审批边界、一期排除项 |
| [governance/timer-PROJECT_BOUNDARIES.md](../governance/timer-PROJECT_BOUNDARIES.md) | 独立timer边界模板；根PROJECT_BOUNDARIES并不存在 |
| [governance/timer-repository-AGENTS.md](../governance/timer-repository-AGENTS.md) | 独立timer仓库规则模板，不是另一个工程源码 |
| [wrangler.toml.example](../wrangler.toml.example) | Worker/D1/Workflow配置模板；真实配置不入库 |

## 02 正式Web

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [index.html](../index.html) | 正式静态 Web 页面与脚本资源装配 |
| [src/app.js](../src/app.js) | 正式Web组合入口：DOM、状态、记录/计划、同步、渲染 |
| [src/entity-store.js](../src/entity-store.js) | IndexedDB实体/outbox/meta原子事务、baseline diff、多tab冲突 |
| [src/recommendation-engine.js](../src/recommendation-engine.js) | 确定性离线兜底，不是正式AI计划 |
| [src/snapshot-storage.js](../src/snapshot-storage.js) | 旧快照兼容与不可用时fallback |
| [src/styles.css](../src/styles.css) | 正式Web桌面样式与响应式规则 |
| [src/sync-profile-core.js](../src/sync-profile-core.js) | 加密配置档案、迁移码、跨端互操作 |
| [sw.js](../sw.js) | Web 离线壳、缓存版本和精确预缓存资源 |

## 03 文档与ADR

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [docs/adr/0001-native-android-compose.md](../docs/adr/0001-native-android-compose.md) | ADR 0001: 正式 Android 使用 Kotlin + Jetpack Compose |
| [docs/adr/0002-local-first-room-outbox.md](../docs/adr/0002-local-first-room-outbox.md) | ADR 0002: Android 使用 Room 本地第一写入和持久 outbox |
| [docs/adr/0003-ai-authority-and-day-priority.md](../docs/adr/0003-ai-authority-and-day-priority.md) | ADR 0003: AI 权限和日期主显示优先级 |
| [docs/adr/0004-timer-facts-and-formal-records.md](../docs/adr/0004-timer-facts-and-formal-records.md) | ADR 0004: 计时事实与正式训练记录分离 |
| [docs/adr/0005-explicit-routine-scene-role.md](../docs/adr/0005-explicit-routine-scene-role.md) | ADR 0005: routine 场景和角色必须显式 |
| [docs/adr/0006-modern-stable-android-baseline.md](../docs/adr/0006-modern-stable-android-baseline.md) | ADR 0006: Android 采用当前稳定单设备基线 |
| [docs/adr/0007-chatgpt-mcp-planning-exchange.md](../docs/adr/0007-chatgpt-mcp-planning-exchange.md) | ADR 0007: ChatGPT MCP planning exchange；一期延期，由0008取代用户流程 |
| [docs/adr/0008-provider-neutral-clipboard-ai-exchange.md](../docs/adr/0008-provider-neutral-clipboard-ai-exchange.md) | ADR 0008: Provider-neutral clipboard AI exchange for phase 1 |
| [docs/adr/0009-private-release-and-update.md](../docs/adr/0009-private-release-and-update.md) | ADR 0009: Private Android Release and Update |
| [docs/adr/README.md](../docs/adr/README.md) | Architecture Decision Records |
| [docs/agent-handoff-2026-11-05.md](../docs/agent-handoff-2026-11-05.md) | 本次完整交接：事实、约束、用户决定、架构、状态与待办 |
| [docs/agent-handoff-file-index-2026-11-05.md](../docs/agent-handoff-file-index-2026-11-05.md) | 本清单；逐项覆盖Git文件与本轮新增交接材料 |
| [docs/agent-handoff-runbook-2026-11-05.md](../docs/agent-handoff-runbook-2026-11-05.md) | 本次接手/测试/隔离/发布/回退命令与检查清单 |
| [docs/android-contract-v2-plan.md](../docs/android-contract-v2-plan.md) | Android Contract v2 Plan |
| [docs/android-delivery-and-constraints.md](../docs/android-delivery-and-constraints.md) | Android Delivery Plan and Constraints |
| [docs/android-foundation.md](../docs/android-foundation.md) | Android Foundation；历史资料，不能用于授权新Android实现 |
| [docs/android-package2-local-first.md](../docs/android-package2-local-first.md) | Android Package 2: Local-First Foundation |
| [docs/android-package4-calendar-records-data.md](../docs/android-package4-calendar-records-data.md) | Android Package 4: Calendar, Records, and Data |
| [docs/android-package5-native-timer.md](../docs/android-package5-native-timer.md) | Android Package 5: Native Timer and Routine Library |
| [docs/android-package6-plan-collaboration.md](../docs/android-package6-plan-collaboration.md) | Android Package 6: Plan Collaboration and Weekly Feedback |
| [docs/android-package7-daily-review.md](../docs/android-package7-daily-review.md) | Android Package 7: Daily AI Review |
| [docs/android-package8-hardening-release.md](../docs/android-package8-hardening-release.md) | Android Package 8: Hardening and Private Release |
| [docs/android-package8-performance.md](../docs/android-package8-performance.md) | Android Package 8 Performance and Stability Gate |
| [docs/android-private-update-operations.md](../docs/android-private-update-operations.md) | Android Private Update Operations |
| [docs/android-product-blueprint.md](../docs/android-product-blueprint.md) | Android Product Blueprint |
| [docs/android-technical-architecture.md](../docs/android-technical-architecture.md) | Android Technical Architecture |
| [docs/change-checklist.md](../docs/change-checklist.md) | 变更检查清单 |
| [docs/cloud-records-api.md](../docs/cloud-records-api.md) | Cloud Records API |
| [docs/cloudflare-cloud-db-setup.md](../docs/cloudflare-cloud-db-setup.md) | Cloudflare D1 cloud database setup |
| [docs/cloudflare-d1-schema.sql](../docs/cloudflare-d1-schema.sql) | SQL结构说明；生产变更以版本化migration与明确授权为准 |
| [docs/coach-plan-test-cases.md](../docs/coach-plan-test-cases.md) | Coach Plan Patch Test Cases |
| [docs/coach-planning-handoff.md](../docs/coach-planning-handoff.md) | Codex 计划协作交接说明 |
| [docs/coach-routine-contract.md](../docs/coach-routine-contract.md) | 健身计划与身刻方案契约 |
| [docs/data-contract.md](../docs/data-contract.md) | Shared Data Contract |
| [docs/development-constraints.md](../docs/development-constraints.md) | 开发约束边界 |
| [docs/domain-glossary.md](../docs/domain-glossary.md) | 领域术语表 |
| [docs/entity-store-migration.md](../docs/entity-store-migration.md) | Entity Store Migration v2 |
| [docs/mcp-planning-integration.md](../docs/mcp-planning-integration.md) | ChatGPT MCP planning integration |
| [docs/mobile-strategy.md](../docs/mobile-strategy.md) | Mobile Strategy；历史资料，不能用于授权新Android实现 |
| [docs/module-boundaries.md](../docs/module-boundaries.md) | Module Boundaries |
| [docs/next-stage-development-plan.md](../docs/next-stage-development-plan.md) | 下一阶段开发指导方案；历史资料，不能用于授权新Android实现 |
| [docs/product-constraints.md](../docs/product-constraints.md) | Product Constraints；历史资料，不能用于授权新Android实现 |
| [docs/reliability-correction-2026-09.md](../docs/reliability-correction-2026-09.md) | September 2026 reliability correction |
| [docs/system-design.md](../docs/system-design.md) | System Design |
| [docs/timer-integration-plan.md](../docs/timer-integration-plan.md) | Timer Integration Plan |

## 04 共享契约与脱敏fixtures

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [contracts/conformance/android-package0.json](../contracts/conformance/android-package0.json) | 跨端合成契约/一致性fixture，不是真实用户数据 |
| [contracts/conformance/android-package1-v2.json](../contracts/conformance/android-package1-v2.json) | 跨端合成契约/一致性fixture，不是真实用户数据 |
| [contracts/v1/contract-fixtures.json](../contracts/v1/contract-fixtures.json) | 跨端合成契约/一致性fixture，不是真实用户数据 |
| [contracts/v1/contract.schema.json](../contracts/v1/contract.schema.json) | 对应版本JSON Schema；与Worker手写校验保持一致 |
| [contracts/v1/openapi.json](../contracts/v1/openapi.json) | 对应版本HTTP API定义 |
| [contracts/v2/contract-fixtures.json](../contracts/v2/contract-fixtures.json) | 跨端合成契约/一致性fixture，不是真实用户数据 |
| [contracts/v2/contract.schema.json](../contracts/v2/contract.schema.json) | 对应版本JSON Schema；与Worker手写校验保持一致 |
| [contracts/v2/openapi.json](../contracts/v2/openapi.json) | 对应版本HTTP API定义 |

## 05 Worker与D1迁移

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [cloudflare/migrations/0001_cloud_records.sql](../cloudflare/migrations/0001_cloud_records.sql) | 版本化D1增量迁移，发布前核实已应用状态 |
| [cloudflare/migrations/0002_sync_profiles.sql](../cloudflare/migrations/0002_sync_profiles.sql) | 版本化D1增量迁移，发布前核实已应用状态 |
| [cloudflare/migrations/0003_sync_profile_access_keys.sql](../cloudflare/migrations/0003_sync_profile_access_keys.sql) | 版本化D1增量迁移，发布前核实已应用状态 |
| [cloudflare/migrations/0004_mcp_oauth.sql](../cloudflare/migrations/0004_mcp_oauth.sql) | 版本化D1增量迁移，发布前核实已应用状态 |
| [cloudflare/migrations/0005_ai_daily_review_jobs.sql](../cloudflare/migrations/0005_ai_daily_review_jobs.sql) | 版本化D1增量迁移，发布前核实已应用状态 |
| [cloudflare/worker.js](../cloudflare/worker.js) | 生产后端、权限、CAS/分页、AI Workflow、OAuth/MCP、私有更新 |

## 06 Android app 生产源码与资源

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [android-app/app/src/main/AndroidManifest.xml](../android-app/app/src/main/AndroidManifest.xml) | Android组件、权限及平台声明 |
| [android-app/app/src/main/java/io/s2qtech/shenk/AppSettingsSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/AppSettingsSheet.kt) | 设备设置、配置、备份等入口 |
| [android-app/app/src/main/java/io/s2qtech/shenk/AppUpdateManager.kt](../android-app/app/src/main/java/io/s2qtech/shenk/AppUpdateManager.kt) | 受认证更新检查/下载/哈希签名版本校验 |
| [android-app/app/src/main/java/io/s2qtech/shenk/AppUpdatePrompt.kt](../android-app/app/src/main/java/io/s2qtech/shenk/AppUpdatePrompt.kt) | 用户主动更新UI与系统安装交互 |
| [android-app/app/src/main/java/io/s2qtech/shenk/CalendarScreen.kt](../android-app/app/src/main/java/io/s2qtech/shenk/CalendarScreen.kt) | 连续日期流、日期详情、正式日志与简评入口 |
| [android-app/app/src/main/java/io/s2qtech/shenk/CheckInSheets.kt](../android-app/app/src/main/java/io/s2qtech/shenk/CheckInSheets.kt) | 晨起/训练前delta/测量编辑 |
| [android-app/app/src/main/java/io/s2qtech/shenk/CloudConnectionSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/CloudConnectionSheet.kt) | 同步连接和加密配置迁移UI |
| [android-app/app/src/main/java/io/s2qtech/shenk/CoachIdentity.kt](../android-app/app/src/main/java/io/s2qtech/shenk/CoachIdentity.kt) | 教练provider展示身份 |
| [android-app/app/src/main/java/io/s2qtech/shenk/CurrentDate.kt](../android-app/app/src/main/java/io/s2qtech/shenk/CurrentDate.kt) | 生命周期/广播刷新LocalDate、可注入日期测试 |
| [android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewSheet.kt) | 简评准入、生成/旧结果/重试/重新生成展示 |
| [android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewWork.kt](../android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewWork.kt) | AI持久后台工作、下一轮调度及通知 |
| [android-app/app/src/main/java/io/s2qtech/shenk/DataScreen.kt](../android-app/app/src/main/java/io/s2qtech/shenk/DataScreen.kt) | 四指标趋势及统一pager |
| [android-app/app/src/main/java/io/s2qtech/shenk/MainActivity.kt](../android-app/app/src/main/java/io/s2qtech/shenk/MainActivity.kt) | 系统SplashScreen、生命周期、orientation、intent入口 |
| [android-app/app/src/main/java/io/s2qtech/shenk/NativeTimerCoordinator.kt](../android-app/app/src/main/java/io/s2qtech/shenk/NativeTimerCoordinator.kt) | 引擎串行协调、5秒SharedPreferences检查点、事实持久化 |
| [android-app/app/src/main/java/io/s2qtech/shenk/NativeTimerPlatform.kt](../android-app/app/src/main/java/io/s2qtech/shenk/NativeTimerPlatform.kt) | TTS/音频duck/电话/常亮/前台服务/方向平台适配 |
| [android-app/app/src/main/java/io/s2qtech/shenk/PlanningScreen.kt](../android-app/app/src/main/java/io/s2qtech/shenk/PlanningScreen.kt) | 计划粘贴校验预览应用撤销、复盘复制 |
| [android-app/app/src/main/java/io/s2qtech/shenk/PrimaryPageIndicator.kt](../android-app/app/src/main/java/io/s2qtech/shenk/PrimaryPageIndicator.kt) | 连续主pager页指示与无障碍 |
| [android-app/app/src/main/java/io/s2qtech/shenk/ReminderSettings.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ReminderSettings.kt) | 设备提醒设置、scheduler和workers |
| [android-app/app/src/main/java/io/s2qtech/shenk/ReminderSettingsSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ReminderSettingsSheet.kt) | 四类提醒配置UI |
| [android-app/app/src/main/java/io/s2qtech/shenk/ReminderSystemStatus.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ReminderSystemStatus.kt) | 实际系统通知/电池状态与公共设置入口 |
| [android-app/app/src/main/java/io/s2qtech/shenk/SecondarySurface.kt](../android-app/app/src/main/java/io/s2qtech/shenk/SecondarySurface.kt) | 共用secondary标题/卡片组件 |
| [android-app/app/src/main/java/io/s2qtech/shenk/ShenkApp.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkApp.kt) | 主pager、secondary surfaces与timer恢复导航协调 |
| [android-app/app/src/main/java/io/s2qtech/shenk/ShenkApplication.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkApplication.kt) | 手工lazy容器、启动工作调度、首帧后计时恢复 |
| [android-app/app/src/main/java/io/s2qtech/shenk/ShenkBottomSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkBottomSheet.kt) | 内容自适应、2/3上限、native拖动契约 |
| [android-app/app/src/main/java/io/s2qtech/shenk/ShenkMotion.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkMotion.kt) | 180/240/280ms动效token与减弱动画 |
| [android-app/app/src/main/java/io/s2qtech/shenk/ShenkStatePanel.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkStatePanel.kt) | 统一加载/空/离线/警告/失败/成功状态 |
| [android-app/app/src/main/java/io/s2qtech/shenk/ShenkTheme.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkTheme.kt) | 明暗色、文字、容器及可访问性token |
| [android-app/app/src/main/java/io/s2qtech/shenk/SyncConflictSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/SyncConflictSheet.kt) | 逐项本机/云端冲突展示与选择 |
| [android-app/app/src/main/java/io/s2qtech/shenk/ThumbActionDock.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ThumbActionDock.kt) | 低位拇指操作组件 |
| [android-app/app/src/main/java/io/s2qtech/shenk/TodayScreen.kt](../android-app/app/src/main/java/io/s2qtech/shenk/TodayScreen.kt) | 日级记录、身体状态完成锁、教练卡 |
| [android-app/app/src/main/java/io/s2qtech/shenk/TrainingLogEditorSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/TrainingLogEditorSheet.kt) | 正式训练、休息、跳过确认编辑器 |
| [android-app/app/src/main/java/io/s2qtech/shenk/TrainingScreen.kt](../android-app/app/src/main/java/io/s2qtech/shenk/TrainingScreen.kt) | 场景列表/预览/活动计时/待补记录 |
| [android-app/app/src/main/res/drawable-night-nodpi/ic_shenk_splash.png](../android-app/app/src/main/res/drawable-night-nodpi/ic_shenk_splash.png) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/drawable-nodpi/deepseek_whale.png](../android-app/app/src/main/res/drawable-nodpi/deepseek_whale.png) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/drawable-nodpi/ic_shenk_foreground.png](../android-app/app/src/main/res/drawable-nodpi/ic_shenk_foreground.png) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/drawable-nodpi/ic_shenk_monochrome_bitmap.png](../android-app/app/src/main/res/drawable-nodpi/ic_shenk_monochrome_bitmap.png) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/drawable-nodpi/ic_shenk_splash.png](../android-app/app/src/main/res/drawable-nodpi/ic_shenk_splash.png) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/drawable-nodpi/today_path.png](../android-app/app/src/main/res/drawable-nodpi/today_path.png) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml](../android-app/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml](../android-app/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/values-night/colors.xml](../android-app/app/src/main/res/values-night/colors.xml) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/values/colors.xml](../android-app/app/src/main/res/values/colors.xml) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/values/strings.xml](../android-app/app/src/main/res/values/strings.xml) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/values/styles.xml](../android-app/app/src/main/res/values/styles.xml) | Android品牌/主题/启动/图标或平台资源 |
| [android-app/app/src/main/res/xml/update_file_paths.xml](../android-app/app/src/main/res/xml/update_file_paths.xml) | Android品牌/主题/启动/图标或平台资源 |

## 07 Android 领域与数据层生产源码

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [android-app/core/data-sync/src/main/AndroidManifest.xml](../android-app/core/data-sync/src/main/AndroidManifest.xml) | Android组件、权限及平台声明 |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/BusinessBackup.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/BusinessBackup.kt) | SAF业务备份、整体验证、安全合并、不含secret |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CalendarRecordRepository.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CalendarRecordRepository.kt) | 日期范围/详情/趋势投影与正式日志 |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CloudConnectionManager.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CloudConnectionManager.kt) | 配置验证、连接与安全替换协调 |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CloudSync.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CloudSync.kt) | 分角色outbox push、分页pull、游标与WorkManager |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/DailyReviewRepository.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/DailyReviewRepository.kt) | snapshot/digest、确认日gate、AI任务/网络/结果事务 |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/DeviceConfiguration.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/DeviceConfiguration.kt) | DataStore、provider固定值、Keystore secret抽象 |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/GuidanceResolution.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/GuidanceResolution.kt) | 实际/有效计划/AI建议/兜底优先级解析 |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/LocalFirstRepository.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/LocalFirstRepository.kt) | 所有权校验、本地事务/outbox、ack/retry/conflict/remote |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/LocalStore.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/LocalStore.kt) | Room表/DAO、schema2及migration1→2 |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/PlanCollaborationRepository.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/PlanCollaborationRepository.kt) | 计划整包事务应用、最新撤销、复盘资料 |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/SyncProfileCrypto.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/SyncProfileCrypto.kt) | 与Web互操作的PBKDF2/AES-GCM档案算法 |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/TimerRepositories.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/TimerRepositories.kt) | routine库、native session owner写入、待补记录 |
| [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/TodayRecordRepository.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/TodayRecordRepository.kt) | Today状态、测量和有效指导投影 |
| [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/CalendarModels.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/CalendarModels.kt) | 日历、正式训练、身体趋势领域模型 |
| [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/ContractFoundation.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/ContractFoundation.kt) | ContractVersion与共享owner基础 |
| [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/PlanCollaborationModels.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/PlanCollaborationModels.kt) | coach_plan_patch解析、整包校验与领域操作 |
| [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/RoutineModels.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/RoutineModels.kt) | 显式scene/role/lifecycle/执行模型 |
| [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/SharedRecord.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/SharedRecord.kt) | 完整JSON envelope、未知字段保留 |
| [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/TimerSessionModels.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/TimerSessionModels.kt) | 计时事实与待补记录模型 |
| [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/TodayModels.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/TodayModels.kt) | 今日指导与状态、晨起/训练前delta领域模型 |

## 08 原生计时引擎

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [android-app/feature/timer-engine/src/main/kotlin/io/s2qtech/shenk/timer/TimerEnginePort.kt](../android-app/feature/timer-engine/src/main/kotlin/io/s2qtech/shenk/timer/TimerEnginePort.kt) | 计时引擎模块接口 |
| [android-app/feature/timer-engine/src/main/kotlin/io/s2qtech/shenk/timer/TimerRuntime.kt](../android-app/feature/timer-engine/src/main/kotlin/io/s2qtech/shenk/timer/TimerRuntime.kt) | routine展开、timer状态机、单调时间、checkpoint恢复 |

## 09 Android 全部测试

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [android-app/app/src/androidTest/java/io/s2qtech/shenk/AccessibilityContractInstrumentedTest.kt](../android-app/app/src/androidTest/java/io/s2qtech/shenk/AccessibilityContractInstrumentedTest.kt) | 隔离Android设备测试：AccessibilityContractInstrumentedTest |
| [android-app/app/src/androidTest/java/io/s2qtech/shenk/AppUpdateVerificationInstrumentedTest.kt](../android-app/app/src/androidTest/java/io/s2qtech/shenk/AppUpdateVerificationInstrumentedTest.kt) | 隔离Android设备测试：AppUpdateVerificationInstrumentedTest |
| [android-app/app/src/androidTest/java/io/s2qtech/shenk/CurrentDateTest.kt](../android-app/app/src/androidTest/java/io/s2qtech/shenk/CurrentDateTest.kt) | 隔离Android设备测试：CurrentDateTest |
| [android-app/app/src/androidTest/java/io/s2qtech/shenk/DailyReviewFlowTest.kt](../android-app/app/src/androidTest/java/io/s2qtech/shenk/DailyReviewFlowTest.kt) | 隔离Android设备测试：DailyReviewFlowTest |
| [android-app/app/src/androidTest/java/io/s2qtech/shenk/MainActivityTest.kt](../android-app/app/src/androidTest/java/io/s2qtech/shenk/MainActivityTest.kt) | 隔离Android设备测试：MainActivityTest |
| [android-app/app/src/androidTest/java/io/s2qtech/shenk/ReminderSystemStatusInstrumentedTest.kt](../android-app/app/src/androidTest/java/io/s2qtech/shenk/ReminderSystemStatusInstrumentedTest.kt) | 隔离Android设备测试：ReminderSystemStatusInstrumentedTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/AppUpdateManagerTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/AppUpdateManagerTest.kt) | JVM单元回归：AppUpdateManagerTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/DailyReviewSheetTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/DailyReviewSheetTest.kt) | JVM单元回归：DailyReviewSheetTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/DurationWheelStateTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/DurationWheelStateTest.kt) | JVM单元回归：DurationWheelStateTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/FoundationModulesTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/FoundationModulesTest.kt) | JVM单元回归：FoundationModulesTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/PlanningPresentationTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/PlanningPresentationTest.kt) | JVM单元回归：PlanningPresentationTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/PrimaryPageIndicatorTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/PrimaryPageIndicatorTest.kt) | JVM单元回归：PrimaryPageIndicatorTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/ReminderSettingsTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/ReminderSettingsTest.kt) | JVM单元回归：ReminderSettingsTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/ReminderSystemStatusTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/ReminderSystemStatusTest.kt) | JVM单元回归：ReminderSystemStatusTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/ShenkMotionTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/ShenkMotionTest.kt) | JVM单元回归：ShenkMotionTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/ShenkThemeContrastTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/ShenkThemeContrastTest.kt) | JVM单元回归：ShenkThemeContrastTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/StatePresentationTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/StatePresentationTest.kt) | JVM单元回归：StatePresentationTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/TimerOrientationControllerTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/TimerOrientationControllerTest.kt) | JVM单元回归：TimerOrientationControllerTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/TodayStatusLockTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/TodayStatusLockTest.kt) | JVM单元回归：TodayStatusLockTest |
| [android-app/app/src/test/java/io/s2qtech/shenk/TrainingTimerPresentationTest.kt](../android-app/app/src/test/java/io/s2qtech/shenk/TrainingTimerPresentationTest.kt) | JVM单元回归：TrainingTimerPresentationTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/CalendarRecordRepositoryInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/CalendarRecordRepositoryInstrumentedTest.kt) | 隔离Android设备测试：CalendarRecordRepositoryInstrumentedTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/DailyReviewRepositoryInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/DailyReviewRepositoryInstrumentedTest.kt) | 隔离Android设备测试：DailyReviewRepositoryInstrumentedTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/KeystoreSecretStoreInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/KeystoreSecretStoreInstrumentedTest.kt) | 隔离Android设备测试：KeystoreSecretStoreInstrumentedTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/LocalFirstRepositoryInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/LocalFirstRepositoryInstrumentedTest.kt) | 隔离Android设备测试：LocalFirstRepositoryInstrumentedTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/PerformanceSmokeInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/PerformanceSmokeInstrumentedTest.kt) | 隔离Android设备测试：PerformanceSmokeInstrumentedTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/PlanCollaborationRepositoryInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/PlanCollaborationRepositoryInstrumentedTest.kt) | 隔离Android设备测试：PlanCollaborationRepositoryInstrumentedTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/SafBusinessBackupInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/SafBusinessBackupInstrumentedTest.kt) | 隔离Android设备测试：SafBusinessBackupInstrumentedTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/SyncEngineInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/SyncEngineInstrumentedTest.kt) | 隔离Android设备测试：SyncEngineInstrumentedTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/SyncProfileMigrationInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/SyncProfileMigrationInstrumentedTest.kt) | 隔离Android设备测试：SyncProfileMigrationInstrumentedTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/TimerRepositoriesInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/TimerRepositoriesInstrumentedTest.kt) | 隔离Android设备测试：TimerRepositoriesInstrumentedTest |
| [android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/TodayRecordRepositoryInstrumentedTest.kt](../android-app/core/data-sync/src/androidTest/kotlin/io/s2qtech/shenk/sync/TodayRecordRepositoryInstrumentedTest.kt) | 隔离Android设备测试：TodayRecordRepositoryInstrumentedTest |
| [android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/BusinessBackupCodecTest.kt](../android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/BusinessBackupCodecTest.kt) | JVM单元回归：BusinessBackupCodecTest |
| [android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/CloudConfigurationReplacementTest.kt](../android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/CloudConfigurationReplacementTest.kt) | JVM单元回归：CloudConfigurationReplacementTest |
| [android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/DailyReviewErrorTest.kt](../android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/DailyReviewErrorTest.kt) | JVM单元回归：DailyReviewErrorTest |
| [android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/GuidanceResolutionTest.kt](../android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/GuidanceResolutionTest.kt) | JVM单元回归：GuidanceResolutionTest |
| [android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/LegacyBodyMetricCompatibilityTest.kt](../android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/LegacyBodyMetricCompatibilityTest.kt) | JVM单元回归：LegacyBodyMetricCompatibilityTest |
| [android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/LocalFirstWritePortTest.kt](../android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/LocalFirstWritePortTest.kt) | JVM单元回归：LocalFirstWritePortTest |
| [android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/SyncProfileCryptoTest.kt](../android-app/core/data-sync/src/test/kotlin/io/s2qtech/shenk/sync/SyncProfileCryptoTest.kt) | JVM单元回归：SyncProfileCryptoTest |
| [android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/CalendarModelsTest.kt](../android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/CalendarModelsTest.kt) | JVM单元回归：CalendarModelsTest |
| [android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/CoachPlanPatchEngineTest.kt](../android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/CoachPlanPatchEngineTest.kt) | JVM单元回归：CoachPlanPatchEngineTest |
| [android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/ContractFoundationTest.kt](../android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/ContractFoundationTest.kt) | JVM单元回归：ContractFoundationTest |
| [android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/RoutineModelsTest.kt](../android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/RoutineModelsTest.kt) | JVM单元回归：RoutineModelsTest |
| [android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/SharedRecordTest.kt](../android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/SharedRecordTest.kt) | JVM单元回归：SharedRecordTest |
| [android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/TodayModelsTest.kt](../android-app/core/model-domain/src/test/kotlin/io/s2qtech/shenk/model/TodayModelsTest.kt) | JVM单元回归：TodayModelsTest |
| [android-app/feature/timer-engine/src/test/kotlin/io/s2qtech/shenk/timer/TimerEnginePortTest.kt](../android-app/feature/timer-engine/src/test/kotlin/io/s2qtech/shenk/timer/TimerEnginePortTest.kt) | JVM单元回归：TimerEnginePortTest |
| [android-app/feature/timer-engine/src/test/kotlin/io/s2qtech/shenk/timer/TimerRuntimeTest.kt](../android-app/feature/timer-engine/src/test/kotlin/io/s2qtech/shenk/timer/TimerRuntimeTest.kt) | JVM单元回归：TimerRuntimeTest |

## 10 Android 构建、CI脚本与Room schema

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [android-app/.gitignore](../android-app/.gitignore) | Git忽略边界，禁止提交秘密和运行产物 |
| [android-app/README.md](../android-app/README.md) | 正式原生工程入口、模块/门禁和隔离测试提示 |
| [android-app/app/build.gradle.kts](../android-app/app/build.gradle.kts) | 模块构建/依赖/工具链配置 |
| [android-app/build.gradle.kts](../android-app/build.gradle.kts) | nativeCheck / Package8聚合门禁及旧alias |
| [android-app/ci/build-private-release.ps1](../android-app/ci/build-private-release.ps1) | clean源码、外部签名门禁、APK与checksum归档 |
| [android-app/ci/measure-device-performance.ps1](../android-app/ci/measure-device-performance.ps1) | 设备性能测量；先确认不会扰动用户active状态 |
| [android-app/ci/run-instrumentation.sh](../android-app/ci/run-instrumentation.sh) | CI空白模拟器串行instrumentation、超时与错误报告 |
| [android-app/ci/verify-private-release-device.ps1](../android-app/ci/verify-private-release-device.ps1) | 同签名/版本/身份检查、保留数据安装与启动 |
| [android-app/core/data-sync/build.gradle.kts](../android-app/core/data-sync/build.gradle.kts) | 模块构建/依赖/工具链配置 |
| [android-app/core/data-sync/schemas/io.s2qtech.shenk.sync.ShenkDatabase/1.json](../android-app/core/data-sync/schemas/io.s2qtech.shenk.sync.ShenkDatabase/1.json) | 导出的Room历史schema；迁移测试基线，不随手删除 |
| [android-app/core/data-sync/schemas/io.s2qtech.shenk.sync.ShenkDatabase/2.json](../android-app/core/data-sync/schemas/io.s2qtech.shenk.sync.ShenkDatabase/2.json) | 导出的Room历史schema；迁移测试基线，不随手删除 |
| [android-app/core/model-domain/build.gradle.kts](../android-app/core/model-domain/build.gradle.kts) | 模块构建/依赖/工具链配置 |
| [android-app/feature/timer-engine/build.gradle.kts](../android-app/feature/timer-engine/build.gradle.kts) | 模块构建/依赖/工具链配置 |
| [android-app/gradle.properties](../android-app/gradle.properties) | Gradle行为与统一app版本；非签名秘密 |
| [android-app/gradle/libs.versions.toml](../android-app/gradle/libs.versions.toml) | 已验证依赖版本集中声明 |
| [android-app/gradle/wrapper/gradle-wrapper.jar](../android-app/gradle/wrapper/gradle-wrapper.jar) | Gradle wrapper与固定分发信息 |
| [android-app/gradle/wrapper/gradle-wrapper.properties](../android-app/gradle/wrapper/gradle-wrapper.properties) | Gradle wrapper与固定分发信息 |
| [android-app/gradlew](../android-app/gradlew) | Gradle wrapper与固定分发信息 |
| [android-app/gradlew.bat](../android-app/gradlew.bat) | Gradle wrapper与固定分发信息 |
| [android-app/release-signing.properties.example](../android-app/release-signing.properties.example) | 外部签名变量名模板，不含实际凭据 |
| [android-app/settings.gradle.kts](../android-app/settings.gradle.kts) | 四模块与仓库设置 |

## 11 Node 全部测试与测试适配器

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [tests/android-package0.test.js](../tests/android-package0.test.js) | Node回归：android-package0.test |
| [tests/android-package7-calendar-review.test.js](../tests/android-package7-calendar-review.test.js) | Node回归：android-package7-calendar-review.test |
| [tests/android-package8-release.test.js](../tests/android-package8-release.test.js) | Node回归：android-package8-release.test |
| [tests/coach-plan-patch.test.js](../tests/coach-plan-patch.test.js) | Node回归：coach-plan-patch.test |
| [tests/contract-v1.test.js](../tests/contract-v1.test.js) | Node回归：contract-v1.test |
| [tests/contract-v2.test.js](../tests/contract-v2.test.js) | Node回归：contract-v2.test |
| [tests/entity-store.test.js](../tests/entity-store.test.js) | Node回归：entity-store.test |
| [tests/governance.test.js](../tests/governance.test.js) | Node回归：governance.test |
| [tests/helpers/indexed-db.js](../tests/helpers/indexed-db.js) | 测试适配器：IndexedDB事务/abort/commit模拟 |
| [tests/helpers/worker-sqlite.js](../tests/helpers/worker-sqlite.js) | 测试适配器：真实Node SQLite Worker运行夹具 |
| [tests/integration-flow.test.js](../tests/integration-flow.test.js) | Node回归：integration-flow.test |
| [tests/recommendation-engine.test.js](../tests/recommendation-engine.test.js) | Node回归：recommendation-engine.test |
| [tests/snapshot-storage.test.js](../tests/snapshot-storage.test.js) | Node回归：snapshot-storage.test |
| [tests/sync-profile-core.test.js](../tests/sync-profile-core.test.js) | Node回归：sync-profile-core.test |
| [tests/sync-transfer.test.js](../tests/sync-transfer.test.js) | Node回归：sync-transfer.test |
| [tests/worker-mcp.test.js](../tests/worker-mcp.test.js) | Node回归：worker-mcp.test |
| [tests/worker-record-concurrency.test.js](../tests/worker-record-concurrency.test.js) | Node回归：worker-record-concurrency.test |
| [tests/worker-security.test.js](../tests/worker-security.test.js) | Node回归：worker-security.test |

## 12 Web/品牌静态资源

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [assets/app/calendar.png](../assets/app/calendar.png) | 已跟踪静态图标/品牌素材 |
| [assets/app/list.png](../assets/app/list.png) | 已跟踪静态图标/品牌素材 |
| [assets/app/notebook.png](../assets/app/notebook.png) | 已跟踪静态图标/品牌素材 |
| [assets/app/setting.png](../assets/app/setting.png) | 已跟踪静态图标/品牌素材 |
| [assets/app/timer.png](../assets/app/timer.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/cycling.png](../assets/sports/cycling.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/jump-rope.png](../assets/sports/jump-rope.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/rest.png](../assets/sports/rest.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/run.png](../assets/sports/run.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/strength.png](../assets/sports/strength.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/stretch.png](../assets/sports/stretch.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/swim.png](../assets/sports/swim.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/treadmill.png](../assets/sports/treadmill.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/walk.png](../assets/sports/walk.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/warmup.png](../assets/sports/warmup.png) | 已跟踪静态图标/品牌素材 |
| [assets/sports/yoga.png](../assets/sports/yoga.png) | 已跟踪静态图标/品牌素材 |
| [brand-assets/shinke-logo-horizontal-dark.png](../brand-assets/shinke-logo-horizontal-dark.png) | 已跟踪静态图标/品牌素材 |
| [brand-assets/shinke-logo-horizontal-light.png](../brand-assets/shinke-logo-horizontal-light.png) | 已跟踪静态图标/品牌素材 |
| [brand-assets/shinke-symbol-dark.png](../brand-assets/shinke-symbol-dark.png) | 已跟踪静态图标/品牌素材 |
| [brand-assets/shinke-symbol-light.png](../brand-assets/shinke-symbol-light.png) | 已跟踪静态图标/品牌素材 |

## 13 冻结 Capacitor 原型（勿生产扩展）

| 文件（仓库相对路径） | 用途/阅读注意 |
| --- | --- |
| [mobile/README.md](../mobile/README.md) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/.gitignore](../mobile/android/.gitignore) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/app/.gitignore](../mobile/android/app/.gitignore) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/app/build.gradle](../mobile/android/app/build.gradle) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/app/capacitor.build.gradle](../mobile/android/app/capacitor.build.gradle) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/app/proguard-rules.pro](../mobile/android/app/proguard-rules.pro) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/app/src/main/AndroidManifest.xml](../mobile/android/app/src/main/AndroidManifest.xml) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/java/io/s2qtech/shenk/MainActivity.java](../mobile/android/app/src/main/java/io/s2qtech/shenk/MainActivity.java) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-land-hdpi/splash.png](../mobile/android/app/src/main/res/drawable-land-hdpi/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-land-mdpi/splash.png](../mobile/android/app/src/main/res/drawable-land-mdpi/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-land-xhdpi/splash.png](../mobile/android/app/src/main/res/drawable-land-xhdpi/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-land-xxhdpi/splash.png](../mobile/android/app/src/main/res/drawable-land-xxhdpi/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-land-xxxhdpi/splash.png](../mobile/android/app/src/main/res/drawable-land-xxxhdpi/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-port-hdpi/splash.png](../mobile/android/app/src/main/res/drawable-port-hdpi/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-port-mdpi/splash.png](../mobile/android/app/src/main/res/drawable-port-mdpi/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-port-xhdpi/splash.png](../mobile/android/app/src/main/res/drawable-port-xhdpi/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-port-xxhdpi/splash.png](../mobile/android/app/src/main/res/drawable-port-xxhdpi/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-port-xxxhdpi/splash.png](../mobile/android/app/src/main/res/drawable-port-xxxhdpi/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml](../mobile/android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable/ic_launcher_background.xml](../mobile/android/app/src/main/res/drawable/ic_launcher_background.xml) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/drawable/splash.png](../mobile/android/app/src/main/res/drawable/splash.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/layout/activity_main.xml](../mobile/android/app/src/main/res/layout/activity_main.xml) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml](../mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml](../mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher.png](../mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher_foreground.png](../mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher_foreground.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png](../mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-mdpi/ic_launcher.png](../mobile/android/app/src/main/res/mipmap-mdpi/ic_launcher.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-mdpi/ic_launcher_foreground.png](../mobile/android/app/src/main/res/mipmap-mdpi/ic_launcher_foreground.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png](../mobile/android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-xhdpi/ic_launcher.png](../mobile/android/app/src/main/res/mipmap-xhdpi/ic_launcher.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-xhdpi/ic_launcher_foreground.png](../mobile/android/app/src/main/res/mipmap-xhdpi/ic_launcher_foreground.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png](../mobile/android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png](../mobile/android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-xxhdpi/ic_launcher_foreground.png](../mobile/android/app/src/main/res/mipmap-xxhdpi/ic_launcher_foreground.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png](../mobile/android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png](../mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png](../mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png](../mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/values/ic_launcher_background.xml](../mobile/android/app/src/main/res/values/ic_launcher_background.xml) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/values/strings.xml](../mobile/android/app/src/main/res/values/strings.xml) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/values/styles.xml](../mobile/android/app/src/main/res/values/styles.xml) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/app/src/main/res/xml/file_paths.xml](../mobile/android/app/src/main/res/xml/file_paths.xml) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/android/build.gradle](../mobile/android/build.gradle) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/capacitor.settings.gradle](../mobile/android/capacitor.settings.gradle) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/gradle.properties](../mobile/android/gradle.properties) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/gradle/wrapper/gradle-wrapper.jar](../mobile/android/gradle/wrapper/gradle-wrapper.jar) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/gradle/wrapper/gradle-wrapper.properties](../mobile/android/gradle/wrapper/gradle-wrapper.properties) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/gradlew](../mobile/android/gradlew) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/gradlew.bat](../mobile/android/gradlew.bat) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/settings.gradle](../mobile/android/settings.gradle) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/android/variables.gradle](../mobile/android/variables.gradle) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/capacitor.config.ts](../mobile/capacitor.config.ts) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/index.html](../mobile/index.html) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/package.json](../mobile/package.json) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/pnpm-lock.yaml](../mobile/pnpm-lock.yaml) | 冻结原型配置/构建/资源，非正式Android入口 |
| [mobile/src/domain/mobile-domain.js](../mobile/src/domain/mobile-domain.js) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/src/main.js](../mobile/src/main.js) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/src/platform/cloud-sync.js](../mobile/src/platform/cloud-sync.js) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/src/platform/mobile-repository.js](../mobile/src/platform/mobile-repository.js) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/src/platform/runtime-adapters.js](../mobile/src/platform/runtime-adapters.js) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/src/platform/secure-config-store.js](../mobile/src/platform/secure-config-store.js) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/src/styles.css](../mobile/src/styles.css) | 冻结原型源码/资源，仅历史参考；同名包不能作为生产更新 |
| [mobile/tests/mobile-domain.test.js](../mobile/tests/mobile-domain.test.js) | 冻结原型回归测试 |
| [mobile/tests/secure-config-store.test.js](../mobile/tests/secure-config-store.test.js) | 冻结原型回归测试 |
| [mobile/vite.config.js](../mobile/vite.config.js) | 冻结原型配置/构建/资源，非正式Android入口 |

## 主干源码符号导航

以下是定位入口，不是完整API说明；仅提取顶层声明和真实行号，不复制业务数据或配置值。完整逻辑请沿文件阅读。

### [android-app/app/src/main/java/io/s2qtech/shenk/AppSettingsSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/AppSettingsSheet.kt)

`AppSettingsSheet` (L52)、`DataBackupSheet` (L87)、`AiProviderSettingsSheet` (L124)、`SheetHeader` (L259)

### [android-app/app/src/main/java/io/s2qtech/shenk/AppUpdateManager.kt](../android-app/app/src/main/java/io/s2qtech/shenk/AppUpdateManager.kt)

`AppUpdateRelease` (L38)、`AppUpdateState` (L47)、`AppUpdateManager` (L55)、`shouldCheckForUpdate` (L188)、`parseAppUpdateMetadata` (L191)、`isEligibleUpdate` (L209)、`verifyDownloadedApk` (L212)、`signingDigests` (L225)、`sha256` (L230)、`ByteArray.toHex` (L243)

### [android-app/app/src/main/java/io/s2qtech/shenk/AppUpdatePrompt.kt](../android-app/app/src/main/java/io/s2qtech/shenk/AppUpdatePrompt.kt)

`AppUpdatePrompt` (L12)

### [android-app/app/src/main/java/io/s2qtech/shenk/CalendarScreen.kt](../android-app/app/src/main/java/io/s2qtech/shenk/CalendarScreen.kt)

`CalendarScreen` (L107)、`CalendarHeader` (L344)、`WeekDistanceHud` (L362)、`AgendaDayRow` (L385)、`DailyMetricValue` (L539)、`metricLabel` (L576)、`DateRail` (L584)、`DayDetails` (L609)、`DayDetailCard` (L690)、`CalendarReviewSummary` (L703)、`GuidanceSummary` (L772)、`trainingColor` (L808)、`accessibleTrainingColor` (L812)、`trainingIcon` (L823)、`logSummary` (L834)

### [android-app/app/src/main/java/io/s2qtech/shenk/CheckInSheets.kt](../android-app/app/src/main/java/io/s2qtech/shenk/CheckInSheets.kt)

`PainDraft` (L76)、`DurationField` (L80)、`MeasurementField` (L82)、`MorningCheckInSheet` (L86)、`PreWorkoutSheet` (L305)、`PainEditor` (L388)、`PainRegionEditor` (L425)、`WellnessScoreSlider` (L457)、`IntensityScoreSlider` (L502)、`MeasurementWheelConfig` (L528)、`measurementConfig` (L538)、`DurationInputGrid` (L546)、`MeasurementInputGrid` (L571)、`ValueInputCell` (L612)、`DurationWheelEditor` (L646)、`MeasurementWheelEditor` (L699)、`WheelEditorFrame` (L725)、`IntWheelColumn` (L758)、`WheelColumn` (L776)、`durationMinutesWithHour` (L849)、`durationMinutesWithMinute` (L855)、`formatDuration` (L861)、`SheetFrame` (L867)、`SheetSection` (L890)

### [android-app/app/src/main/java/io/s2qtech/shenk/CloudConnectionSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/CloudConnectionSheet.kt)

`CloudConnectionSheet` (L37)

### [android-app/app/src/main/java/io/s2qtech/shenk/CoachIdentity.kt](../android-app/app/src/main/java/io/s2qtech/shenk/CoachIdentity.kt)

`DeepSeekCoachIdentity` (L22)、`CoachAvatar` (L67)

### [android-app/app/src/main/java/io/s2qtech/shenk/CurrentDate.kt](../android-app/app/src/main/java/io/s2qtech/shenk/CurrentDate.kt)

`rememberCurrentDate` (L20)

### [android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewSheet.kt)

`DailyReviewSheet` (L51)、`ReviewTextSection` (L302)、`shouldAutoStartDailyReview` (L323)、`dailyReviewAllowsManualRetry` (L333)、`dailyReviewModelLabel` (L335)、`dailyReviewFailureMessage` (L340)、`ReviewSectionCard` (L358)、`NumberedReviewLine` (L388)、`ReviewFactLine` (L406)、`humanizeDailyReviewEvidence` (L435)、`formatReviewDuration` (L495)

### [android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewWork.kt](../android-app/app/src/main/java/io/s2qtech/shenk/DailyReviewWork.kt)

`DailyReviewScheduler` (L24)、`DailyReviewWorker` (L45)

### [android-app/app/src/main/java/io/s2qtech/shenk/DataScreen.kt](../android-app/app/src/main/java/io/s2qtech/shenk/DataScreen.kt)

`DataScreen` (L54)、`MetricTabs` (L108)、`BodyMetricChart` (L162)、`TrendCanvas` (L225)、`BodyTrends.trend` (L264)、`MetricKind.tabLabel` (L271)、`MetricKind.chartColor` (L278)、`MetricTrend.changeColor` (L286)、`LocalDate.chartDate` (L293)

### [android-app/app/src/main/java/io/s2qtech/shenk/MainActivity.kt](../android-app/app/src/main/java/io/s2qtech/shenk/MainActivity.kt)

`MainActivity` (L23)

### [android-app/app/src/main/java/io/s2qtech/shenk/NativeTimerCoordinator.kt](../android-app/app/src/main/java/io/s2qtech/shenk/NativeTimerCoordinator.kt)

`NativeTimerCoordinator` (L33)、`android.content.SharedPreferences.Editor.putNullableString` (L270)、`android.content.SharedPreferences.Editor.putNullableLong` (L274)、`android.content.SharedPreferences.nullableLong` (L278)

### [android-app/app/src/main/java/io/s2qtech/shenk/NativeTimerPlatform.kt](../android-app/app/src/main/java/io/s2qtech/shenk/NativeTimerPlatform.kt)

`requestedOrientationForTimerState` (L27)、`TimerOrientationController` (L34)、`NativeTimerForegroundService` (L45)、`TimerCuePlayer` (L97)、`TimerCallMonitor` (L186)

### [android-app/app/src/main/java/io/s2qtech/shenk/PlanningScreen.kt](../android-app/app/src/main/java/io/s2qtech/shenk/PlanningScreen.kt)

`PlanningAction` (L76)、`PlanningRoute` (L79)、`PlanningActionChooser` (L208)、`PlanInbox` (L238)、`PlanningSubpageHeader` (L330)、`PreviewSummary` (L350)、`PreviewCount` (L369)、`MessageLine` (L377)、`FeedbackWorkspace` (L386)、`kotlinx.coroutines.CoroutineScope.applyPatch` (L428)、`entityName` (L452)、`actionName` (L460)、`formatPlanAppliedAt` (L466)、`actionColor` (L473)

### [android-app/app/src/main/java/io/s2qtech/shenk/PrimaryPageIndicator.kt](../android-app/app/src/main/java/io/s2qtech/shenk/PrimaryPageIndicator.kt)

`PagerDrivenPrimaryPageIndicator` (L21)、`PrimaryPageIndicator` (L32)、`primaryPageIndicatorTravelDp` (L75)

### [android-app/app/src/main/java/io/s2qtech/shenk/ReminderSettings.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ReminderSettings.kt)

`ReminderSettings` (L37)、`ReminderSettingsStore` (L53)、`ReminderScheduler` (L108)、`WeeklyReviewWorker` (L205)、`MissingMorningWorker` (L253)、`isDailyReminderInDeliveryWindow` (L325)

### [android-app/app/src/main/java/io/s2qtech/shenk/ReminderSettingsSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ReminderSettingsSheet.kt)

`ReminderSettingsSheet` (L32)、`ReminderSystemStatusCard` (L107)、`ReminderRow` (L174)

### [android-app/app/src/main/java/io/s2qtech/shenk/ReminderSystemStatus.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ReminderSystemStatus.kt)

`ReminderSystemStatus` (L13)、`readReminderSystemStatus` (L23)、`isXiaomiDevice` (L38)、`notificationSettingsIntent` (L44)、`applicationDetailsIntent` (L48)

### [android-app/app/src/main/java/io/s2qtech/shenk/SecondarySurface.kt](../android-app/app/src/main/java/io/s2qtech/shenk/SecondarySurface.kt)

`SecondarySpaceHeader` (L34)、`SecondarySectionCard` (L74)、`SecondaryActionRow` (L95)

### [android-app/app/src/main/java/io/s2qtech/shenk/ShenkApp.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkApp.kt)

`SecondarySpace` (L44)、`TrainingLaunchRequest` (L46)、`ShenkApp` (L52)、`PrimaryPageSlot` (L238)、`initialPrimaryPageForTimerState` (L257)、`shouldRevealRecoveredTimer` (L260)、`androidx.compose.foundation.pager.PagerState.animatePrimaryPage` (L264)

### [android-app/app/src/main/java/io/s2qtech/shenk/ShenkApplication.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkApplication.kt)

`ShenkApplication` (L24)

### [android-app/app/src/main/java/io/s2qtech/shenk/ShenkBottomSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkBottomSheet.kt)

`ShenkModalBottomSheet` (L39)、`ExplicitDismissDragHandle` (L89)

### [android-app/app/src/main/java/io/s2qtech/shenk/ShenkMotion.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkMotion.kt)

`ShenkMotionTokens` (L22)、`shenkAnimationsEnabled` (L30)、`PagerState.animateShenkToPage` (L32)、`shenkPageMotionDuration` (L47)、`shenkHorizontalContentTransform` (L54)、`shenkStateContentTransform` (L80)、`shenkAppearEnter` (L105)、`shenkAppearExit` (L116)

### [android-app/app/src/main/java/io/s2qtech/shenk/ShenkStatePanel.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkStatePanel.kt)

`ShenkStateTone` (L34)、`ShenkStatePanel` (L45)、`StateColors` (L130)、`stateColors` (L140)、`stateIcon` (L164)

### [android-app/app/src/main/java/io/s2qtech/shenk/ShenkTheme.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ShenkTheme.kt)

`ShenkTheme` (L119)

### [android-app/app/src/main/java/io/s2qtech/shenk/SyncConflictSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/SyncConflictSheet.kt)

`SyncConflictSheet` (L25)、`syncConflictEntityLabel` (L90)

### [android-app/app/src/main/java/io/s2qtech/shenk/ThumbActionDock.kt](../android-app/app/src/main/java/io/s2qtech/shenk/ThumbActionDock.kt)

`ThumbAction` (L25)、`ThumbActionDock` (L35)、`ThumbDockButton` (L96)

### [android-app/app/src/main/java/io/s2qtech/shenk/TodayScreen.kt](../android-app/app/src/main/java/io/s2qtech/shenk/TodayScreen.kt)

`TodaySheet` (L108)、`TodayRoute` (L112)、`TodayScreen` (L455)、`TodayDestinationBar` (L541)、`GuidanceBlock` (L572)、`TodayGuidanceButton` (L667)、`TodaySecondaryActionButton` (L685)、`guidanceIcon` (L706)、`CoachReviewDisplayState` (L714)、`io.s2qtech.shenk.sync.DailyReviewState.toCoachReviewDisplayState` (L721)、`CoachReviewSection` (L734)、`cloudConnectionMessage` (L834)、`CloudSetupPrompt` (L848)、`MorningStatusSection` (L871)、`MorningMeasurementSummary` (L1008)、`PreWorkoutActionRow` (L1076)、`isTodayStatusLocked` (L1108)、`StatusValue` (L1111)、`statusColor` (L1146)、`formatSleep` (L1157)

### [android-app/app/src/main/java/io/s2qtech/shenk/TrainingLogEditorSheet.kt](../android-app/app/src/main/java/io/s2qtech/shenk/TrainingLogEditorSheet.kt)

`TrainingLogEditorSheet` (L43)、`NumberField` (L158)

### [android-app/app/src/main/java/io/s2qtech/shenk/TrainingScreen.kt](../android-app/app/src/main/java/io/s2qtech/shenk/TrainingScreen.kt)

`TrainingSurface` (L128)、`TimerEngineState.trainingSurface` (L130)、`TrainingRoute` (L138)、`RoutineLibraryScreen` (L340)、`TrainingScenePager` (L466)、`RoutineScenePage` (L505)、`RoutineListCard` (L596)、`TrainingSceneDock` (L648)、`RoutinePreviewScreen` (L704)、`ExercisePreviewCard` (L795)、`DetailList` (L839)、`ActiveTimerScreen` (L846)、`LandscapeActiveTimerScreen` (L903)、`TimerTopline` (L963)、`TimerControlBar` (L1002)、`TimerControlRail` (L1068)、`TimerHero` (L1143)、`NextActionStrip` (L1214)、`TimerDetails` (L1251)、`PostWorkoutSheet` (L1309)、`CompletionFact` (L1419)、`TimerSnapshot.nextLogicalStep` (L1440)、`TimerSnapshot.totalRemainingSeconds` (L1447)、`formatDuration` (L1453)、`formatClock` (L1459)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/BusinessBackup.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/BusinessBackup.kt)

`BusinessBackup` (L16)、`BusinessBackupCodec` (L27)、`BackupRestoreResult` (L104)、`SafBusinessBackup` (L112)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CalendarRecordRepository.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CalendarRecordRepository.kt)

`CalendarDayDetails` (L29)、`CalendarRecordRepository` (L36)、`buildMonth` (L129)、`TrainingLog.toJson` (L158)、`decodeBodyMetric` (L179)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CloudConnectionManager.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CloudConnectionManager.kt)

`CloudConnectionState` (L11)、`CloudConnectionResult` (L16)、`CloudConnectionFailure` (L22)、`CloudConnectionException` (L31)、`CloudConnectionManager` (L36)、`replaceSyncConfiguration` (L150)、`SecretStore.restore` (L180)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CloudSync.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/CloudSync.kt)

`WorkerRecordApi` (L37)、`WorkerRecordApiFactory` (L45)、`SyncRunResult` (L67)、`SyncEngine` (L73)、`PushBatchResult` (L221)、`SyncScheduler` (L233)、`CloudSyncWorker` (L255)、`JsonObject.string` (L290)、`JsonObject.int` (L293)、`Exception.safeSyncMessage` (L294)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/DailyReviewRepository.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/DailyReviewRepository.kt)

`DailyReview` (L44)、`DailyReviewSuggestion` (L61)、`DailyReviewState` (L69)、`DailyReviewPreparation` (L77)、`DailyReviewEnqueueResult` (L84)、`DailyReviewProcessResult` (L91)、`AiProviderConnectionFailure` (L93)、`AiProviderConnectionException` (L105)、`WorkerAiApi` (L110)、`WorkerAiApiFactory` (L121)、`DailyReviewRepository` (L150)、`deadlineKey` (L538)、`providerRequest` (L552)、`SharedRecord.withReviewStatus` (L561)、`decodeReview` (L569)、`JsonObject.dateOrNull` (L597)、`JsonObject.string` (L598)、`JsonObject.int` (L599)、`JsonObject.objectOrNull` (L600)、`JsonObject.stringList` (L603)、`canonicalize` (L607)、`String.sha256` (L613)、`retryDelay` (L616)、`Throwable.safeCode` (L617)、`dailyReviewTransportErrorCode` (L620)、`parseWorkerErrorCode` (L631)、`hasConfirmedDayRecord` (L645)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/DeviceConfiguration.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/DeviceConfiguration.kt)

`SyncEndpointSettings` (L22)、`AiProviderSettings` (L28)、`DevicePreferencesStore` (L40)、`SecretName` (L92)、`SecretStore` (L98)、`KeystoreSecretStore` (L104)、`SecretCipher` (L123)、`AndroidKeystoreCipher` (L128)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/GuidanceResolution.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/GuidanceResolution.kt)

`ResolvedDay` (L21)、`GuidanceResolution` (L26)、`GuidanceResolutionIndex` (L43)、`decodeTrainingLog` (L137)、`JsonObject.fieldString` (L164)、`JsonObject.fieldInt` (L167)、`JsonObject.fieldDouble` (L170)、`JsonObject.fieldBoolean` (L173)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/LocalFirstRepository.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/LocalFirstRepository.kt)

`SyncFoundationState` (L19)、`PendingOperation` (L26)、`LocalFirstWritePort` (L36)、`TimeSource` (L40)、`SystemTimeSource` (L45)、`LocalFirstRepository` (L50)、`SharedRecord.toEntity` (L290)、`sameBusinessPayload` (L308)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/LocalStore.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/LocalStore.kt)

`SharedRecordEntity` (L26)、`OutboxEntity` (L43)、`ConflictEntity` (L58)、`SyncMetadataEntity` (L71)、`AiReviewJobEntity` (L80)、`SharedRecordDao` (L95)、`OutboxDao` (L113)、`ConflictDao` (L140)、`SyncMetadataDao` (L158)、`AiReviewJobDao` (L170)、`ShenkDatabase` (L210)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/PlanCollaborationRepository.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/PlanCollaborationRepository.kt)

`AppliedPlanPatch` (L30)、`PlanImportStatus` (L37)、`WeeklyFeedback` (L43)、`PendingCoachPatch` (L51)、`PlanCollaborationRepository` (L63)、`mergePlanRecord` (L316)、`SharedRecord.withData` (L326)、`SharedRecord.withDeletedAt` (L332)、`SharedRecord.restoreDeletedAt` (L338)、`SharedRecord.restoreBusinessSnapshot` (L343)、`JsonObject.nullableText` (L350)、`digest` (L353)、`List` (L358)、`metricTrendLine` (L365)、`buildRecordCounts` (L377)、`SharedRecord.toWeeklyFeedback` (L383)、`SharedRecord.toPendingCoachPatch` (L394)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/SyncProfileCrypto.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/SyncProfileCrypto.kt)

`EncryptedSyncProfile` (L30)、`SyncProfilePayload` (L42)、`SyncProfileCrypto` (L49)、`SyncProfileRemoteApi` (L142)、`SyncProfileGateway` (L157)、`SyncProfileRemoteApiFactory` (L194)、`ByteArray.base64Url` (L206)、`String.base64UrlBytes` (L207)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/TimerRepositories.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/TimerRepositories.kt)

`RoutineLibrary` (L27)、`PendingTimerCompletion` (L34)、`RoutineLibraryRepository` (L39)、`NativeTimerSessionRepository` (L64)、`TimerSessionFact.toJson` (L139)、`decodeTimerSession` (L174)、`JsonObject.string` (L213)、`JsonObject.int` (L216)、`JsonObject.boolean` (L219)

### [android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/TodayRecordRepository.kt](../android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/TodayRecordRepository.kt)

`TodayRecords` (L30)、`TodayRecordRepository` (L40)、`StatusCheckin.toJson` (L137)、`BodyMetric.toJson` (L163)、`decodeCheckin` (L176)、`decodeMetric` (L203)、`kotlinx.serialization.json.JsonObjectBuilder.putOptional` (L205)、`kotlinx.serialization.json.JsonObjectBuilder.putOptional` (L209)、`kotlinx.serialization.json.JsonObjectBuilder.putOptional` (L213)

### [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/CalendarModels.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/CalendarModels.kt)

`TrainingLog` (L8)、`CalendarDay` (L39)、`CalendarMonth` (L47)、`MetricKind` (L52)、`MetricPoint` (L59)、`MetricChangeDirection` (L64)、`DailyMetric` (L70)、`MetricTrend` (L76)、`BodyTrends` (L84)、`MetricTrendResolver` (L91)、`DailyMetricResolver` (L116)、`RecordEditPolicy` (L152)、`DefaultSuggestionResolver` (L159)、`trainingTypeTitle` (L179)

### [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/ContractFoundation.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/ContractFoundation.kt)

`ContractVersion` (L5)、`SharedEntityOwner` (L10)、`EntityOwnership` (L19)、`PackageZeroFixture` (L63)、`FixtureRoutine` (L74)、`FixtureTimerSession` (L82)、`FixtureTrainingLog` (L89)、`PackageOneFixture` (L96)、`PackageOneRoutine` (L108)、`PackageOneEntity` (L120)、`PackageOneTimerSession` (L128)、`LegacyCombinedMetric` (L135)、`MigratedBodyMetric` (L146)、`MigratedStatusCheckin` (L156)、`LegacyMetricMigrationResult` (L164)、`LegacyMetricMigration` (L169)

### [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/PlanCollaborationModels.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/PlanCollaborationModels.kt)

`PatchChangeAction` (L14)、`PlanPatchChange` (L16)、`PlanPatchPreview` (L23)、`CoachPlanPatchEngine` (L36)、`JsonObject.isExplicitDelete` (L240)、`JsonObject.text` (L243)、`String` (L246)

### [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/RoutineModels.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/RoutineModels.kt)

`RoutineScene` (L11)、`RoutineRole` (L18)、`RoutineLifecycle` (L27)、`ExecutionMode` (L29)、`StepExecution` (L37)、`RoutineStep` (L45)、`RoutineTemplate` (L59)、`RoutineDecodeResult` (L78)、`decodeRoutineTemplate` (L83)、`decodeRoutineStep` (L117)、`decodeExecution` (L136)、`JsonObject.requiredString` (L161)、`JsonObject.requiredBoolean` (L164)、`JsonObject.string` (L167)、`JsonObject.number` (L170)、`JsonObject.stringList` (L173)

### [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/SharedRecord.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/SharedRecord.kt)

`SharedRecordKey` (L11)、`SharedRecord` (L27)、`JsonObject.string` (L87)、`JsonObject.int` (L90)

### [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/TimerSessionModels.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/TimerSessionModels.kt)

`TimerSessionFact` (L5)、`TimerStepResult` (L30)

### [android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/TodayModels.kt](../android-app/core/model-domain/src/main/kotlin/io/s2qtech/shenk/model/TodayModels.kt)

`CheckinKind` (L3)、`PainRegion` (L8)、`PainSide` (L18)、`PainEntry` (L25)、`StatusCheckin` (L35)、`BodyMetric` (L73)、`EffectiveStatus` (L96)、`EffectiveStatusResolver` (L107)、`GuidanceSource` (L120)、`TodayGuidance` (L126)、`TodayPrimaryAction` (L137)、`TodayPrimaryActionResolver` (L142)、`TodayGuidanceResolver` (L149)

### [android-app/feature/timer-engine/src/main/kotlin/io/s2qtech/shenk/timer/TimerEnginePort.kt](../android-app/feature/timer-engine/src/main/kotlin/io/s2qtech/shenk/timer/TimerEnginePort.kt)

`TimerEngineState` (L3)、`TimerEnginePort` (L12)

### [android-app/feature/timer-engine/src/main/kotlin/io/s2qtech/shenk/timer/TimerRuntime.kt](../android-app/feature/timer-engine/src/main/kotlin/io/s2qtech/shenk/timer/TimerRuntime.kt)

`RuntimePart` (L14)、`RuntimeStep` (L16)、`TimerPreviewRequest` (L31)、`TimerSnapshot` (L40)、`TimerCheckpoint` (L63)、`TimerSnapshot.toCheckpoint` (L82)、`restoreTimerSnapshot` (L104)、`NativeTimerEngine` (L138)、`expandRoutine` (L309)、`expandStep` (L313)、`TimerSnapshot.toSessionFact` (L367)、`RoutineTemplate.digest` (L417)、`defaultSessionDate` (L422)

### [cloudflare/worker.js](../cloudflare/worker.js)

`DailyReviewWorkflow` (L333)、`protectedResourceMetadata` (L383)、`authorizationServerMetadata` (L392)、`registerOAuthClient` (L406)、`isAllowedOAuthRedirectUri` (L435)、`renderOAuthAuthorization` (L445)、`renderOAuthAuthorizationPage` (L451)、`oauthAuthorizationUiScript` (L482)、`validateOAuthAuthorizationRequest` (L509)、`normalizeOAuthScope` (L557)、`approveOAuthAuthorization` (L567)、`normalizePairingCode` (L604)、`createMcpPairingCode` (L608)、`exchangeOAuthToken` (L620)、`exchangeAuthorizationCode` (L628)、`exchangeRefreshToken` (L660)、`oauthInvalidGrant` (L683)、`oauthTokenFailure` (L689)、`issueOAuthTokens` (L697)、`handleMcpRequest` (L726)、`requireMcpAuth` (L783)、`mcpToolDefinitions` (L794)、`buildPlanningSnapshot` (L839)、`resolveEffectiveDailyPlans` (L884)、`newestPlanningRecordByDate` (L919)、`comparePlanningRecords` (L930)、`withPlanningDate` (L937)、`planningRecordInWindow` (L941)、`sanitizeMcpValue` (L949)、`submitCoachPlanPatch` (L962)、`validateCoachPlanPatchDraft` (L995)、`containsDeleteIntent` (L1022)、`isValidPlanningPeriod` (L1030)、`boundedInteger` (L1039)、`dateInTimeZone` (L1045)、`addIsoDays` (L1052)、`canonicalStringify` (L1058)、`sha256Hex` (L1064)、`randomOpaqueToken` (L1069)、`randomBase32` (L1075)、`bytesToBase64Url` (L1083)、`escapeHtml` (L1098)、`mcpJsonRpcResult` (L1102)、`mcpJsonRpcError` (L1109)、`queryRecords` (L1116)、`normalizeQueryPage` (L1160)、`encodeQueryCursor` (L1172)、`decodeQueryCursor` (L1176)、`upsertRecords` (L1189)、`validateRecordForUpsert` (L1310)、`resolveContractVersion` (L1338)、`entitiesForContract` (L1347)、`validateV2Record` (L1351)、`isObject` (L1449)、`isIsoTimestamp` (L1453)、`isNumberInRange` (L1458)、`isValidPain` (L1463)、`isPublishedLifecycle` (L1470)、`hasSameStoredPayload` (L1474)、`hasSameTemplateDefinition` (L1498)、`templateDefinitionPayload` (L1503)、`isPublishedTemplateRecord` (L1509)、`isIsoDate` (L1515)、`getSyncProfile` (L1522)、`upsertSyncProfile` (L1562)、`assertCanManageSyncProfiles` (L1605)、`ensureSyncProfilesTable` (L1612)、`normalizeSyncProfileId` (L1629)、`isValidEncryptedSyncProfile` (L1639)、`isValidProfileAccessKey` (L1648)、`hashProfileAccessKey` (L1652)、`rowToRecord` (L1657)、`sanitizeEntities` (L1671)、`assertAiReviewRole` (L1677)、`assertAndroidUpdateRole` (L1684)、`readAndroidReleaseMetadata` (L1691)、`streamAndroidRelease` (L1718)、`serviceError` (L1738)、`validateAiProvider` (L1744)、`testAiProviderConnection` (L1776)、`submitDailyReviewJob` (L1786)、`getDailyReviewJob` (L1834)、`readDailyReviewJob` (L1841)、`persistDailyReviewOutcome` (L1845)、`dailyReviewPayloadKey` (L1873)、`sealDailyReviewPayload` (L1883)、`openDailyReviewPayload` (L1895)、`bytesToBase64` (L1918)、`base64ToBytes` (L1926)、`dailyReviewJobResponse` (L1931)、`validateDailyReviewSnapshot` (L1945)、`generateDailyReview` (L1954)、`isRepairableDailyReviewError` (L2025)、`remainingDailyReviewTime` (L2034)、`snapshotHasFormalPlan` (L2040)、`callCompatibleAi` (L2049)、`emptyAiUsage` (L2103)、`sanitizeAiUsage` (L2114)、`addAiUsage` (L2126)、`providerError` (L2132)、`safeAiErrorCode` (L2138)、`parseDailyReviewContent` (L2143)、`sanitizeLocalSuggestion` (L2173)、`sanitizeReviewLines` (L2189)、`readJson` (L2196)、`requireAuth` (L2206)、`getOptionalAuthClient` (L2223)、`resolveTokenRole` (L2231)、`canRead` (L2240)、`canWrite` (L2244)、`assertCanWrite` (L2248)、`requireAnyAuthConfigured` (L2255)、`json` (L2263)、`oauthTokenResponse` (L2274)、`corsHeaders` (L2286)、`safeJson` (L2301)

## 本机不随Git传递的资料

- `outputs/code-review-2026-09-20/`：最近验收的日志、隔离构建脚本、私有APK及checksum；详见交接第10/13节。
- `outputs/tools/`：本机SDK/Gradle缓存；不是新机器的依赖锁定来源。
- `outputs/private-release/` 等私有归档：可能包含敏感产物，不能整目录复制给外部服务。
- `wrangler.toml`、`android-app/local.properties`、外部Gradle签名配置与keystore：只由对应工具安全加载，不能写入交接或Git。
- `.pnpm-store/`：既有未跟踪依赖目录，保留原样。
- 独立 `home-training-timer` 仓库：本索引不含其文件；未来涉及跨仓库改动须单独读取该仓库入口并建立自己的清单。
