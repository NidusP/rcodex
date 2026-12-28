import type { ProviderConnectivityReport } from "./app-model";
import type { ModelExposureSummary } from "./model-exposure";
import {
  connectivityLabels,
  isWorkspaceSelectableModelId,
  looksLikeGptModelId,
} from "./components/model-labels";

/** 工作区准入判断所需探针字段（与完整连通性报告兼容）。 */
export type WorkspaceProbeReport = Pick<
  ProviderConnectivityReport,
  | "status"
  | "modelsCheck"
  | "textCheck"
  | "errorCode"
  | "wireApi"
>;

const probeErrorLabels: Record<string, string> = {
  gpt_codex_client_required:
    "GPT 文本探针需 Codex 客户端身份（参考探针）；隔离 App 内可再验证",
  upstream_http_error: "上游 HTTP 错误（如 503 服务不可用）",
  upstream_timeout: "上游响应超时",
  upstream_unreachable: "无法连接上游",
  upstream_unauthorized: "上游认证失败",
  upstream_route_unsupported: "上游不支持该路由",
  upstream_cli_rejected: "上游拒绝非 Codex 客户端",
  upstream_transport_error: "上游传输错误",
};

export function probeErrorLabel(code: string | null | undefined) {
  if (!code) return null;
  return probeErrorLabels[code] ?? code;
}

/** cli_only 参考探针：列表展示「可用?」时的悬停说明。 */
export const GPT_CODEX_REFERENCE_CHANNEL_HINT =
  "限制仅 Codex 客户端可用，可启动隔离 App 进行测试";

export function workspaceChannelListStatus(input: {
  configured: boolean;
  report: WorkspaceProbeReport | null | undefined;
  selectable: boolean;
}) {
  if (!input.configured) {
    return {
      statusLabel: "未配置",
      statusTone: "未配置",
      statusHint: undefined as string | undefined,
    };
  }
  if (!input.report) {
    return {
      statusLabel: "未检测",
      statusTone: "未检测",
      statusHint: undefined,
    };
  }
  if (
    input.selectable &&
    channelShowsGptCodexReferenceHint(input.report)
  ) {
    return {
      statusLabel: "可用 ?",
      statusTone: "可用",
      statusHint: GPT_CODEX_REFERENCE_CHANNEL_HINT,
    };
  }
  if (input.selectable && providerProtocolReady(input.report)) {
    return {
      statusLabel: "可用",
      statusTone: "可用",
      statusHint: undefined,
    };
  }
  return {
    statusLabel: "不可用",
    statusTone: "不可用",
    statusHint: undefined,
  };
}

export function channelProtocolConfirmed(
  wireApi: "responses" | "chat_completions" | null | undefined,
) {
  return wireApi === "responses" || wireApi === "chat_completions";
}

/** 文本与模型列表探针均通过。 */
export function providerProtocolReady(
  report: WorkspaceProbeReport | null | undefined,
) {
  if (!report) return false;
  return (
    report.status === "ready" &&
    report.modelsCheck === "ready" &&
    report.textCheck === "ready" &&
    channelProtocolConfirmed(report.wireApi)
  );
}

/** cli_only 特例：仅 GPT 文本探针 official clients only，仍写入 wire 供工作区/Gateway。 */
export function isGptCodexReferenceProbe(
  report: WorkspaceProbeReport | null | undefined,
) {
  if (!report) return false;
  return (
    report.status === "ready" &&
    report.modelsCheck === "ready" &&
    report.textCheck === "failed" &&
    report.errorCode === "gpt_codex_client_required" &&
    channelProtocolConfirmed(report.wireApi)
  );
}

/** 渠道列表「可用?」：按 error_code 兜底，避免快照缺字段时只有「可用」无说明。 */
export function channelShowsGptCodexReferenceHint(
  report: WorkspaceProbeReport | null | undefined,
) {
  if (!report) return false;
  return (
    isGptCodexReferenceProbe(report) ||
    report.errorCode === "gpt_codex_client_required"
  );
}

/** 与后端 `provider_workspace_admissible` 对齐：全量协议确认或 GPT 参考探针。 */
export function providerWorkspaceProbeAdmissible(
  report: WorkspaceProbeReport | null | undefined,
) {
  return providerProtocolReady(report) || isGptCodexReferenceProbe(report);
}

