# 身刻工程完整交接（2026-11-05）

本交接面向接手本项目的开发 agent。它整理当前仓库、既有开发记录及本任务中的用户决定，不代替 `AGENTS.md` 和 canonical docs，不扩大任何产品或生产数据操作权限。

配套材料：[逐文件索引](agent-handoff-file-index-2026-11-05.md)、[操作与验收清单](agent-handoff-runbook-2026-11-05.md)、[最近一次发布证据](reliability-correction-2026-09.md)。相对路径均以仓库为准；文件索引中的链接相对该索引文件。

## 1. 接手时先知道的事实

| 项目 | 已核实内容 |
| --- | --- |
| 工作目录 | `C:\Workspace\training-assistant-v2`，Windows / PowerShell |
| Git 仓库 | `https://github.com/s2qTech/shenk.git`；本地目录名与远端仓库名不同 |
| 当前分支 | `codex/package5-native-timer`；名字是历史遗留，不能理解成只做到了 Package 5 |
| 本轮整理前 HEAD | `d895a09194bd153531b6d64ef010af4888ad607b`，2026-09-20 的验收文档提交 |
| 最近功能提交 | `524a760`：同步、存储、AI 结果竞争、跨日、Flow 与原生计时可靠性修复 |
| 本地远端跟踪引用 | `origin/codex/package5-native-timer` 同为 `d895a09`；缓存的 `origin/main` 为 `cd97a4d`。本轮未据此声称远端实时状态，发布前必须 fetch 核实 |
| 整理前工作区 | 无 tracked 文件修改；原有 `.pnpm-store/` 未跟踪，不得顺手删除、加入提交或改 ignore 来掩盖它 |
| 正式 Android | Kotlin + Jetpack Compose，目录 `android-app/`；一期 Packages 0–8 已完成，进度 **9 / 9** |
| Android 版本 | 源码仍为 `1.0.0-rc.2` / versionCode `12`，包名 `io.s2qtech.shenk` |
| 最新已记录手机安装 | 2026-09-20，签名源码 `524a7601d921`，保留数据覆盖安装；不是 2026-11-05 的重新验收 |
| Worker | `https://shenke-cloud-db.sq-muyi.workers.dev`；API base 为其 `/api` 路径 |
| 最近已记录部署 | 2026-09-20，版本 `d92b15e5-b4e5-478f-be12-d4a92f9e4254`，当时健康检查成功 |
| Web | 静态 HTML/CSS/JavaScript，GitHub Pages；本轮修复已推送开发分支，未有合并发布的验收记录 |
| 独立计时器 | `home-training-timer` 独立仓库；本次未检查其工作区或线上版本，不可假设它与本仓库同一提交 |
| 冻结工程 | `mobile/` 是 Capacitor 验证原型，不能继续添加正式 Android 功能 |
| 本轮任务 | 整理交接及修正文档入口；不授权额外功能、生产部署、云数据迁移或健康数据导出 |

**证据时效**：本文“当前源码”指整理时本地 Git 源码；“已验收”均带历史日期。没有重新查询云端业务数据、手机数据库、实际模型响应或线上 Web。不能把旧日志转述为今天的服务状态。

## 2. 必须遵守的阅读顺序与冲突处理

1. 根 `AGENTS.md`（完整读完）。
2. `PROJECT_STATE.md`。
3. `governance/guardrails.json`。
4. `docs/android-product-blueprint.md`。
5. `docs/android-technical-architecture.md`。
6. `docs/android-contract-v2-plan.md`。
7. `docs/android-delivery-and-constraints.md`。
8. `docs/development-constraints.md`、`docs/domain-glossary.md`。
9. 相关 `docs/adr/` 决策；再读相关 schema、OpenAPI、fixtures、实现与测试。

优先级：用户最新明确批准决定 > AGENTS/guardrails > PROJECT_STATE > 当前 Android 四规范与 development-constraints > 已接受 ADR > Contract/OpenAPI/fixtures > 实现与历史文档。出现实质冲突，先指出并校正高层约束，再改实现，不得选择方便的旧说明。

四份明确历史资料：`mobile-strategy.md`、`android-foundation.md`、`next-stage-development-plan.md`、旧 `product-constraints.md`。其阶段计划不能直接作为新任务授权。

