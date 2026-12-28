import { useRef, useState, type FormEvent } from "react";
import { Text, TextInput } from "@mantine/core";
import { Copy } from "lucide-react";
import { maskKey, type Provider } from "../../app-model";
import { isActiveInstanceState, toCommandError } from "../../codex-control";
import { useAppState } from "../app-state";
import { ControlDialog } from "../control-dialog";
import { ControlIconButton, HintedButton } from "../hinted-button";

/**
 * @component EditChannelDialog
 * @description 编辑渠道连接信息。密钥框只接收本次输入，已保存的密钥由桌面端直接复制。
 */
export function EditChannelDialog({
  provider,
  saving,
  onClose,
}: {
  provider: Provider;
  saving: boolean;
  onClose: () => void;
}) {
  const { saveProvider, copyProviderValue, showInfo } = useAppState();
  const [name, setName] = useState(provider.name);
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl);
  const keyInput = useRef<HTMLInputElement>(null);
  const [hasNewKey, setHasNewKey] = useState(false);
  const [copying, setCopying] = useState<"Base URL" | "API Key" | null>(null);
  const [error, setError] = useState("");
  const busy = saving || copying !== null;
  const locked = provider.lockedByInstances.some(({ state }) => isActiveInstanceState(state));
  const address = baseUrl.trim();
  const connectionChanged = address !== provider.baseUrl || hasNewKey;
  const lockMessage = "该渠道正在使用中，停止对应实例后可修改地址和密钥。";
  const canSave = Boolean(name.trim() && address) && !(locked && connectionChanged);

  async function copy(field: "Base URL" | "API Key") {
    if (busy) return;
    setError("");
    setCopying(field);
    const value = field === "Base URL" ? address : keyInput.current?.value;
    try {
      if (value) {
        await copyProviderValue({ source: "input", value });
      } else if (field === "API Key" && provider.configured) {
        await copyProviderValue({ source: "savedApiKey", providerId: provider.id });
      } else {
        return;
      }
      showInfo(`${field} 已复制到剪贴板。`);
    } catch (cause) {
      setError(toCommandError(cause).message);
    } finally {
      setCopying(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canSave) return;
    setError("");
    try {
      if (connectionChanged || name.trim() !== provider.name) {
        await saveProvider(provider, {
          name: name.trim(),
          baseUrl: address,
          apiKey: keyInput.current?.value ?? "",
        });
      }
      onClose();
    } catch (cause) {
      setError(toCommandError(cause).message);
    }
  }

  return (
    <ControlDialog label="编辑模型渠道" onClose={onClose} closeDisabled={busy}>
      <form
        className="launch-dialog edit-channel-dialog"
        aria-labelledby="edit-channel-title"
        onSubmit={submit}
        onChange={() => setError("")}
      >
        <div className="drawer-heading">
          <h2 id="edit-channel-title">编辑模型渠道</h2>
        </div>
        <TextInput
          name="name"
          label="渠道名称"
          data-autofocus
          maxLength={80}
          disabled={saving}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          error={!name.trim() && "请填写渠道名称"}
        />
        <TextInput
          name="baseUrl"
          label="Base URL"
          autoComplete="off"
          spellCheck={false}
          readOnly={locked}
          disabled={saving}
          value={baseUrl}
          onChange={(event) => setBaseUrl(event.currentTarget.value)}
          error={!address && "请填写 Base URL"}
          rightSectionPointerEvents="auto"
          rightSection={
            <ControlIconButton
              aria-label="复制 Base URL"
              title="复制 Base URL"
              disabled={busy || !address}
              disabledReason={busy ? "正在处理渠道信息。" : "请先填写 Base URL。"}
              onClick={() => void copy("Base URL")}
            >
              {copying === "Base URL" ? <span className="loading-spinner" /> : <Copy />}
            </ControlIconButton>
          }
        />
        <TextInput
          ref={keyInput}
          name="apiKey"
          label="API Key"
          type="password"
          autoComplete="new-password"
          placeholder={locked
            ? maskKey(provider.configured)
            : provider.configured ? "已配置，留空保留原密钥" : "未配置，请输入 API Key"}
          readOnly={locked}
          disabled={saving}
          onChange={(event) => setHasNewKey(event.currentTarget.value !== "")}
          rightSectionPointerEvents="auto"
          rightSection={
            <ControlIconButton
              aria-label="复制 API Key"
              title={hasNewKey ? "复制新输入的 API Key" : "复制已保存的 API Key"}
              disabled={busy || (!hasNewKey && !provider.configured)}
              disabledReason={busy ? "正在处理渠道信息。" : "该渠道尚未配置 API Key。"}
              onClick={() => void copy("API Key")}
            >
              {copying === "API Key" ? <span className="loading-spinner" /> : <Copy />}
            </ControlIconButton>
          }
        />
        {locked && <p className="launch-dialog-copy">{lockMessage}</p>}
        {error && <Text role="alert" size="xs" c="red">{error}</Text>}
        <div className="confirm-dialog-actions">
          <HintedButton className="secondary-action" disabled={busy} onClick={onClose}>
            取消
          </HintedButton>
          <HintedButton className="primary-action" type="submit" disabled={busy || !canSave}>
            {saving ? "正在保存…" : "保存"}
          </HintedButton>
        </div>
      </form>
    </ControlDialog>
  );
}