export function exposedWorkspaceModels(
  exposures: readonly ModelExposureSummary[] | undefined,
) {
  return (exposures ?? []).filter(
    (model) =>
      model.exposed && isWorkspaceSelectableModelId(model.upstreamModelId),
  );
}

export function hasExposedGptWorkspaceModel(
  exposures: readonly ModelExposureSummary[] | undefined,
) {
  return exposedWorkspaceModels(exposures).some((model) =>
    looksLikeGptModelId(model.upstreamModelId, model.upstreamModelId),
  );
}

/** 模型渠道列表 / 状态徽章：悬停说明不可用原因。 */
export function connectivityStatusHint(
  report: WorkspaceProbeReport | null | undefined,
) {
  if (!report) {
    return "尚未执行连通性检测。";
  }
  const status = connectivityLabels[report.status] ?? report.status;
  const errorText = probeErrorLabel(report.errorCode);
  if (providerWorkspaceProbeAdmissible(report)) {
    if (isGptCodexReferenceProbe(report)) {
      return `最近检测：${status}；${errorText ?? report.errorCode ?? ""}（已允许仅用 GPT 加入工作区）。`;
    }
    return `最近检测：${status}，协议已确认。`;
  }
  if (errorText) {
    return `最近检测：${status}。${errorText}。不能加入隔离工作区，请修复后重新检测。`;
  }
  if (report.textCheck === "failed" && report.modelsCheck === "ready") {
    return `最近检测：${status}。文本探针未通过，不能加入隔离工作区。`;
  }
  return `最近检测：${status}。探针未确认协议，不能加入隔离工作区。`;
}

/** 添加渠道菜单：不可用项的禁用原因。 */
export function workspaceChannelBlockReason(input: {
  configured: boolean;
  report: WorkspaceProbeReport | null | undefined;
  exposures: readonly ModelExposureSummary[] | undefined;
  exposureError: string | undefined;
  exposuresLoaded: boolean;
}) {
  if (!input.configured) {
    return "请先补全此模型渠道的 API Key。";
  }
  if (input.exposureError) {
    return input.exposureError;
  }
  if (!input.exposuresLoaded) {
    return "正在读取模型透出状态。";
  }
  if (exposedWorkspaceModels(input.exposures).length === 0) {
    return "请先在模型渠道中选择要透出的模型。";
  }
  if (!providerWorkspaceProbeAdmissible(input.report)) {
    return connectivityStatusHint(input.report);
  }
  if (
    !providerProtocolReady(input.report) &&
    !(
      isGptCodexReferenceProbe(input.report) &&
      hasExposedGptWorkspaceModel(input.exposures)
    )
  ) {
    return "请先检测此模型渠道；非 GPT 模型须协议已确认，GPT 须为参考探针（Codex 客户端限制）后再添加。";
  }
  return undefined;
}

/** 添加渠道：已透出对话模型，且探针允许加入工作区。 */
export function channelCanAddToWorkspace(input: {
  configured: boolean;
  report: WorkspaceProbeReport | null | undefined;
  exposures: readonly ModelExposureSummary[] | undefined;
  exposureError: string | undefined;
  exposuresLoaded: boolean;
}) {
  if (!input.configured || input.exposureError || !input.exposuresLoaded) {
    return false;
  }
  if (exposedWorkspaceModels(input.exposures).length === 0) {
    return false;
  }
  if (!providerWorkspaceProbeAdmissible(input.report)) {
    return false;
  }
  if (providerProtocolReady(input.report)) {
    return true;
  }
  return (
    isGptCodexReferenceProbe(input.report) &&
    hasExposedGptWorkspaceModel(input.exposures)
  );
}

/** 勾选工作区模型：GPT 在渠道已准入时可选；非 GPT 仍须协议已确认。 */
export function workspaceModelCanJoin(
  report: WorkspaceProbeReport | null | undefined,
  upstreamModelId: string,
) {
  if (looksLikeGptModelId(upstreamModelId, upstreamModelId)) {
    return providerWorkspaceProbeAdmissible(report);
  }
  return providerProtocolReady(report);
}