ADR 0001–0006 与 0008、0009 是已接受决定；0007 是 MCP 交换的延期基础设施设计，已由 0008 取代一期用户流程。不能因为 Worker 有 MCP 路由或本会话有身刻连接器，就擅自恢复 Android MCP 收件箱或自动应用计划。

## 3. 用户意图、已明确决定和协作偏好

### 3.1 产品决定（必须保留）

- Today 的日级操作直接“记录今日情况”，不要求挑选、关联具体 routine；训练入口通过 Training 独立访问。
- 没有训练也能确认当天休息或跳过；完全未记录不得被当作休息。
- **必须先确认训练、休息或跳过，才能生成 AI 简评**。只有晨起状态、测量、计划或计时事实都不够；缺少部分身体状态的“按现有事实生成”不免除这个前提。
- 当天正式记录确认后，Today 身体状态停止修改；已有训练前状态只读，未填的训练前状态不再提供补录。不要把这条扩大成所有历史正式记录永远不可纠正；Calendar 的既有纠正窗口仍独立存在。
- 已生成简评必须支持重新生成；替代版本成功之前保留上一版。
- 生成可以慢一些，但**保留高思考强度和足够输出上限**；不得为了速度改成不思考或简短点评。
- 用户要求详细、自然、像真实教练的证据式点评，不能只有数据复述或机械短句。
- 五分钟生成期限；失败提供明确重试，避免无限等待。重试和“已完成后重新生成”是不同操作。
- 用户要求审视过度设计、性能、不合理实现，并已授权针对发现的问题做修复；这不等于授权无限拆分模块或重写全工程。

### 3.2 工作方式

- 先理解实现与约束，最小修改、复用已有模式；重要不确定性不能自行猜测。
- 用户不喜欢反复确认已授权事项。可逆检查与既有修复继续推进；真正越界时一次说明具体影响、历史数据、回退与建议选项。
- 源码修复后需要相关测试、关键路径、安全兼容检查、文档、回退，并分别提交推送受影响仓库。
- 设备安装曾多次被手机取消；用户后来允许重试并连接手机，但不能据此假定今天仍连接、解锁或愿意中断前台使用。
- 2026-09-20 的生产 Worker 部署获得过**指定地址、指定修复**授权；旧登录失效后用户完成 Cloudflare 官方授权。该记录不是未来所有生产变更的永久授权。
- 2026-10-06 的 AWS MFA 截图仅是解释请求，与身刻当前 Cloudflare 架构无关；没有获准迁移 AWS，也不需读取 `.aws`。

## 4. 产品与系统边界

产品闭环：晨起状态/测量 → 当天有效指导 → 实际执行 → 确认正式记录 → 当日简评 → 周复盘 → 高级 AI 返回经用户确认的计划。

Android 是主要日常产品，Web 保持兼容与管理兜底。两个 Web 仓库不合并；Android 不嵌入 WebView/iframe 计时器。跨端共享契约、fixtures、规则与行为，不共享页面源代码。

架构路径：Compose/DOM → 领域解析与命令 → repository → Room/IndexedDB → durable outbox → Worker → D1。Android UI 观察 Room，不直接把远端 DTO 当页面数据源。依赖装配使用 `ShenkApplication` 的手工 lazy 容器，不能把架构文档提及 ViewModel 理解成已经每屏实施 ViewModel/Hilt。

### 4.1 Android 四模块

| 模块 | 实际职责及入口 |
| --- | --- |
| `:app` | Compose 页面、Application/Activity、平台计时协调、通知、剪贴板、设置、更新；`ShenkApplication.kt` / `MainActivity.kt` / `ShenkApp.kt` |
| `:core:model-domain` | envelope、owner、状态/日历/routine/session 模型、计划 patch 校验、解析纯逻辑 |
| `:core:data-sync` | Room/DAO、业务 repository、outbox、冲突、Worker 网络、Keystore/DataStore、配置迁移、备份、AI 队列 |
| `:feature:timer-engine` | 纯 JVM 的展开与计时状态机；平台 TTS/来电/服务在 app 适配层 |

### 4.2 Web 与服务端

