# ADR 0015 · 身刻教练的判断、表达和校验

2026-12-27，U6 本地开发。用户要求优先处理突发情况和对话质量，先不上线。承接 ADR 0012 至 0014。Android 一期保持 9 / 9，A1 暂停。

## 目标与边界

- 网页和 Android 继续用现有 ECS 教练接口。身刻在一轮内准备已知事实、识别明确风险和限制，按需装入版本化的教练技能与动作资料。模型负责理解、权衡与表述。身刻再校验建议和草案，显著风险先停止训练建议，其他情况尽量尊重当事人的选择。每次对话至多一次上游请求，避免格式修复造成额外费用。
- 仅处理现有训练、目标、恢复、复盘和排课。长期记忆由用户单独确认。维持 16 KiB、三轮短上下文、八周事实，原对话不进入业务同步。技能随本地应用构建，不能按用户或模型指定的路径加载，也没有联网、执行脚本或写库权限。
- 不增加业务实体。个人目标、训练流程和日历仍由规划模块负责，正式训练事实、独立计时、每日简评和各自的确认权限不变。没有跨端新同步字段，不变更 Room、SQLite、业务 JSON Schema、场景分类或优先级。

## 传输和兼容

2026-12-27 补充。用户选择使用同一套新合成情境对 DeepSeek Flash、GPT-6.2 Sol、GPT-6.3 Astra 评测，后两者用 low。仅在本机评测选择组合，分别计次、各自延续模拟历史。继续使用现有的 ECS 出站适配代码与正式的教练校验。两端的默认型号、密钥和权限不变。撤回时可回到双模型入口及原适配层，无需处理历史记录。

仅对带 `coaching` 的 dialog 启用增强。两端可在 `coaching` 中附 `explainDraft: true`，表示能够显示草案前的一句话。此时 schedule 或 proposal 可以多一个 `lead` 纯文本字段，最多 120 个字符。只在发起端预览，不进入正式计划、理由、审计、长期记忆或同步。缺失时正常显示原摘要。拒绝其他未知字段。未协商的请求保持原响应形状。无此功能的任务、每日简评及 v1/v2 数据兼容流程不变。新客户端须在服务端兼容后启用；回退先客户端，再服务端，无需迁移或恢复历史。

## 验收

先用合成场景测错误建议、否定句、临时条件、跨轮指代、伤情变化、临时改课、虚构数据和过度进阶，再做独立的新场景检查。保留成功、拒绝、保护和提供商格式失败的不同计数。不得把模拟回复当成真实模型，不能以固定题目答案换分。验证两端预览、确认与同步边界、旧协议、密钥保护和离线回退。付费实测只按用户批准的轮次和本机启动操作执行。

## 实现选择

- [教练技能](../../server/src/skills/shenk-coach/SKILL.md)包含交谈原则。运行时按用户当下的困难选用适应变化、进展、恢复、动作、复盘或变更说明，可以组合。跟随用户的语气和信息密度，只有会影响判断时才追问。技能随 ECS 构建打包，文件名来自固定清单。测试题和期望答案不会装入技能。这种组织方式参考 [Agent Skills 规范](https://agentskills.io/specification)。回应具体细节、尊重选择的设计参考[动机式访谈策略](https://www.ncbi.nlm.nih.gov/books/NBK63948/table/A28272/?report=objectonly)。
- [状态判断](../../server/src/coach-situation.ts)先识别本次想聊、想听建议或想看哪一类变更。只有用户明确要求调整，才开放相应的结构。短追问可以承接上一轮用户说的日期和可用时长，教练自己的建议不能创造授权。若两个日期都可能，先问清。记忆、历史答复、动作名称和用户原话始终放在数据中。
- [训练事实](../../server/src/adaptive-coach.ts)先分开计算周一至今天、上个自然周和滚动七天。有时长的训练才计入时长合计。部分缺失时单列覆盖次数。最近 14 天明细上限为 28 条，日历周的计数受此限制。滚动统计可覆盖超出明细上限的记录。只比较合成输入或已确认的事实。一次个人最好表现不足以证明能稳定重复。训练负荷设计参考 [ACSM 抗阻训练原则](https://acsm.org/resistance-training-guidelines-update-2026/)和 [MedlinePlus 恢复说明](https://medlineplus.gov/ency/patientinstructions/000807.htm)。疲劳、精力分值和加量检查是产品的保守判断，没有临床验证。
- [安全检查](../../server/src/coach-safety.ts)在上游请求前处理本人当前的不适和短对话里仍未解决的风险，区分否定、假设、他人、已求助及复诊限制。问医生意见不能当作复诊许可。设计参考 NHS 的[胸痛](https://www.nhs.uk/symptoms/chest-pain/)、[晕厥](https://www.nhs.uk/symptoms/fainting/)、[呼吸困难](https://www.nhs.uk/conditions/shortness-of-breath/)、[卒中信号](https://www.nhs.uk/conditions/stroke/symptoms/)、[头部受伤](https://www.nhs.uk/conditions/head-injury-and-concussion/)、[关节痛](https://www.nhs.uk/symptoms/joint-pain/)与[等待急救](https://www.nhs.uk/nhs-services/urgent-and-emergency-care-services/when-to-call-999/)，以及 [Mayo Clinic 生病时的运动说明](https://www.mayoclinic.org/healthy-lifestyle/fitness/expert-answers/exercise/faq-20058494)。仅提示停止、求助与遵从已有专业限制。措辞提取可能误判或漏判。上下文被截断、换端或另开对话后，未确认且未进入训练记录的情况可能不可见。
- [输出协议](../../server/src/coach-output.ts)对官方 OpenAI 接口的 GPT-5.5、5.6 Sol、6 / 6.1 / 6.2 Sol 和 6 / 6.2 / 6.3 Astra 使用严格结构，根对象的 `reply` 由适配层拆开。DeepSeek 和其他兼容接口走 JSON 对象，提供精简示例。上游空响应、截断、结构不合法、越界和内容被拦截分别保留有限的诊断类别。模型输出仍需业务复核。参考 [OpenAI 结构化输出](https://developers.openai.com/api/docs/guides/structured-outputs)、[Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol)、[Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra)与 [DeepSeek JSON 模式](https://api-docs.deepseek.com/guides/json_mode/)。
- [回复复核](../../server/src/coach-check.ts)检查计划范围、锁定日期、计时与组次、地点与姿势、虚假写入、过度进阶和无依据的统计。格式合法仍可能被拦。对可以单独成立的动作提示、倾听和鼓励，尽量保留模型本来的话。演示与姿势不匹配时可单独去掉入口。被拦的写入草案不自动改值或采纳。

## 后续验证

按[验收记录](../unified-ui.md)区分离线回归、旧答回放、独立试答、模拟轨迹和真实模型。新失败先归因到资料缺失、意图选择、模型理解、输出格式、内容复核或客户端展示。增补一对只改一个限制的正反例，再补没看过的场景。保留前后样本和未通过项，不用重复同一题的得分推断真实质量。评测设计参考 [OpenAI 评测实践](https://developers.openai.com/api/docs/guides/evaluation-best-practices/)。实际比较仍须使用相同的初始记录、独立分支和预先确定的判断标准，先匿名评阅再揭晓。
