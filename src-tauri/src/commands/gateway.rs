//! Gateway 控制面 IPC。
//!
//! 负责停止 sidecar 和汇报聚合绑定状态。不承载模型流量，也不修改 RouteSet。
//! 由控制面 UI 调用；数据面仍是 Codex 到本机回环 Gateway。

use crate::{
    codex_control::CodexControlStore,
    managed_gateway::ManagedGatewayClient,
    settings::{validate_gateway_port, GatewaySettings, SettingsStore, UpdateGatewaySettingsInput},
};

use super::CODEX_LAUNCH_IMPORT_LOCK;

const ACTIVE_GATEWAY_REASON: &str = "请先停止所有隔离实例并等待 Gateway 请求结束。";
const DEV_GATEWAY_REASON: &str = "开发环境端口由启动脚本管理。";

/// Status returned by the Tauri commands consumed by the UI. The data plane
/// is always the Managed Gateway, so the status reports aggregate bindings
/// rather than a single bound Provider.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GatewayStatus {
    state: GatewayState,
    base_url: Option<String>,
    bind_host: String,
    port: Option<u16>,
    active_bindings: usize,
    in_flight_requests: usize,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum GatewayState {
    Stopped,
    Serving,
    Unavailable,
}

#[tauri::command]
pub async fn stop_gateway(
    managed_runtime: tauri::State<'_, ManagedGatewayClient>,
) -> Result<GatewayStatus, String> {
    let managed = managed_runtime.status().await?;
    if managed.state == "unavailable" {
        return Ok(gateway_status_from_managed(managed));
    }
    managed_runtime
        .stop_if_unused()
        .await
        .map(gateway_status_from_managed)
}

#[tauri::command]
pub async fn restart_unavailable_gateway(
    managed_runtime: tauri::State<'_, ManagedGatewayClient>,
) -> Result<GatewayStatus, String> {
    let _operation = CODEX_LAUNCH_IMPORT_LOCK
        .try_lock()
        .map_err(|_| "resource_operation_in_progress".to_string())?;
    managed_runtime
        .restart_unavailable()
        .await
        .map(gateway_status_from_managed)
}

#[tauri::command]
pub async fn cleanup_unavailable_gateway(
    managed_runtime: tauri::State<'_, ManagedGatewayClient>,
    control: tauri::State<'_, CodexControlStore>,
) -> Result<GatewayStatus, String> {
    let _operation = CODEX_LAUNCH_IMPORT_LOCK
        .try_lock()
        .map_err(|_| "resource_operation_in_progress".to_string())?;
    if control.has_active_managed_instances()? {
        return Err("managed_gateway_cleanup_active_instances".to_string());
    }
    managed_runtime
        .cleanup_unavailable()
        .await
        .map(gateway_status_from_managed)
}

#[tauri::command]
pub async fn gateway_status(
    managed_runtime: tauri::State<'_, ManagedGatewayClient>,
) -> Result<GatewayStatus, String> {
    managed_runtime
        .status()
        .await
        .map(gateway_status_from_managed)
}

#[tauri::command]
pub async fn get_gateway_settings(
    control: tauri::State<'_, CodexControlStore>,
    managed_runtime: tauri::State<'_, ManagedGatewayClient>,
    settings: tauri::State<'_, SettingsStore>,
) -> Result<GatewaySettings, String> {
    let configured_port =
        crate::managed_gateway::gateway_listen_port_from(settings.get_gateway_port()?);
    let status = managed_runtime.status().await?;
    let active = control.has_active_managed_instances()?
        || status.active_bindings > 0
        || status.in_flight_requests > 0;
    let disabled_reason = if std::env::var("RCODEX_GATEWAY_PORT").is_ok() {
        Some(DEV_GATEWAY_REASON)
    } else {
        active.then_some(ACTIVE_GATEWAY_REASON)
    };
    Ok(GatewaySettings {
        bind_host: "127.0.0.1".to_string(),
        port: status.port.unwrap_or(configured_port),
        default_port: crate::settings::DEFAULT_GATEWAY_PORT,
        editable: disabled_reason.is_none(),
        disabled_reason: disabled_reason.map(str::to_string),
    })
}