- `index.html` 组合静态资源；`src/app.js` 仍是大的 UI/业务组合入口。
- `src/entity-store.js` 为实体、outbox 和 meta 的 IndexedDB 事务；`snapshot-storage.js` 是兼容快照层。
- `recommendation-engine.js` 是确定性兜底；`sync-profile-core.js` 是加密迁移配置算法。
- `src/styles.css` 与 `sw.js` 管理桌面样式和离线壳；修改缓存资源必须核对带 query 版本的精确 URL。
- `cloudflare/worker.js` 集中路由、认证/角色、校验、共享记录、同步档案、MCP/OAuth、私有更新、AI Workflow。手写校验与 JSON Schema 必须同改同测。
- 没有根级 npm 构建工程；根 Web 可静态服务。不要把 `mobile/package.json` 当作正式 Web/Android 的安装入口。

## 5. 数据语义与不可破坏的事实

### 5.1 显示与权限

当天主显示固定：**正式实际记录 > 当前有效正式计划 > AI 本地建议 > 确定性离线兜底**。计划加最新有效调整解析成唯一有效计划，不能并列展示成冲突。高级 AI 高于本地建议，用户实际执行/反馈又是最终事实。

| 实体 | 写入责任/特别约束 |
| --- | --- |
| `plan_templates`, `routine_templates`, `daily_plan_items`, `plan_adjustments` | planning；模板发布后不可变，修改创建新版本/ID；日计划是历史快照，调整追加保存 |
| `goal_sets`, `coach_strategies`, `plan_import_batches` | planning；目标/策略版本与有效日期范围；导入审计和最新批次撤销 |
| `training_logs`, `body_metrics`, `status_checkins`, `feedback_summaries` | record；训练记录须用户确认，一天允许多条 |
| `timer_session_links` | 旧 linked/converted 兼容及 Android ignored 回执；不代替正式记录 |
| `timer_sessions` | 只由 timer 模块写；不可反向编辑的执行事实，不能补心率/体感来替代正式日志 |
| `daily_reviews` | AI review；只可点评及策略内本地建议，不能改变正式计划、routine、目标、策略或事实 |
| `planning_runs`, `coach_plan_patches` | planning exchange；MCP 只提交 pending，不直接生效 |
| `media_assets`, `weather_logs` | 存在兼容实体不等于已授权二期动作素材或天气决策功能 |

服务端有 `admin`、`shenk`、`timer`、`mcp` 角色；timer 写入仅 `timer_sessions`，读集合也有限。Android 混合 outbox 按 owner 分流，timer token 缺失须留在本地等待，不能改用 shenk token 强发。

### 5.2 契约、缺失、删除和冲突

- 默认通用生产契约仍 `1.0`；Worker 支持 `1.0` / `2.0`；当前 Android 同步显式 v2；新 `coach_plan_patch` 必须 v2，不能笼统称全项目已切 v2。
- envelope 保留 entity、id、revision、deviceId、timestamps、deletedAt、data；未知扩展字段必须保留。
- 缺失状态不推断为正常；训练前 delta 缺失字段继承晨起值；未记录日不自动休息。
- patch 缺失字段/空数组为 no-op；`replaceMode: true`、旧 singular `planTemplate` 和旧 shorthand 整包拒绝。
- 删除须显式 tombstone/delete；普通 UI 立即隐藏。不得物理清表或用空数组实现全量替换。
- dirty 数据不能被 pull 静默覆盖；相同内容幂等合并，实质差异必须保留双方并显示冲突。
- 正式记录纠正窗口按既有日期规则（今天前后两周）处理；历史 AI 简评不受该编辑窗口限制，但未来日期不能生成。

### 5.3 Routine 与执行

- `scene`：home / walk / recovery / travel；`role`：main / warmup / stretch / cooldown / recovery / auxiliary。两者都须显式，不能按标题、类型、ID、动作推断。
- 新 routine lifecycle：draft / published / archived。旧 active 只是旧数据兼容，不是新 patch 合法值。
- `timerVisible`、`calendarVisible`、`countsTowardTraining` 各自有含义；旧 session 缺失后两者按 false，不能“兼容”为可计入训练。
- `steps[].execution` 支持准备、交替、左右侧；导入/缓存/导出须保留 execution 和扩展字段；UI 按逻辑动作计数，不按展开出的准备/换侧碎片计数。
- 完成 timer 先保存 session，再让用户确认 training log；退出补录保留待补记录，忽略只写回执。
- 11 条旧 routine 的逐项权威映射位于 `coach-routine-contract.md` 第 9 节。文档说迁移仍待处理，但没有本轮云端核实，不能重放或猜分类。

