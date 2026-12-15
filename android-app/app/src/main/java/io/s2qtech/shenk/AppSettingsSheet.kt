package io.s2qtech.shenk

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Alarm
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Storage
import androidx.compose.material.icons.rounded.SyncProblem
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import io.s2qtech.shenk.sync.AiProviderSettings
import io.s2qtech.shenk.sync.AiProviderConnectionException
import io.s2qtech.shenk.sync.AiProviderConnectionFailure
import io.s2qtech.shenk.sync.DailyReviewRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

@Composable
fun AppSettingsSheet(
    onReminders: () -> Unit,
    onAiService: () -> Unit,
    onBackup: () -> Unit,
    conflictCount: Int = 0,
    onConflicts: () -> Unit = {},
) {
    val uriHandler = LocalUriHandler.current
    var updateLinkFailed by remember { mutableStateOf(false) }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 22.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SheetHeader("设置", "提醒、AI 服务与本机数据")
        Spacer(Modifier.height(2.dp))
        SecondaryActionRow(Icons.Rounded.Alarm, "提醒", "晨起、午间和周复盘", onReminders, testTag = "settings-reminders")
        SecondaryActionRow(Icons.Rounded.AutoAwesome, "AI 服务", "身刻教练与每日简评", onAiService, testTag = "settings-ai")
        SecondaryActionRow(Icons.Rounded.Storage, "数据备份", "导出或安全合并业务记录", onBackup, testTag = "settings-backup")
        SecondaryActionRow(
            Icons.Rounded.SystemUpdate,
            "下载更新",
            "在 GitHub 下载签名 APK，由系统确认安装",
            onClick = {
                updateLinkFailed = runCatching { uriHandler.openUri(GITHUB_RELEASES_URL) }.isFailure
            },
            testTag = "settings-updates",
        )
        if (updateLinkFailed) Text("无法打开浏览器，请稍后重试。", color = MaterialTheme.colorScheme.error)
        if (conflictCount > 0) {
            SecondaryActionRow(
                icon = Icons.Rounded.SyncProblem,
                title = "同步冲突",
                subtitle = "$conflictCount 条本机与云端修改需要确认",
                onClick = onConflicts,
                testTag = "settings-conflicts",
                warning = true,
            )
        }
        Spacer(Modifier.height(24.dp))
    }
}

internal const val GITHUB_RELEASES_URL = "https://github.com/s2qTech/shenk/releases"

