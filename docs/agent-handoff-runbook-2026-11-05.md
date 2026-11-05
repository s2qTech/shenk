# 身刻接手、验证与发布操作清单

适用基线：交接前 `d895a09`，2026-11-05 整理。配合[完整交接](agent-handoff-2026-11-05.md)与[文件索引](agent-handoff-file-index-2026-11-05.md)。下面是操作说明，不意味着本轮执行过所有命令或授权任何生产变更。

## 1. 第一次接手

从 `C:\Workspace\training-assistant-v2` 执行只读检查：

```powershell
Get-Location
git status --short
git branch --show-current
git log -12 --oneline
git remote -v
```

- 读 AGENTS/canonical docs/交接。确认用户本次任务、涉及模块、owner、契约、验收、回退。
- 不执行 `reset --hard`、`clean -fd`，不删除 `.pnpm-store/` 或用户改动。
- 需要远端现状时 `git fetch origin` 后审查；本地 `origin/*` 只是缓存。
- 需要手机时先 `adb devices`；历史 serial `ddfc9bbd` 不代表今天已连接。
- 不为了“准备环境”读取 `.aws`、私有配置、健康数据导出、云数据库或整个 outputs。
- 一般任务不要启动全套构建/真实 provider 调用；先选择与改动相符的门禁。

## 2. 工具链与本机缓存

### 2.1 源码固定版本

| 项目 | 仓库版本 |
| --- | --- |
| Android compile/target/min API | 36 |
| SDK Build Tools | 36.0.0（CI） |
| JDK / JVM bytecode | 25 / 17，不能混淆 |
| Gradle / AGP / Kotlin | 9.4.1 / 9.2.1 / 2.3.21 |
| Compose BOM / Activity / Core | 2026.06.00 / 1.13.0 / 1.18.0 |
| Room / KSP | 2.8.4 / 2.3.8 |
| WorkManager / DataStore | 2.11.2 / 1.2.1 |
| Retrofit / OkHttp | 2.11.0 / 4.12.0 |
| Coroutines / Serialization | 1.10.2 / 1.11.0 |
| Node | CI 固定 major 24；Worker SQLite 回归用内置 `node:sqlite` |

权威位置：`android-app/gradle/libs.versions.toml`、`gradle/wrapper/gradle-wrapper.properties`、各 `build.gradle.kts`、`.github/workflows/`。这些是已验证组合，不代表 11 月官方最新版本；升级要查官方兼容矩阵并完整验收。

### 2.2 同机器曾使用的缓存（先 Test-Path）

```text
outputs/tools/android-sdk/platform-tools/adb.exe
outputs/tools/android-sdk/build-tools/36.0.0/aapt.exe
outputs/tools/android-sdk/build-tools/36.0.0/apksigner.bat
outputs/tools/gradle-local/gradle-9.4.1/bin/gradle.bat
outputs/tools/gradle-user-home-2/
outputs/code-review-2026-09-20/isolated.gradle
```

主机用户 Gradle home 曾用于读取外部签名配置。不要输出其 properties；签名值只允许 Gradle 使用。换机器时按 `android-app/release-signing.properties.example` 的**变量名**安全配置，不能从 Git 获取私钥。

PowerShell 常见坑：

- `'-Pkotlin.compiler.execution.strategy=in-process'` 必须整体引用，避免被拆成 Gradle task。
- `-I` 用绝对 init-script 路径，避免 `-p android-app` 导致相对路径按子目录解释。
- 默认 wrapper 若缺分发包会联网；可用已缓存完整 Gradle 配合 `--offline`，但缺依赖不能因此声称项目失败。
- APK 生成路径固定；隔离 applicationId 构建会覆盖 debug 输出。生产安装前必须重新核对包名与签名，不能只看文件名。
- 日志进入 `outputs/`；不要把潜在敏感配置/HTTP body 通过 debug logging 全量打印。

## 3. 常用本地门禁

### 3.1 Web / Worker / Contract

根目录：

```powershell
node --test tests/*.test.js
```