#[tauri::command]
pub async fn update_gateway_settings(
    input: UpdateGatewaySettingsInput,
    control: tauri::State<'_, CodexControlStore>,
    managed_runtime: tauri::State<'_, ManagedGatewayClient>,
    settings: tauri::State<'_, SettingsStore>,
) -> Result<GatewaySettings, String> {
    if std::env::var("RCODEX_GATEWAY_PORT").is_ok() {
        return Err(DEV_GATEWAY_REASON.to_string());
    }
    let _operation = CODEX_LAUNCH_IMPORT_LOCK
        .try_lock()
        .map_err(|_| "正在处理隔离工作区，请稍候再保存端口。".to_string())?;
    change_gateway_port(
        input.port,
        control.has_active_managed_instances()?,
        &managed_runtime,
        &settings,
    )
    .await?;
    get_gateway_settings(control, managed_runtime, settings).await
}

async fn change_gateway_port(
    port: u16,
    active_instances: bool,
    managed_runtime: &ManagedGatewayClient,
    settings: &SettingsStore,
) -> Result<(), String> {
    if port == settings.get_gateway_port()? {
        return Ok(());
    }
    validate_gateway_port(port)?;
    let status = managed_runtime.status().await?;
    if active_instances || status.active_bindings > 0 || status.in_flight_requests > 0 {
        return Err(ACTIVE_GATEWAY_REASON.to_string());
    }
    let probe = std::net::TcpListener::bind(("127.0.0.1", port))
        .map_err(|_| "Gateway 端口已被占用，请换一个端口。".to_string())?;
    drop(probe);
    if managed_runtime.stop_if_unused().await?.state != "stopped" {
        return Err(ACTIVE_GATEWAY_REASON.to_string());
    }
    settings.save_gateway_port(port)?;
    managed_runtime.set_configured_port(port);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::Database;
    use std::{fs, net::TcpListener};

    #[tokio::test]
    async fn preserves_listener_and_configuration_when_port_cannot_change() {
        let root = std::env::temp_dir().join(format!("rcodex-port-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let db_path = root.join("control.sqlite");
        let settings = SettingsStore::from_database(Database::open_path(&db_path).unwrap());
        let current_listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let current = current_listener.local_addr().unwrap().port();
        settings.save_gateway_port(current).unwrap();
        let runtime = ManagedGatewayClient::new(root.clone(), db_path)
            .unwrap()
            .with_configured_port(current);

        change_gateway_port(current, false, &runtime, &settings)
            .await
            .unwrap();
        let occupied = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let requested = occupied.local_addr().unwrap().port();
        assert_eq!(
            change_gateway_port(requested, true, &runtime, &settings)
                .await
                .unwrap_err(),
            ACTIVE_GATEWAY_REASON,
        );
        assert_eq!(
            change_gateway_port(requested, false, &runtime, &settings)
                .await
                .unwrap_err(),
            "Gateway 端口已被占用，请换一个端口。",
        );
        assert_eq!(settings.get_gateway_port().unwrap(), current);
        drop(occupied);
        change_gateway_port(requested, false, &runtime, &settings)
            .await
            .unwrap();
        assert_eq!(settings.get_gateway_port().unwrap(), requested);
        drop(settings);
        drop(runtime);
        fs::remove_dir_all(root).unwrap();
    }
}

fn gateway_status_from_managed(
    status: crate::managed_gateway::ManagedGatewayStatus,
) -> GatewayStatus {
    GatewayStatus {
        state: match status.state.as_str() {
            "serving" => GatewayState::Serving,
            "unavailable" => GatewayState::Unavailable,
            _ => GatewayState::Stopped,
        },
        base_url: status.base_url,
        bind_host: status.bind_host.to_string(),
        port: status.port,
        active_bindings: status.active_bindings,
        in_flight_requests: status.in_flight_requests,
    }
}
