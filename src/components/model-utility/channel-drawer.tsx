import { useState } from "react";
import { CirclePlus } from "lucide-react";
import { ControlIconButton } from "../hinted-button";
import { useAppState } from "../app-state";
import { ProviderList } from "./channel-workspace";
import { ControlDrawer } from "./drawer-layout";
import { EditChannelDialog } from "./edit-channel-dialog";
import "./channel-drawer.css";

/**
 * @component ChannelDrawer
 * @description 全屏模型渠道抽屉。列出已保存的 API Key 渠道，并提供添加入口。
 */
export function ChannelDrawer() {
  const {
    setUtilityDrawer,
    providers,
    usageByProvider,
    connectivityByProvider,
    testingProviderId,
    setSelectedProviderModelCatalogId,
    uiBusy,
    pendingKey,
    testProvider,
    requestDeleteProvider,
    openAddProvider,
    utilityDrawer,
  } = useAppState();
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = providers.find((provider) => provider.id === editingId);
  return (
    <ControlDrawer
      opened={utilityDrawer === "credentials"}
      onClose={() => setUtilityDrawer(null)}
      title="模型渠道"
      size="100%"
      closeDisabled={uiBusy || Boolean(editing)}
      withBackButton
    >
      <div className="channel-drawer-lead">
        <p className="drawer-intro">
          管理 R Codex 工作区使用的 API Key 模型渠道；这些凭据不会写入用户 Codex。
        </p>
        <div className="drawer-toolbar">
          <ControlIconButton
            type="button"
            title="添加模型渠道"
            aria-label="添加模型渠道"
            disabledReason="正在读取状态，请稍候。"
            disabled={uiBusy}
            onClick={openAddProvider}
          >
            <CirclePlus size={18} aria-hidden="true" />
          </ControlIconButton>
        </div>
      </div>
      <ProviderList
        providers={providers}
        usageByProvider={usageByProvider}
        connectivityByProvider={connectivityByProvider}
        busy={uiBusy}
        pendingKey={pendingKey}
        testingProviderId={testingProviderId}
        onTest={(providerId) => testProvider(providerId)}
        onEdit={setEditingId}
        onDelete={requestDeleteProvider}
        onViewModels={setSelectedProviderModelCatalogId}
        onRequestAdd={openAddProvider}
      />
      {editing && (
        <EditChannelDialog
          key={editing.id}
          provider={editing}
          saving={pendingKey(`provider:${editing.id}`)}
          onClose={() => setEditingId(null)}
        />
      )}
    </ControlDrawer>
  );
}