### 5.4 计划、存储版本与备份

- 正式周计划按周日至周六；未覆盖未来日期只能显示明确的本地建议。周复盘使用14天明细、30天趋势与当前策略/方案上下文。
- 粘贴计划允许直接JSON、JSON代码块或指定wrapper；必须整包验证、差异预览、确认后同一事务写实体/import batch/outbox。最新已应用批次才可撤销；若受影响记录在应用后又变动，阻止撤销覆盖后续工作。撤销产生新revision，不抹历史。
- Room 数据库 `shenk-native.db`，version 2：shared records、outbox、sync conflicts、sync metadata、AI review jobs；1→2 migration新增AI队列，不存在本次9月修复的新schema迁移。
- Web IndexedDB `training-assistant-v2`，version 2，records/outbox/meta，加保留的kv/snapshot兼容层；旧checkpoint在首次迁移、最多每15分钟及背景/退出时维护，不能据此恢复全量快照普通保存。
- Worker 报告的 schemaVersion `2026-06-28-cloud-records-v2` 与 Contract版本、Room版本、IndexedDB版本是不同轴。
- `shenk_business_backup/v1` 是业务备份容器，可承载v1/v2 envelope；恢复先整体验证再合并，不替换清空现库。恢复的Shenk-owned记录进入outbox，timer事实保留本地而不越权重新上报。普通业务备份不能包含配置secret。

## 6. AI 简评实现细节与故障分层

配置入口 `DeviceConfiguration.kt`：provider `deepseek`、base `https://api.deepseek.com`、model `deepseek-flash`。文档将它标为 DeepSeek V4.1 Flash；这是项目配置记录，不代表今天别名的上游版本已验证。手机仅填 API key，不暴露模型/URL/厂商切换。

调用链：`DailyReviewSheet` / Today / Calendar → `DailyReviewRepository` → Room AI job → `DailyReviewWork` → Worker `/api/ai/daily-review` → Cloudflare Workflow → provider → 状态查询 → 本地事务保存 review + job completion + outbox。

- normalized snapshot 覆盖选定日结束的 14 天；`reviewPolicyVersion = 3`。目标与策略按发布状态、有效日期范围选取，不能按普通 daily `date` 过滤掉。
- snapshot canonicalize 后计算 digest。活动 job 事务去重；重新生成已完成 review 使用新 execution ID，即使 digest 不变。
- Room job：PENDING / RETRY / RUNNING / AWAITING_SERVER / COMPLETED / FAILED / SUPERSEDED；业务 review 状态与 job 状态不是同一枚举。
- Worker execution：RUNNING / SUCCEEDED / FAILED，运行或已成功的同一 job ID 请求幂等；服务端明确 FAILED 才允许既有再执行语义。
- Android 首次联网处理建立 `ai-status-deadline:<jobId>` 五分钟截止；每次提交/状态 HTTP 30 秒上限，不等于 provider 只允许运行 30 秒。
- 本地状态查询失败达到次数或期限可以给失败与重试按钮；这类重试继续原 job ID，不盲目创建另一轮 provider 请求。不能保留旧文档“只有服务端 FAILED 才能出现任何重试”的绝对表述。
- 离线后超期仍允许一次有界最终查询，已成功的服务端结果可以取回；不得直接当作失败丢弃。
- Worker 一次主调用加可选结构修复共享五分钟 deadline；连接测试单独 20 秒；Workflow 的 24 小时基础设施 guard 不是用户等待时限。
- 主请求 high reasoning，JSON 输出，`max_tokens = 42066`；结构修复一次、无 reasoning、8192 tokens。没有降低输出预算的授权。
- 输出 assessment 目标为自然、有依据的 350–550 字专业评价；action / caution / evidence 分区，不能把内部 ID、枚举和 JSON 字段名直接给用户。
- 有正式计划时 Worker 剥离 localSuggestion，客户端优先级继续保护。
- 接收结果时在本地事务重新验证当前 input digest、确认日资格和 job 状态；过时/被删输入的迟到结果不能替换现有结论。
- 主 HTTP client 按 endpoint/token 复用；投影在 Default dispatcher；DAO 的 latest 查询排除 SUPERSEDED。
- provider key 仅 TLS 请求瞬时经过 Worker；进 Workflow 前与 snapshot 以 AES-GCM 加密，专用 `AI_JOB_ENCRYPTION_KEY` 在 Cloudflare secrets。D1 job 表存状态、结果和数字 usage，不存明文 key/input snapshot。
- review 正文是业务内容，不能因“日志已脱敏”就打印它。排障只记录有界错误码、时长、状态、finish reason、数字 token usage 等允许元数据。