没有根 package.json，无须先 pnpm install。测试包含治理、v1/v2、patch、同步档案加密、IndexedDB、Worker 权限/AI/MCP 和真实 SQLite 的 CAS/事务/分页。67 是 9 月 20 日的通过计数，后续以实际输出为准。

静态 Web 预览可用已安装的简单 HTTP server，例如：

```powershell
python -m http.server 5173 --bind 127.0.0.1
```

只在隔离 browser context 用合成数据测试，不打开用户已有真实数据配置做自动保存。验证 `sw.js` 的缓存 key、资源 query 版本、离线刷新，避免旧 Service Worker 掩盖实际代码。

真实 IndexedDB smoke 的历史脚本在 `outputs/code-review-2026-09-20/browser-smoke.cjs`，不在 Git。换机器可从 `tests/entity-store.test.js` 的场景重建浏览器验证，不能假设此临时脚本永远可用。

### 3.2 Android 无签名凭据门禁

```powershell
Push-Location android-app
.\gradlew.bat nativeCheck
.\gradlew.bat package8FoundationCheck
Pop-Location
```

`nativeCheck`：app、model-domain、data-sync、timer-engine 单元测试，加 debug lint/assemble。
`package8FoundationCheck`：上述 + release 配置校验、release lint、release APK，CI 可无私钥。
`package0Check`～旧 package aliases 只是兼容任务名，不代表当前阶段倒退。

本机离线示例（根目录，适用缓存已存在）：

```powershell
& .\outputs\tools\gradle-local\gradle-9.4.1\bin\gradle.bat --offline --gradle-user-home outputs/tools/gradle-user-home-2 '-Pkotlin.compiler.execution.strategy=in-process' -p android-app nativeCheck --console=plain
```

仅文档整理不必重跑 Android 发布构建；涉及核心代码按下表选择。

### 3.3 按改动选择测试

| 改动 | 最少应关注 |
| --- | --- |
| 共享实体/schema | contract-v1/v2、Worker security、Android model/owner、相关 repository instrumentation |
| 同步/游标/CAS | worker-record-concurrency、integration-flow、entity-store、SyncEngine/LocalFirstRepository instrumentation |
| AI | android-package7-calendar-review、worker-security、DailyReviewError/Sheet JVM、DailyReviewRepository instrumentation、DailyReviewFlow UI |
| Today 记录锁定/跨日 | TodayStatusLock JVM、TodayRecordRepository instrumentation、CurrentDate UI、未确认日 gate |
| Timer | TimerRuntime/TimerEnginePort JVM、TimerRepositories instrumentation、横竖屏/后台/来电/恢复设备验证 |
| 计划/undo | coach-plan-patch、CoachPlanPatchEngine、PlanCollaborationRepository instrumentation，显式删除二次确认 |
| 备份/配置/安全 | BusinessBackup、SyncProfileCrypto、CloudConfigurationReplacement、Keystore/SAF/迁移 instrumentation |
| UI/共享组件 | 对应 JVM、lint、Compose，加隔离设备字号/主题/动作/返回验证 |
| 私有更新 | android-package8-release、AppUpdateManager、AppUpdateVerification instrumentation，签名/版本/哈希门禁 |
| 文档入口 | 本地链接/路径覆盖、diff-check、governance Node 回归 |

## 4. 真机测试：必须隔离生产数据

CI `android-app/ci/run-instrumentation.sh` 是空白模拟器路径，顺序执行 data-sync 与 app connected tests；不要让两个 connected task 同时抢设备。

**不要直接在装有真实身刻数据的手机上执行默认 app connectedDebugAndroidTest。** app test 使用 MainActivity / ShenkApplication，即使用内存 repository，也可能启动实际 app 的后台服务。生产与测试必须不同 applicationId。

9 月 20 日采用临时 Gradle init script，只用于隔离测试：

```groovy
gradle.beforeProject { project ->
    project.plugins.withId('com.android.application') {
        project.extensions.getByName('androidComponents').finalizeDsl { android ->
            android.defaultConfig.applicationId = 'io.s2qtech.shenk.audit'
            android.defaultConfig.testApplicationId = 'io.s2qtech.shenk.audit.test'
        }
    }
}
```