@Composable
fun DataBackupSheet(
    busy: Boolean,
    onExport: () -> Unit,
    onImport: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 22.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SheetHeader("数据备份", "通过系统文件选择器保存或恢复业务记录")
        Spacer(Modifier.height(2.dp))
        SecondarySectionCard {
            Text("隐私与恢复规则", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(8.dp))
            Text("备份不包含 API Key、云端令牌、迁移码、同步队列或冲突记录。", color = MaterialTheme.colorScheme.secondary)
            Spacer(Modifier.height(6.dp))
            Text("恢复只补充缺失记录；同 ID 内容不同时会跳过，绝不覆盖本机现有修改。", color = MaterialTheme.colorScheme.secondary)
        }
        Button(
            onClick = onExport,
            enabled = !busy,
            modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
        ) { Text(if (busy) "正在处理" else "导出 JSON 备份") }
        OutlinedButton(
            onClick = onImport,
            enabled = !busy,
            modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
        ) { Text("从 JSON 安全恢复") }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
fun AiProviderSettingsSheet(repository: DailyReviewRepository, onMessage: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    val keyboard = LocalSoftwareKeyboardController.current
    var saved by remember { mutableStateOf(AiProviderSettings()) }
    var compatible by remember { mutableStateOf(false) }
    var endpoint by remember { mutableStateOf("") }
    var model by remember { mutableStateOf("") }
    val settings = if (compatible) AiProviderSettings("openai_compatible", endpoint.trim().trimEnd('/'), model.trim())
        else AiProviderSettings()
    var hasKey by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf(false) }
    var apiKey by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf<String?>(null) }
    var success by remember { mutableStateOf<Boolean?>(null) }

    LaunchedEffect(Unit) {
        saved = repository.providerSettings()
        compatible = saved.provider == "openai_compatible"
        if (compatible) {
            endpoint = saved.baseUrl
            model = saved.model
        }
        hasKey = repository.hasProviderKey()
        editing = !hasKey
    }

    Column(
        Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 22.dp, vertical = 8.dp),
    ) {
        SheetHeader("AI 服务", "每日简评和调整草案使用同一个模型。")
        Spacer(Modifier.height(14.dp))
        CoachIdentity(
            title = dailyReviewModelLabel(saved.model),
            subtitle = if (hasKey) saved.baseUrl else "尚未配置 API Key",
        )

        if (editing) {
            Spacer(Modifier.height(16.dp))
            OutlinedButton(
                onClick = {
                    compatible = !compatible
                    apiKey = ""
                    status = null
                },
                enabled = !busy, modifier = Modifier.fillMaxWidth(),
            ) { Text(if (compatible) "使用默认 DeepSeek" else "使用其他兼容模型") }
            if (compatible) {
                Spacer(Modifier.height(12.dp))
                Text("需要支持 Chat Completions 和 JSON 输出。生成时，所选服务会收到本次所需的训练与身体记录。",
                    style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(value = endpoint, onValueChange = { endpoint = it; apiKey = "" },
                    label = { Text("服务地址") }, placeholder = { Text("https://…/v1") },
                    singleLine = true, enabled = !busy, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(value = model, onValueChange = { model = it.trim() },
                    label = { Text("模型 ID") }, singleLine = true, enabled = !busy, modifier = Modifier.fillMaxWidth())
            }
            Spacer(Modifier.height(16.dp))
            OutlinedTextField(
                value = apiKey,
                enabled = !busy,
                onValueChange = { apiKey = it },
                label = { Text(if (hasKey) "新 API Key" else "API Key") },
                supportingText = { Text(if (settings != saved) "更换服务或模型后，请输入对应的密钥" else "密钥在本机加密保存，测试失败保留原配置") },
                visualTransformation = PasswordVisualTransformation(),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = {
                    keyboard?.hide()
                    busy = true
                    status = "正在测试连接…"
                    success = null
                    scope.launch {
                        try {
                            val ok = withTimeout(35_000) {
                                repository.testAndConfigureProvider(settings, apiKey.takeIf { it.isNotBlank() })
                            }
                            success = ok
                            status = if (ok) "连接成功，配置已保存" else "连接失败，原有配置未更改"
                            if (ok) {
                                saved = settings
                                hasKey = true
                                editing = false
                                apiKey = ""
                                onMessage("AI 服务连接成功")
                            }
                        } catch (_: TimeoutCancellationException) {
                            success = false
                            status = "连接超时，原有配置未更改"
                        } catch (error: CancellationException) {
                            throw error
                        } catch (error: AiProviderConnectionException) {
                            success = false
                            status = when (error.failure) {
                                AiProviderConnectionFailure.CLOUD_AUTH -> "身刻云端授权已失效，请先重新同步配置；原有密钥未更改"
                                AiProviderConnectionFailure.KEY_REJECTED -> "AI 服务拒绝了该 API Key，请确认复制完整；原有密钥未更改"
                                AiProviderConnectionFailure.BALANCE_OR_QUOTA -> "AI 服务账户余额或调用额度不足；原有密钥未更改"
                                AiProviderConnectionFailure.RATE_LIMITED -> "AI 服务当前请求过多，请稍后再试；原有密钥未更改"
                                AiProviderConnectionFailure.MODEL_UNAVAILABLE -> "所选模型当前不可用或账户无权使用；原有密钥未更改"
                                AiProviderConnectionFailure.PROVIDER_UNAVAILABLE -> "云端暂时无法连接 AI 服务，请稍后再试；原有密钥未更改"
                                AiProviderConnectionFailure.INVALID_RESPONSE -> "AI 服务已响应，但连接测试结果异常；原有密钥未更改"
                                AiProviderConnectionFailure.NETWORK -> "手机无法连接身刻云端，请检查网络或代理；原有密钥未更改"
                                AiProviderConnectionFailure.UNKNOWN -> "连接测试失败，原有密钥未更改"
                            }
                        } catch (error: IllegalStateException) {
                            success = false
                            status = if (error.message == "ai_jobs_pending") "有简评正在等待处理，请完成后再切换模型。"
                                else "无法保存配置，请检查云端连接。"
                        } catch (_: Exception) {
                            success = false
                            status = "连接失败，请检查密钥或网络；原有配置未更改"
                        } finally {
                            busy = false
                        }
                    }
                },
                enabled = !busy && settings.configured && ((hasKey && settings == saved) || apiKey.isNotBlank()),
                modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
            ) {
                if (busy) {
                    CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(10.dp))
                    Text("正在测试")
                } else {
                    Text("保存并测试")
                }
            }
        } else {
            Spacer(Modifier.height(14.dp))
            OutlinedButton(
                onClick = {
                    status = null
                    success = null
                    editing = true
                },
                modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
            ) { Text("更换模型或密钥") }
        }

        status?.let {
            ShenkStatePanel(
                title = when {
                    busy -> "正在测试连接"
                    success == true -> "连接成功"
                    success == false -> "连接未完成"
                    else -> "连接状态"
                },
                message = it,
                tone = when {
                    busy -> ShenkStateTone.PROGRESS
                    success == true -> ShenkStateTone.SUCCESS
                    success == false && (it.contains("网络") || it.contains("云端")) -> ShenkStateTone.OFFLINE
                    success == false -> ShenkStateTone.ERROR
                    else -> ShenkStateTone.NEUTRAL
                },
                compact = true,
                modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
            )
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
internal fun SheetHeader(title: String, subtitle: String) {
    SpaceHeading(title, subtitle)
}