**尚未完成的验证**：2026-09-20 是合成上游和隔离设备回归，不是当前真实 DeepSeek 端到端耗时、模型实际版本或点评质量验证。下一步若做真实验收，先定义样本与可记录元数据，不能默认替用户改当天事实或反复扣费生成。

## 7. 2026-09-20 可靠性修复的维护重点

| 范围 | 修复与回归意义 |
| --- | --- |
| Worker 写入 | revision CAS 在 SQL 条件中，record 与 audit event 同一 D1 batch；并发创建/更新不能相互覆盖 |
| Worker 时间游标 | 写事务内分配大于既有最大 committed timestamp 的时间；query serverTime 为最后返回记录时间，空页保持 since/epoch，不再取响应墙钟 |
| Android 拉取 | 新 `committed_pull_v2` key 触发一次安全全量 reconciliation；旧 dirty/conflict 保护保留；低 revision 不降级 synced 行 |
| Android 调度 | unique `shenk-cloud-sync` 使用 APPEND_OR_REPLACE，执行中保存的触发不丢失；未完 outbox 按 nextScheduledAt 再安排 |
| Web 本地事务 | changed record rows + outbox + endpoint scoped cursor 原子提交；旧 tab 修改冲突可见；事务失败不能伪装成成功 fallback |
| Web 性能 | baseline diff；只读改变的 record keys，不每次 getAll 全 record store / build legacy snapshot；仍有内存 diff 与 outbox 读取，不应声称所有成本 O(1) |
| Compose | remember 稳定查询 Flow；Room unchanged rows 不反复 decode；重投影 flowOn Default；没有新增状态管理框架 |
| 日期 | CurrentDate 监听前台恢复及系统日期/时间/时区广播；Today 日期改变关闭旧日 editor |
| Timer | 运行时以 elapsedRealtime 单调时钟算 active/paused/elapsed；墙钟保留事实时间；命令/tick 同步；旧完成持久化不能清掉新 session checkpoint |

注意原生 timer checkpoint 目前实际由 coordinator 的 SharedPreferences `native_timer_checkpoint` 管理，重要变化即时保存、运行 heartbeat 为5秒，不应照抄架构表格为“全部在 Room”。原生进程恢复将原活动会话恢复为暂停，离线间隔计入 elapsed/paused 而非 active；它与 Web 15秒 heartbeat 后恢复 stopped 的语义不能混为一谈。改恢复策略先读 coordinator、TimerRuntime 与相关测试。

性能风险仍应按实证处理：大 `src/app.js`/Worker 文件不是单独重写理由；APPEND_OR_REPLACE 延迟链在真实重试场景下的排队表现若有反馈应测量；不要将尚未复现的观察列为已确认新缺陷。

## 8. 已接受的界面与交互

