import { useEffect, useState } from "react";
import { Alert, Button, ColorPicker, NumberInput, Select, Switch, Tooltip } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { ControlDrawer } from "../model-utility/drawer-layout";
import { useAppState } from "../app-state";
import type { ThemeMode } from "../../app-model";
import { BUNDLED_PRODUCT_VERSION, getAppProductVersion } from "../../app-product-version";
import "./settings-drawer.css";

type SettingsSection =
  | "appearance"
  | "runtime"
  | "gateway"
  | "about";

type ApprovalPolicy = "on-request" | "never";

type CodexRuntimePreferences = {
  workspaceWrite: boolean;
  sandboxNetwork: boolean;
  statusLineGitBranch: boolean;
  multiAgentV2: boolean;
  approvalPolicy: ApprovalPolicy;
};

type GatewaySettings = {
  bindHost: string;
  port: number;
  defaultPort: number;
  editable: boolean;
  disabledReason: string | null;
};

const approvalPolicyOptions: Array<{ value: ApprovalPolicy; label: string }> = [
  { value: "on-request", label: "询问" },
  { value: "never", label: "默认通过" },
];

const themeOptions: Array<{ value: ThemeMode; label: string }> = [
  { value: "light", label: "亮色" },
  { value: "dark", label: "暗色" },
  { value: "system", label: "跟随系统" },
];

const accentSwatches = [
  "#1098ad",
  "#0ca678",
  "#1c7ed6",
  "#7048e8",
  "#f76707",
];

const sections: Array<{ id: SettingsSection; label: string }> = [
  { id: "appearance", label: "外观" },
  { id: "runtime", label: "Codex 运行偏好" },
  { id: "gateway", label: "Gateway" },
  { id: "about", label: "关于" },
];

const productDefaultPrefs: CodexRuntimePreferences = {
  workspaceWrite: true,
  sandboxNetwork: true,
  statusLineGitBranch: true,
  multiAgentV2: true,
  approvalPolicy: "on-request",
};

/**
 * @component SettingsDrawer
 * @description 全屏设置抽屉：左栏分类、右栏内容。运行偏好对全部隔离空间生效。
 */