放在忽略的 outputs 下；用 `-I <absolute-path>` 构建 `:app:assembleDebug :app:assembleDebugAndroidTest`。安装前使用 aapt dump badging 检查 `audit` 包名；与 production 拥有不同数据库/Keystore 空间。

历史三个测试包：`io.s2qtech.shenk.audit`、`io.s2qtech.shenk.audit.test`、`io.s2qtech.shenk.sync.test`。后者是 data-sync 测试 APK。不要据此删除其它已存在测试包；9 月 20 日遗留的 `io.s2qtech.shenk.reviewtest.test` 当时不是本轮创建，已保留。

离线 Gradle UTP 依赖不足时可编译 APK 后直接运行 instrumentation，例如：

```powershell
$adbPath = '.\outputs\tools\android-sdk\platform-tools\adb.exe'
& $adbPath devices
& $adbPath -s <当前设备序列号> shell am instrument -w -r -e class io.s2qtech.shenk.CurrentDateTest io.s2qtech.shenk.audit.test/androidx.test.runner.AndroidJUnitRunner
```

以上尖括号是待替换占位符，不是可直接复制运行的值。成功必须在结果中看到 `OK (N tests)`，不能仅据 adb 进程 exit=0 判定；查明 failure、crash、timeout 后才继续。

9 月 20 日 UI 集合：`CurrentDateTest` 1 项 + `DailyReviewFlowTest` 3 项。data 集合：DailyReviewRepository 17、SyncEngine 5、LocalFirstRepository 13、TimerRepositories 3、PerformanceSmoke 2，共40。

HyperOS 当时阻止测试 runner 自动拉起 Activity，日志只有 started 未完成；采用标准 launcher intent 唤起**隔离**应用后通过：

```powershell
& $adbPath shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -f 0x10008000 -n io.s2qtech.shenk.audit/io.s2qtech.shenk.MainActivity
```

不要随意用不匹配的 intent 打断 ActivityScenario；若用户正在用手机，先协调短暂保持解锁/测试界面。不得将手工 force-stop 造成的 instrumentation “Process crashed” 报成生产 app 自发崩溃，也不得算成通过。

测试结束：只删除本轮自己创建的隔离包，恢复自己改过的主题/字号/动画/旋转设置；生产 `io.s2qtech.shenk` 永不 uninstall/pm clear。不修改系统日期测试跨日：CurrentDateTest 用可注入日期和 LifecycleRegistry。

## 5. Worker 配置与部署

### 5.1 文件与绑定

- 跟踪模板 `wrangler.toml.example`；真实本机 `wrangler.toml` 被忽略，勿提交。
- Worker name `shenke-cloud-db`；compatibility_date `2026-06-20`；入口 `cloudflare/worker.js`。
- D1 binding `DB` / database_name `shenk`；migration dir `cloudflare/migrations`。
- Workflow binding `DAILY_REVIEW_WORKFLOW` / name `shenk-daily-review` / class `DailyReviewWorkflow`。
- Secrets 变量名：`SHENK_TOKEN`、`TIMER_TOKEN`、`ADMIN_TOKEN`、旧 `SYNC_TOKEN`，以及 `AI_JOB_ENCRYPTION_KEY`。这里只列名字，不需要接手者读取明文。
- 可选私有发布：R2 `ANDROID_RELEASES` 与外部 `ANDROID_RELEASE_METADATA`；CORS 用 `ALLOWED_ORIGINS`。

### 5.2 路由地图