- 主空间 Calendar ← Today → Training，连续无缝背景，无五 tab 改版；顶部三点/胶囊指示跟随 pager，不重复标题栏入口。
- Soft Kinetic：暖白、深鼠尾草绿、克制暗色、低 elevation，统一圆角/排版；图标品牌资源在 `brand-assets/` 与 Android res。
- Today 是紧凑计划/实际卡 + 单张完整身体状态卡 + 教练卡。身体状态内部平铺分隔，不恢复卡中卡；正常/缺失状态不重复小字，真实疼痛单独警示。
- 日级主操作全宽实色带箭头；卡片内详情/编辑/生成/重试为紧凑浅色文字+箭头按钮。
- Calendar 为跨月连续纵向日期流，不是缩小的桌面七列格；实际记录视觉最强，当日离开视口才出现底部回今天锚点。
- Training 四场景是内层横向 pager，每场景纵向 routine 列表。稳定在 Training 时内层独占横滑；只有已稳定 home 边界的另一次拖动可回 Today，不能泄漏 fling 残余速度。
- routine 卡轻点预览、长按确认删除，无常驻垃圾桶；可访问性保留删除动作。
- Preview 锁外层 pager；系统返回先列表，再 Today；返回方案/开始训练在底部同一操作栏。
- active timer 保持会话身份，横竖屏连续；来电暂停、中文 TTS、短暂 audio duck、常亮只用于活动训练；平台通知最小化、锁屏私密，不做自定义锁屏产品。
- secondary sheets 内容自适应、最高可用高度 2/3，超过内部滚动，跳过不稳定中间 detent；不能为单页另设互相冲突比例。
- Data 横向切指标不 dismiss，遮罩点击不关闭，明确向下拖动跟手关闭；四标签与图表同一 pager。
- 动效 token 180/240/280ms，共用 easing；手指驱动直接跟手，禁整页缩放/透明度叠加；关闭系统动画即刻完成。
- 字号/对比度/48dp 目标/系统返回/无障碍替代入口均在门禁内；历史真机没有 TalkBack 包，因此仅验收语义树，不声称朗读全流程完成。
- 四类设备提醒默认晨起08:45、缺失数据12:30、未记录日23:15、周六复盘22:30，可独立调整/关闭。启动保留未来调度，显式设置变更才替换；不补发旧日过期提醒、不自动记休息。通知与电池限制只如实提示，不能静默修改系统设置。

## 9. 关键实现入口（相对各源码包）

### 9.1 App 包 `android-app/app/src/main/java/io/s2qtech/shenk/`

| 文件 | 找它解决什么 |
| --- | --- |
| ShenkApplication / MainActivity / ShenkApp | 容器、后台启动、首帧/启动屏、timer 恢复、主 pager 与 secondary destinations |
| TodayScreen / CurrentDate | 日级记录、完成态锁定、教练卡、跨日刷新 |
| CalendarScreen / TrainingLogEditorSheet | 日历日期详情、训练日志编辑与简评入口 |
| CheckInSheets / DataScreen | 晨起、训练前 delta、测量滚轮、四项身体趋势 |
| TrainingScreen | 场景列表、预览、活动计时、待补记录与训练后确认 |
| NativeTimerCoordinator / NativeTimerPlatform | timer engine 串行协调、checkpoint、音频/TTS/电话/前台服务/旋转适配 |
| DailyReviewSheet / DailyReviewWork / CoachIdentity | 简评各状态、配置入口跳转、WorkManager、完成通知、厂商身份 |
| PlanningScreen | 计划粘贴校验预览确认/撤销、复盘复制 |
| CloudConnectionSheet / SyncConflictSheet | 加密配置连接迁移、可见冲突逐条处理 |
| AppSettingsSheet / ReminderSettings / ReminderSettingsSheet / ReminderSystemStatus | 设置、四提醒、系统通知与 HyperOS 状态说明 |
| AppUpdateManager / AppUpdatePrompt | 前台更新检测、完整性/签名校验、系统安装入口 |
| ShenkTheme / ShenkMotion / ShenkStatePanel | 视觉 token、动效、统一加载/空/离线/警告/失败/成功 |
| ShenkBottomSheet / SecondarySurface / ThumbActionDock / PrimaryPageIndicator | 共用交互容器、低位操作、主空间指示 |

### 9.2 Data-sync 包 `android-app/core/data-sync/src/main/kotlin/io/s2qtech/shenk/sync/`

| 文件 | 职责 |
| --- | --- |
| LocalStore | Room entities/DAO、schema v2、1→2 migration、job 状态保护 |
| LocalFirstRepository | envelope 保存、owner gate、同事务 outbox、ack/retry/conflict、remote apply |
| CloudSync | Retrofit API、分角色 push、分页 pull、新游标、调度 worker |
| DeviceConfiguration / CloudConnectionManager / SyncProfileCrypto | 设置、Keystore、配置替换回滚、跨端加密档案 |
| BusinessBackup | SAF business export/import codec、安全合并、secret 排除 |
| TodayRecordRepository / CalendarRecordRepository / GuidanceResolution | 当天/区间投影、状态与测量记录、正式记录与有效指导 |
| TimerRepositories | routine 库、native session 写入、pending completion |
| PlanCollaborationRepository | 整包事务应用、最新撤销、周复盘 |
| DailyReviewRepository | 准入、snapshot/digest、job 队列、网络状态期限与结果事务 |