export function SettingsDrawer() {
  const {
    utilityDrawer,
    setUtilityDrawer,
    gateway,
    refresh,
    codexInstallation,
    openReleasePage,
    themeMode,
    setThemeMode,
    accent,
    setAccent,
  } = useAppState();
  const [section, setSection] = useState<SettingsSection>("appearance");
  const [prefs, setPrefs] = useState<CodexRuntimePreferences>(productDefaultPrefs);
  const [prefsLoading, setPrefsLoading] = useState(false);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const [gatewaySettings, setGatewaySettings] = useState<GatewaySettings | null>(null);
  const [gatewayPortDraft, setGatewayPortDraft] = useState<number | string>(43123);
  const [gatewayLoading, setGatewayLoading] = useState(false);
  const [gatewaySaving, setGatewaySaving] = useState(false);
  const [gatewayError, setGatewayError] = useState<string | null>(null);
  const gatewayPortUsage = "下次启动隔离实例时使用新端口。";
  const gatewayPortDescription = gatewaySettings
    ? `推荐端口 ${gatewaySettings.defaultPort}。${gatewaySettings.disabledReason ?? gatewayPortUsage}`
    : gatewayPortUsage;
  const opened = utilityDrawer === "settings";
  const portLabel =
    gateway.port != null
      ? `${gateway.bindHost ?? "127.0.0.1"}:${gateway.port}`
      : "127.0.0.1:43123（默认）";
  const cliVersion = codexInstallation?.version?.trim() || null;
  const appVersion = codexInstallation?.appVersion?.trim() || null;
  const [rcodexVersion, setRcodexVersion] = useState(BUNDLED_PRODUCT_VERSION);

  useEffect(() => {
    if (!opened) return;
    let cancelled = false;
    void getAppProductVersion().then((version) => {
      if (!cancelled) setRcodexVersion(version);
    });
    return () => {
      cancelled = true;
    };
  }, [opened, section]);

  useEffect(() => {
    if (!opened || section !== "runtime") return;
    let cancelled = false;
    setPrefsLoading(true);
    setPrefsError(null);
    void invoke<CodexRuntimePreferences>("get_codex_runtime_preferences")
      .then((value) => {
        if (!cancelled) setPrefs(value);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setPrefsError(
            error instanceof Error ? error.message : String(error ?? "读取失败"),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setPrefsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [opened, section]);

  useEffect(() => {
    if (!opened || section !== "gateway") return;
    let cancelled = false;
    setGatewayLoading(true);
    setGatewayError(null);
    void invoke<GatewaySettings>("get_gateway_settings")
      .then((value) => {
        if (cancelled) return;
        setGatewaySettings(value);
        setGatewayPortDraft(value.port);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setGatewayError(error instanceof Error ? error.message : String(error ?? "读取失败"));
        }
      })
      .finally(() => {
        if (!cancelled) setGatewayLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [opened, section]);

  async function saveGatewayPort() {
    const port = typeof gatewayPortDraft === "number" ? gatewayPortDraft : Number(gatewayPortDraft);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      setGatewayError("Gateway 端口必须在 1024 到 65535 之间。");
      return;
    }
    setGatewaySaving(true);
    setGatewayError(null);
    try {
      const saved = await invoke<GatewaySettings>("update_gateway_settings", {
        input: { port },
      });
      setGatewaySettings(saved);
      setGatewayPortDraft(saved.port);
      void refresh().catch(() => undefined);
    } catch (error: unknown) {
      setGatewayError(error instanceof Error ? error.message : String(error ?? "保存失败"));
    } finally {
      setGatewaySaving(false);
    }
  }

  async function patchPrefs(next: CodexRuntimePreferences) {
    const previous = prefs;
    setPrefs(next);
    setPrefsSaving(true);
    setPrefsError(null);
    try {
      const saved = await invoke<CodexRuntimePreferences>(
        "update_codex_runtime_preferences",
        { input: next },
      );
      setPrefs(saved);
    } catch (error: unknown) {
      setPrefs(previous);
      setPrefsError(
        error instanceof Error ? error.message : String(error ?? "保存失败"),
      );
    } finally {
      setPrefsSaving(false);
    }
  }

  return (
    <ControlDrawer
      opened={opened}
      onClose={() => setUtilityDrawer(null)}
      title="设置"
      size="100%"
      withBackButton
      bodyClassName="settings-drawer-body"
    >
      <div className="settings-shell">
        <nav className="settings-nav" aria-label="设置分类">
          {sections.map((item) => (
            <button
              key={item.id}
              type="button"
              className="settings-nav-item"
              aria-current={section === item.id ? "page" : undefined}
              onClick={() => setSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <section className="settings-pane" aria-live="polite">
          {section === "appearance" ? (
            <>
              <div className="settings-pane-title"><h3>外观</h3></div>
              <div className="settings-pane-content">
                <p>调整 R Codex 控制面的主题和强调色。页面主题会立即生效；系统标题栏跟随操作系统外观。</p>
                <div className="settings-appearance-list">
                  <div className="settings-appearance-row">
                    <div>
                      <strong>主题</strong>
                      <small>选择亮色、暗色或跟随系统。</small>
                    </div>
                    <Select
                      className="settings-appearance-select"
                      aria-label="主题"
                      data={themeOptions}
                      value={themeMode}
                      onChange={(value) => {
                        if (value === "light" || value === "dark" || value === "system") {
                          setThemeMode(value);
                        }
                      }}
                    />
                  </div>
                  <div className="settings-appearance-row settings-appearance-color-row">
                    <div>
                      <strong>强调色</strong>
                      <small>用于按钮、状态和选中项。</small>
                    </div>
                    <ColorPicker
                      aria-label="强调色"
                      format="hex"
                      value={accent}
                      onChange={setAccent}
                      swatches={accentSwatches}
                      swatchesPerRow={5}
                    />
                  </div>
                  <div className="settings-appearance-row">
                    <div>
                      <strong>界面语言</strong>
                      <small>当前界面使用简体中文，其他语言将在本地化资源接入后开放。</small>
                    </div>
                    <Select
                      className="settings-appearance-select"
                      aria-label="界面语言"
                      data={[{ value: "zh-CN", label: "简体中文" }]}
                      value="zh-CN"
                      disabled
                    />
                  </div>
                </div>
              </div>
            </>
          ) : null}
          {section === "runtime" ? (
            <>
              <div className="settings-pane-title"><h3>Codex 运行偏好</h3></div>
              <div className="settings-pane-content">
                <p>
                对全部隔离空间统一生效。保存后需<strong>重启</strong>正在运行的实例才会写入其
                config；不改路由、渠道或凭据。
                </p>
                <dl className="settings-version-line">
                <dt>本机 Codex</dt>
                <dd>
                  CLI {cliVersion ?? "未检测到"}
                  {" · "}
                  App {appVersion ?? "未检测到"}
                </dd>
                </dl>
                <Alert
                className="settings-runtime-note"
                color="gray"
                variant="light"
                title="配置生效方式"
              >
                这些设置在隔离实例下次启动时应用。不同 Codex 版本可能有不同效果；若隔离配置使用命名权限方案，工作区写入和沙箱出网设置可能不生效。
                </Alert>
                {prefsError ? (
                <p className="settings-error" role="alert">
                  {prefsError}
                </p>
                ) : null}
                <div className="settings-pref-list" aria-busy={prefsLoading || prefsSaving}>
                <RuntimePrefSelectRow
                  title="命令审批"
                  hint="写入 approval_policy，并清掉 approvals_reviewer。询问 = on-request（离开沙箱前确认）；默认通过 = never（不再弹审批）。产品默认询问；不开放 granular 细项（0.162 缺省易直接拒沙箱提权）。"
                  badge="收口"
                  selectProps={{
                    data: approvalPolicyOptions,
                    value: prefs.approvalPolicy,
                    disabled: prefsLoading || prefsSaving,
                    "aria-label": "命令审批",
                    onChange: (value) => {
                      if (value !== "on-request" && value !== "never") return;
                      void patchPrefs({ ...prefs, approvalPolicy: value });
                    },
                  }}
                />
                <RuntimePrefRow
                  title="工作区可写"
                  hint="开 = workspace-write，关 = read-only。若隔离 config 已设命名 default_permissions，此项可能被 Codex 忽略；R Codex 检测到后不会硬写冲突键。"
                  badge="收口"
                  switchProps={{
                    checked: prefs.workspaceWrite,
                    disabled: prefsLoading || prefsSaving,
                    "aria-label": "工作区可写",
                    onChange: (event) =>
                      void patchPrefs({
                        ...prefs,
                        workspaceWrite: event.currentTarget.checked,
                      }),
                  }}
                />
                <RuntimePrefRow
                  title="沙箱内允许出网"
                  hint="写入 [sandbox_workspace_write].network_access。旧顶层 network_access=&quot;enabled&quot; 在较新 CLI 无效，启动时会清掉并改走此表。出网仍可能先询问审批。"
                  badge="收口"
                  switchProps={{
                    checked: prefs.sandboxNetwork,
                    disabled: prefsLoading || prefsSaving,
                    "aria-label": "沙箱内允许出网",
                    onChange: (event) =>
                      void patchPrefs({
                        ...prefs,
                        sandboxNetwork: event.currentTarget.checked,
                      }),
                  }}
                />
                <RuntimePrefRow
                  title="状态栏显示 git 分支"
                  hint="在 [tui].status_line 追加 git-branch。状态栏选项随 Codex 版本变化，实际显示以当前版本为准。主要用于命令行界面。"
                  badge="收口"
                  switchProps={{
                    checked: prefs.statusLineGitBranch,
                    disabled: prefsLoading || prefsSaving,
                    "aria-label": "状态栏显示 git 分支",
                    onChange: (event) =>
                      void patchPrefs({
                        ...prefs,
                        statusLineGitBranch: event.currentTarget.checked,
                      }),
                  }}
                />
                <RuntimePrefRow
                  title="协作多智能体"
                  hint="写入 features.multi_agent_v2 布尔（开 true / 关 false）。Codex 0.160+ 若写成嵌套表会丢掉 collaboration 工具；R Codex 固定布尔形状，播种拷来的表也会被纠正。"
                  badge="收口"
                  switchProps={{
                    checked: prefs.multiAgentV2,
                    disabled: prefsLoading || prefsSaving,
                    "aria-label": "协作多智能体",
                    onChange: (event) =>
                      void patchPrefs({
                        ...prefs,
                        multiAgentV2: event.currentTarget.checked,
                      }),
                  }}
                />
                </div>
              </div>
            </>
          ) : null}
          {section === "gateway" ? (
            <>
              <div className="settings-pane-title"><h3>Gateway</h3></div>
              <div className="settings-pane-content">
                <p>本机回环转发服务。监听地址固定为 127.0.0.1，端口可以在没有运行中隔离实例时修改。</p>
                {gatewayError ? <p className="settings-error" role="alert">{gatewayError}</p> : null}
                <div className="settings-gateway-form">
                  <NumberInput
                    label="监听端口"
                    description={gatewayPortDescription}
                    min={1024}
                    max={65535}
                    value={gatewayPortDraft}
                    disabled={gatewayLoading || gatewaySaving || !gatewaySettings?.editable}
                    onChange={setGatewayPortDraft}
                  />
                  <Button
                    type="button"
                    onClick={() => void saveGatewayPort()}
                    loading={gatewaySaving}
                    disabled={gatewayLoading || !gatewaySettings?.editable}
                  >
                    保存端口
                  </Button>
                </div>
                <dl>
                  <dt>监听</dt>
                  <dd>{gateway.bindHost ?? gatewaySettings?.bindHost ?? "127.0.0.1"}:{gatewaySettings?.port ?? gateway.port ?? 43123}</dd>
                  <dt>状态</dt>
                  <dd>{gateway.state}</dd>
                  <dt>活动绑定</dt>
                  <dd>{gateway.activeBindings}</dd>
                  <dt>进行中请求</dt>
                  <dd>{gateway.inFlightRequests}</dd>
                </dl>
              </div>
            </>
          ) : null}
          {section === "about" ? (
            <>
              <div className="settings-pane-title"><h3>关于</h3></div>
              <div className="settings-pane-content">
                <p>R Codex 是 Codex 的本机多渠道路由控制面。它将多个 API Key 模型渠道聚合为一份目录，经本机回环 Gateway 按模型精确转发。</p>
                <p>受管理的 Codex App 和 CLI 使用独立工作区、会话和桌面数据。默认 Codex 环境保持独立。</p>
                <dl>
                  <dt>R Codex 版本</dt>
                  <dd>{rcodexVersion}</dd>
                  <dt>本机 Codex CLI</dt>
                  <dd>{cliVersion ?? "未检测到"}</dd>
                  <dt>本机 Codex App</dt>
                  <dd>{appVersion ?? "未检测到"}</dd>
                  <dt>Gateway</dt>
                  <dd>{gateway.bindHost ?? "127.0.0.1"}:{gateway.port ?? 43123}</dd>
                  <dt>数据范围</dt>
                  <dd>本机存储，模型请求经用户选择的 Provider 转发</dd>
                </dl>
                <div className="settings-actions">
                  <Button type="button" variant="default" onClick={openReleasePage}>
                    打开发布页
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </ControlDrawer>
  );
}

function RuntimePrefMeta({
  title,
  hint,
  badge,
}: {
  title: string;
  hint: string;
  badge: "收口" | "锁定";
}) {
  return (
    <div>
      <div className="settings-pref-title">
        <strong>{title}</strong>
        <Tooltip
          label={
            badge === "锁定"
              ? "产品安全合同，不可在此关闭。"
              : "R Codex 在隔离实例启动时应用此设置，实际效果受 Codex 版本和配置影响。"
          }
          withArrow
          multiline
          maw={280}
          classNames={{ tooltip: "control-tooltip" }}
        >
          <span
            className={
              badge === "锁定"
                ? "settings-pref-badge is-locked"
                : "settings-pref-badge is-normalized"
            }
          >
            {badge}
          </span>
        </Tooltip>
      </div>
      <small>{hint}</small>
    </div>
  );
}

/**
 * @component RuntimePrefRow
 * @description 运行偏好一行：标题、说明、收口/锁定标记与开关。
 */
function RuntimePrefRow({
  title,
  hint,
  badge,
  switchProps,
}: {
  title: string;
  hint: string;
  badge: "收口" | "锁定";
  switchProps: React.ComponentProps<typeof Switch>;
}) {
  return (
    <div className="settings-pref-row">
      <RuntimePrefMeta title={title} hint={hint} badge={badge} />
      <Switch {...switchProps} />
    </div>
  );
}

/**
 * @component RuntimePrefSelectRow
 * @description 运行偏好一行：标题、说明与下拉选项。
 */
function RuntimePrefSelectRow({
  title,
  hint,
  badge,
  selectProps,
}: {
  title: string;
  hint: string;
  badge: "收口" | "锁定";
  selectProps: React.ComponentProps<typeof Select>;
}) {
  return (
    <div className="settings-pref-row">
      <RuntimePrefMeta title={title} hint={hint} badge={badge} />
      <Select
        className="settings-pref-select"
        size="xs"
        allowDeselect={false}
        {...selectProps}
      />
    </div>
  );
}