| 接口 | 作用 |
| --- | --- |
| GET `/api/health` | 无业务数据健康/契约版本检查 |
| POST `/api/records/query`, `/api/records/upsert` | 分页/增量读、revision 受控写，角色权限 |
| POST `/api/sync/pull`, `/api/sync/push` | 兼容同步接口 |
| POST `/api/bootstrap` | 初始化兼容入口，不能当测试数据随意调用 |
| `/api/sync-profiles/:id` | 加密配置档案；凭据放 header，不放 URL |
| POST `/api/ai/connection-test`, `/api/ai/daily-review` | provider 测试与提交 durable job |
| GET `/api/ai/daily-review-jobs/:id` | 原 job 状态查询 |
| GET `/api/android/update/metadata`, `/api/android/update/apk` | 受认证更新元数据和 APK |
| POST `/api/timer-sessions`, `/api/training-logs`, `/api/body-metrics`, `/api/daily-plan-items` | 兼容实体入口，仍有 owner gate |
| `/mcp`, `/oauth/*`, `/.well-known/*`, `/api/mcp/pairing-code` | 延期规划交换；不能越过 pending 和用户确认 |

具体 method/body/error 以对应 v1/v2 OpenAPI 与 Worker 实现为准；不能只根据表名推定授权。

源码边界值：单次upsert最多100条、单record data上限256KiB；query默认200条、上限500条。Android push batch100、每轮最多10批、pull page200。分页期间始终使用原始since和nextCursor，只有本地落盘后才能推进提交时间游标。

### 5.3 迁移文件不是每次发布重放脚本

1. `0001_cloud_records.sql`：record/event/schema_migrations 与时间索引。
2. `0002_sync_profiles.sql`：密文配置档案。
3. `0003_sync_profile_access_keys.sql`：档案读取授权 hash。
4. `0004_mcp_oauth.sql`：配对码/客户端/授权码/token hashes。
5. `0005_ai_daily_review_jobs.sql`：AI durable job state/result/usage。

9 月可靠性修复无 D1 migration，不要为了部署重置或重新导入生产 DB。新迁移须先定义兼容、回滚与数据影响。

### 5.4 部署前后

先跑 Node 回归及本地 `wrangler deploy --dry-run --outdir <ignored-output>`。确认本次任务已包含发布授权；没有则把已完成可审查变更、目标和风险交给用户，不重复询问同一已有授权。

使用已安装/已缓存 Wrangler；9 月记录版本4.111.0，缓存位置可能改变，不能硬编码 pnpm dlx 内部 hash。需认证时让用户在官方 OAuth 页面完成；绝不请求其把 token 粘贴进聊天或代码。

9 月发现 Windows 系统代理 `127.0.0.1:7890`，Node/Wrangler 需显式代理环境变量才能连通；今天是否仍有效必须核实。仅为当前命令设置，不能永久覆盖系统网络配置。

成功证据是部署工具显示 version ID + 指定 Worker 地址，并对 `/api/health` 做只读检查。健康检查不证明 CAS 在生产真实并发场景已经测试，不要向真实健康表注入测试记录。

## 6. Android 私有发布与保留数据安装

正式 runbook：`docs/android-private-update-operations.md`、ADR0009。

1. 接手前确认当前代码、测试、版本和用户授权。签名 key 与密码在仓库外，不能替换成长得相似的新 key。
2. 正式新发布应递增 versionCode，至少高于所有已安装/已发布版本；9 月同 versionCode12 的 ADB 覆盖是历史修复验证，不是线上更新规则。
3. `android-app/ci/build-private-release.ps1 -RollbackRevision <已接受commit>` 要求 clean committed worktree；先处理自己的改动，**不能为通过检查删除用户的 `.pnpm-store/`**。需要隔离构建时使用清洁 checkout/worktree 并只引入必要受保护环境。
4. 私有门禁：`package8ReleaseCandidateCheck '-PSHENK_REQUIRE_RELEASE_SIGNING=true'`。它需要全套外部配置，不能以 unsigned assemble 成功冒充 signed 发布。
5. 检查 APK applicationId、versionCode/name、SHA256、证书指纹、source/rollback revision，并写忽略的 release record。9 月在无关未跟踪目录存在时从 committed source 直接执行门禁并独立归档，不要声称通过了 clean-worktree 发布脚本。
6. 安装脚本 `android-app/ci/verify-private-release-device.ps1` 包含包名/递增版本/证书/保留首次安装身份校验。使用 `install -r`；签名不符立即停止，不能卸载清数据强装。
7. 生产验收以只读启动/导航/设置为主，不能创建虚假正式记录、修改真实身体状态、清除 conflict、结束用户 active timer 来测试。
8. 前台更新代码可最多24小时检查一次，用户主动下载与系统确认安装；R2 上传和 metadata 发布是独立步骤，不因 APK 已装手机就视为完成。