Model-domain 中 `ContractFoundation`/`SharedRecord` 管契约与 owner；`TodayModels`/`CalendarModels` 管状态、日期和趋势；`RoutineModels`/`TimerSessionModels` 管执行模型；`PlanCollaborationModels` 管 patch 解析验证。Timer-engine 的 `TimerRuntime` 是状态机与单调时间，`TimerEnginePort` 是模块边界。逐个实际路径、资源、全部测试和文档见配套文件索引。

## 10. 发布历史与可用证据

| 提交/日期 | 含义 |
| --- | --- |
| `756b4a3` / 2026-08-22 | RC1 外部签名发布，一期 9/9 |
| `894008b` | 共享最终动效实现，RC2 历史回退参考 |
| `6b6c294`, `cd97a4d` / 2026-08-31 | RC2 versionCode12 与发布验收 |
| `6d76190` / 2026-09-01 | 恢复 active timer 后正确进入 Training |
| `cd4de09` / 2026-09-08 | Today 记录解除 routine 绑定；确认日 gate、可重新生成 |
| `78a35c2` / 2026-09-11 | 今日完成后身体状态锁定 |
| `c92e6bb`, `86f6b26` | DeepSeek 配置、五分钟 provider deadline、准入与验收文档 |
| `524a760`, `d895a09` / 2026-09-20 | 最新可靠性修复、发布/设备验收记录 |

9 月 20 日验收：Node 67、Android JVM 90、隔离数据真机 40、Compose 4；合计 201 项，是那次选定回归集合，不代表全部仪器测试均在当天重跑。真实 Chromium IndexedDB 提交/回滚 smoke 通过，debug/release lint、构建、私有签名门禁通过。

合成性能观测：400 天/560 条数据日历投影 86ms，模拟网络 100 条同步 603ms；不能当作生产提速百分比。生产 APK ADB cold launch WaitTime 404ms；不能与其他启动指标直接比较成改善比例。

APK：`outputs/code-review-2026-09-20/shenk-1.0.0-rc.2-12-524a7601d921.apk`；SHA-256 `950110826db818f47d092d694553ae1e97cccc20fa010be050bddca93ac690bf`。产物、checksum、私有 JSON release record 都不进 Git。

手机历史设备是 Xiaomi 14，型号 `23127PN0CC`，ADB serial `ddfc9bbd`；这不是要求未来硬编码的设备白名单。首次安装身份 2026-08-12 02:29:56 保留，9 月 20 日覆盖更新时间 15:35:58。没有导出或打印生产健康数据来验证记录内容。

## 11. 文档陈旧与证据差异清单

| 资料 | 接手解释 |
| --- | --- |
| AGENTS 顶部 RC1、日期 8/22 | 入口规则仍有效；最新发布历史看 PROJECT_STATE 末尾和 reliability correction；不能重做 Package 0 |
| PROJECT_STATE 视觉段“motion later” | 后文 final motion accepted 已完成，不能按前段重复规划 |
| 各 Package 顶部 3/9、7/9、8/9 | 该包当时里程碑，不是全项目当前进度 |
| Package7 “Package8 未开始”、9/20 无设备、UI 未完成 | 都是早期/中途状态；9/20 最终 4 个 Compose 测试已通过，见最终 release evidence |
| Package7 “只有 Worker FAILED 才可重试” | 9/20 新增本地查询截止的同 ID 重试，不等于强制再发 provider |
| Contract-v2 配置章节暗示 provider key 可迁移 | 当前 architecture/实现将 provider key 限定设备 Keystore，不纳入迁移档案；不能据旧概述新增 key 导出 |
| Android 架构表说 checkpoint 在 Room | 当前 coordinator 持久化细节以源码为准；这是位置描述差异，不授权重写存储 |
| `docs/mcp-planning-integration.md` 自动收件箱流程 | ADR0008 已延期一期用户流程，后台能力存在不等于已启用 |
| 根 README 的未来 Vite+TS | 历史方向，不是当前获准迁移任务 |
| PROJECT_STATE 引用根 PROJECT_BOUNDARIES.md | 当前 Git 没有该文件；本仓库以 AGENTS/guardrails 为入口；timer 模板在 governance 下 |
| “11 条旧 routine 待迁移” | 仅文档债务线索，未查当前云端，不要直接执行旧 patch |
| 最新模型/工具链 | 本文列的是源码 pin 与历史名称，不声称 11 月仍是各供应商最新版本；升级时再查官方兼容资料 |

本轮修正 ADR 索引真实文件名与状态、Android README 的旧阶段入口，并给容易误读的旧文档增加现状提示。保留历史验收正文，不把历史记录重写成今日事实。

## 12. 尚未完成、下一步和授权边界

按此前建议而非已批准的新工作包排序：

1. **真实 AI 使用验收**：训练/休息/跳过三类，记录时延、质量、失败、同 ID retry、同事实重新生成；没有真正 provider 性能基准。避免改生产事实来制造样本。
2. **Web 发布收尾**：fetch 核实远端、审查分支差异/CI/GitHub Pages 设置；开发分支推送不等于 main 合并或线上更新。不能从旧缓存判断当前网站版本。
3. **11 条历史 routine 状态核对**：在获准范围内先只读最小字段，展示逐项差异；需要写数据则按 AGENTS 确认与回退，不扩大为批量重分类。
4. **私有 APK 线上分发**：代码支持受认证 R2 更新，但最近验收是 ADB 安装；是否配置 R2/metadata 未现场确认，不应声称线上更新已发布。
5. **二期规划**：Health Connect/小米手环或体脂秤导入、2×2 widget、动作动画；需要新明确批准及依赖/权限/兼容论证。当前 9/9 不自动授予二期实现权。

潜在长期风险：Worker 手写 validator 与 schema 漂移；单体大文件维护成本；后台调度受 HyperOS 约束；旧模板发布标志和显式分类不完整；Web 15 秒 heartbeat 可能损失最后一段运行；高 reasoning 的真实耗时受上游影响。只对复现的问题做当前必要修复。

## 13. 本机资源、不可复制内容与跨机器交接

- Git 跟踪源码/契约/fixture/文档/CI 可直接 clone；完整列表在文件索引，不靠聊天记忆。
- `outputs/` 是忽略目录：包含测试工具、日志、隔离 APK、私有签名 APK、截图、备份、原型等。**不保证每个历史文件脱敏**；只按任务读取已知安全证据，不整目录打包上传。
- 最近可靠性证据目录 `outputs/code-review-2026-09-20/`；早期相关目录有 `daily-review-validation/`、`private-release/`、`ui-audit-2026-08-22/`、`design-audit-2026-08-28/`、`design-audit-2026-08-29/`、`ui-validation/`、`device-tests/`。
- 本机 `wrangler.toml`、`android-app/local.properties`、用户 Gradle properties、签名 keystore、Cloudflare 登录缓存不是可携带源码。不读取或转录值；仅让对应官方工具在需要时加载。
- key/password/token/迁移码/真实健康数据不得进入 Git、文档、普通日志、URL、普通配置备份或测试 fixture。此前用户截图含健康数据，交接不重录其数值，也不复制原图。
- 迁移档案算法：PBKDF2-HMAC-SHA256 210000 次、16-byte salt、AES-256-GCM 12-byte IV；cloud 存密文与授权 hash。普通 business backup 与加密配置迁移是两个不同系统。
- 新 agent 如在同机器可复用缓存工具；换机器须重新安装官方依赖并安全配置凭据，不能从旧输出目录偷拼明文配置。
- `.pnpm-store/` 只作为既存无关工作区状态保留；不在提交中，不通过本交接复制。

## 14. 可直接转发给接手 agent 的启动说明

> 接手 `C:\Workspace\training-assistant-v2` 的身刻工程。先完整读 AGENTS.md，按其顺序读 canonical docs，再读 docs/agent-handoff-2026-11-05.md、配套 file-index 和 runbook。一期已 9/9，生产 Kotlin/Compose 在 android-app，mobile 冻结。交接前基线 d895a09，核心修复524a760，当前分支 codex/package5-native-timer；先核实实际 HEAD、工作区和远端，不 reset 用户改动。保留用户明确的确认日后才能 AI 简评、Today 不关联 routine、高思考与输出预算、五分钟期限和可重试规则。不得读取或输出密钥/真实健康数据，不把历史验收当今天状态。不自动部署、迁移11条routine、合并主分支或开二期；按用户本次明确任务推进。修改后做直接相关测试、兼容/安全/回退与文档，按约定提交推送。优先复用现有组件与小模块架构，不做无依据重构。