最近可复现回退源 `86f6b26`（可靠性修复之前）。按 ADR 用同证书、更高 versionCode 重建，禁止降级清库。旧代码会恢复旧问题，优先前向修复。Worker 回退到已知前一版本；恢复修正代码时处理本地 cursor reconciliation，不删除 business records。

## 7. 故障定位速查

| 现象 | 先查 | 不要做 |
| --- | --- | --- |
| 今日没有记录仍能点评 | confirmed-day gate、prepare/enqueue、Today/Calendar 入口、运行的 APK/source 版本 | 用“partial”绕过训练/休息/跳过确认 |
| 简评一直等待 | 本地 job 状态/deadline、Worker 状态、有界错误码、provider usage/time | 直接新建 job、多次触发 provider、调低 reasoning |
| 旧点评覆盖新输入 | digest/policyVersion、SUPERSEDED、结果事务里的重新校验 | 仅在 UI 隐藏旧内容假装修好 |
| 新记录不同步 | outbox、角色 token是否配置、nextScheduledAt、工作链、cursor | 清空 DB/outbox 或改全局 admin token |
| Web 保存后丢失 | IndexedDB transaction abort、stale tab、baseline、cursor同事务 | 捕获错误后显示“保存成功” |
| 训练库为空 | 显式 scene/role/lifecycle/visibility、缓存与同步状态 | 按名称补分类或静默执行内置 fallback |
| 冷启动卡 Today 但有计时 | restoreTimerAfterFirstFrame、coordinator snapshot、ShenkApp pager handoff | reset/stop真实session |
| 时间跳变导致计时错误 | 单调时钟与墙钟边界、checkpoint还原 | 用系统时间修正真实数据 |
| 通知不来 | app权限、系统通知开关、电池限制、调度窗口 | 建永驻服务、补发多天过期提醒 |
| UI instrumentation挂起 | 设备解锁、前台、ActivityScenario intent、测试日志 | 把 force-stop 的结果记为通过 |
| 安装拒绝 | USB 安装提示、安全拦截、正确包与证书 | 重复无限安装、uninstall生产包 |
| 文档互相矛盾 | 用户决定日期、AGENTS优先级、最终验收记录 | 按最早文档倒退现行规则 |

## 8. 交付/提交清单

- [ ] 修改只涉及本次需求；未触及冻结 mobile 或无关 .pnpm-store。
- [ ] 数据实体/owner/contract/兼容/回退明确；没有真实数据或秘密进入 diff。
- [ ] 合适测试完成，失败与未测边界如实记录；不把编译通过等同设备验收。
- [ ] 更新受影响文档，历史和现行状态可区分；输出产物仍在 ignore 目录。
- [ ] `git diff --check`、显式 stage 本轮文件，检查 staged diff，提交推送当前已约定分支。
- [ ] 合并 main、Web发布、Worker部署、APK分发分别核实，不把 push 当作所有环境已更新。
- [ ] 报告 Progress 9/9、Completed、Verified、Compatibility、Data changes、Known risks、Next prerequisite；后续阶段须单独确认。

## 9. 本次交接整理的验证范围

本次只做文档整理、入口修正、Git 文件清单覆盖与链接检查，并执行 Node 回归。没有重新签名/安装 APK、部署 Worker、合并 main、生成真实 AI 简评、迁移 routine 或读取生产健康数据；9 月 Android/真机证据保留原日期。

2026-11-05 交接门禁：Node **67/67** 通过；逐文件索引 **320/320** 唯一覆盖；8份新增/修改文档中的 **402** 个本地链接有效；编码、凭据形态检查与 `git diff --check` 通过。验证脚本和日志在忽略目录 `outputs/handoff-2026-11-05/`，只包含本轮文档验证信息与测试输出。索引生成及校验脚本属于本机辅助产物，不是新生产依赖。
