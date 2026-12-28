use std::sync::{Arc, Mutex};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::database::Database;
use crate::managed_codex_config::{
    normalize_approval_policy, CodexRuntimePreferences, APPROVAL_POLICY_ON_REQUEST,
};

const DEFAULT_CONNECT_SECONDS: u64 = 10;
const DEFAULT_FIRST_BYTE_SECONDS: u64 = 30;
const DEFAULT_STREAM_IDLE_SECONDS: u64 = 45;
const DEFAULT_NON_STREAM_TOTAL_SECONDS: u64 = 120;
pub const DEFAULT_GATEWAY_PORT: u16 = 43123;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GatewayTimeoutSettings {
    pub provider_id: String,
    pub connect_seconds: u64,
    pub first_byte_seconds: u64,
    pub stream_idle_seconds: u64,
    pub non_stream_total_seconds: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateGatewayTimeoutInput {
    pub connect_seconds: u64,
    pub first_byte_seconds: u64,
    pub stream_idle_seconds: u64,
    pub non_stream_total_seconds: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GatewaySettings {
    pub bind_host: String,
    pub port: u16,
    pub default_port: u16,
    pub editable: bool,
    pub disabled_reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateGatewaySettingsInput {
    pub port: u16,
}

#[derive(Clone)]
pub struct SettingsStore {
    connection: Arc<Mutex<Connection>>,
}

impl SettingsStore {
    pub fn from_database(database: Database) -> Self {
        Self {
            connection: database.connection(),
        }
    }

    #[cfg(test)]
    pub fn in_memory() -> Self {
        Self::from_database(Database::in_memory())
    }

    pub fn get_gateway_timeout(&self, provider_id: &str) -> Result<GatewayTimeoutSettings, String> {
        let values = self
            .connection
            .lock()
            .map_err(|_| "设置数据库锁已损坏。".to_string())?
            .query_row(
                "SELECT connect_seconds, first_byte_seconds, stream_idle_seconds, non_stream_total_seconds FROM gateway_timeout_settings WHERE provider_id = ?1",
                [provider_id],
                |row| {
                    Ok((
                        row.get::<_, u64>(0)?,
                        row.get::<_, u64>(1)?,
                        row.get::<_, u64>(2)?,
                        row.get::<_, u64>(3)?,
                    ))
                },
            )
            .optional()
            .map_err(|error| format!("无法读取 Gateway 超时策略：{error}"))?
            .unwrap_or((
                DEFAULT_CONNECT_SECONDS,
                DEFAULT_FIRST_BYTE_SECONDS,
                DEFAULT_STREAM_IDLE_SECONDS,
                DEFAULT_NON_STREAM_TOTAL_SECONDS,
            ));
        Ok(GatewayTimeoutSettings {
            provider_id: provider_id.to_string(),
            connect_seconds: values.0,
            first_byte_seconds: values.1,
            stream_idle_seconds: values.2,
            non_stream_total_seconds: values.3,
        })
    }

    pub fn get_gateway_port(&self) -> Result<u16, String> {
        let port = self
            .connection
            .lock()
            .map_err(|_| "设置数据库锁已损坏。".to_string())?
            .query_row(
                "SELECT port FROM gateway_settings WHERE id = 1",
                [],
                |row| row.get::<_, u16>(0),
            )
            .optional()
            .map_err(|error| format!("无法读取 Gateway 端口：{error}"))?
            .unwrap_or(DEFAULT_GATEWAY_PORT);
        validate_gateway_port(port)?;
        Ok(port)
    }

    pub fn save_gateway_port(&self, port: u16) -> Result<u16, String> {
        validate_gateway_port(port)?;
        self.connection
            .lock()
            .map_err(|_| "设置数据库锁已损坏。".to_string())?
            .execute(
                "INSERT INTO gateway_settings (id, port, updated_at)
                 VALUES (1, ?1, strftime('%s','now'))
                 ON CONFLICT(id) DO UPDATE SET
                    port=excluded.port, updated_at=excluded.updated_at",
                [port],
            )
            .map_err(|error| format!("无法保存 Gateway 端口：{error}"))?;
        self.get_gateway_port()
    }

    pub fn get_codex_runtime_preferences(&self) -> Result<CodexRuntimePreferences, String> {
        let connection = self
            .connection
            .lock()
            .map_err(|_| "设置数据库锁已损坏。".to_string())?;
        load_codex_runtime_preferences(&connection)
    }

    pub fn save_codex_runtime_preferences(
        &self,
        input: CodexRuntimePreferences,
    ) -> Result<CodexRuntimePreferences, String> {
        let approval_policy = normalize_approval_policy(&input.approval_policy)?;
        self.connection
            .lock()
            .map_err(|_| "设置数据库锁已损坏。".to_string())?
            .execute(
                "INSERT INTO codex_runtime_preferences (
                    id, workspace_write, sandbox_network, status_line_git_branch,
                    multi_agent_v2, approval_policy, updated_at
                 ) VALUES (1, ?1, ?2, ?3, ?4, ?5, strftime('%s','now'))
                 ON CONFLICT(id) DO UPDATE SET
                    workspace_write=excluded.workspace_write,
                    sandbox_network=excluded.sandbox_network,
                    status_line_git_branch=excluded.status_line_git_branch,
                    multi_agent_v2=excluded.multi_agent_v2,
                    approval_policy=excluded.approval_policy,
                    updated_at=excluded.updated_at",
                params![
                    i64::from(input.workspace_write),
                    i64::from(input.sandbox_network),
                    i64::from(input.status_line_git_branch),
                    i64::from(input.multi_agent_v2),
                    approval_policy,
                ],
            )
            .map_err(|error| format!("无法保存 Codex 运行偏好：{error}"))?;
        self.get_codex_runtime_preferences()
    }

    pub fn save_gateway_timeout(
        &self,
        provider_id: &str,
        input: UpdateGatewayTimeoutInput,
    ) -> Result<GatewayTimeoutSettings, String> {
        validate_seconds("连接", input.connect_seconds, 1, 120)?;
        validate_seconds("首字节", input.first_byte_seconds, 1, 600)?;
        validate_seconds("流式空闲", input.stream_idle_seconds, 1, 1800)?;
        validate_seconds("非流式总计", input.non_stream_total_seconds, 1, 7200)?;
        if input.non_stream_total_seconds < input.first_byte_seconds {
            return Err("非流式总超时不能小于首字节超时。".to_string());
        }
        self.connection
            .lock()
            .map_err(|_| "设置数据库锁已损坏。".to_string())?
            .execute(
                "INSERT INTO gateway_timeout_settings (provider_id, connect_seconds, first_byte_seconds, stream_idle_seconds, non_stream_total_seconds, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, strftime('%s','now')) ON CONFLICT(provider_id) DO UPDATE SET connect_seconds=excluded.connect_seconds, first_byte_seconds=excluded.first_byte_seconds, stream_idle_seconds=excluded.stream_idle_seconds, non_stream_total_seconds=excluded.non_stream_total_seconds, updated_at=excluded.updated_at",
                params![provider_id, input.connect_seconds, input.first_byte_seconds, input.stream_idle_seconds, input.non_stream_total_seconds],
            )
            .map_err(|error| format!("无法保存 Gateway 超时策略：{error}"))?;
        self.get_gateway_timeout(provider_id)
    }
}

fn validate_seconds(label: &str, value: u64, min: u64, max: u64) -> Result<(), String> {
    if !(min..=max).contains(&value) {
        return Err(format!("{label}超时必须在 {min} 到 {max} 秒之间。"));
    }
    Ok(())
}

pub fn validate_gateway_port(port: u16) -> Result<(), String> {
    if !(1024..=65535).contains(&port) {
        return Err("Gateway 端口必须在 1024 到 65535 之间。".to_string());
    }
    Ok(())
}

pub fn load_codex_runtime_preferences(
    connection: &Connection,
) -> Result<CodexRuntimePreferences, String> {
    let row = connection
        .query_row(
            "SELECT workspace_write, sandbox_network, status_line_git_branch,
                    multi_agent_v2, COALESCE(approval_policy, 'on-request')
             FROM codex_runtime_preferences WHERE id = 1",
            [],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, String>(4)?,
                ))
            },
        )
        .optional()
        .map_err(|error| format!("无法读取 Codex 运行偏好：{error}"))?;
    Ok(match row {
        Some((
            workspace_write,
            sandbox_network,
            status_line_git_branch,
            multi_agent_v2,
            approval_policy,
        )) => CodexRuntimePreferences {
            workspace_write: workspace_write != 0,
            sandbox_network: sandbox_network != 0,
            status_line_git_branch: status_line_git_branch != 0,
            multi_agent_v2: multi_agent_v2 != 0,
            approval_policy: normalize_approval_policy(&approval_policy)
                .unwrap_or(APPROVAL_POLICY_ON_REQUEST)
                .to_string(),
        },
        None => CodexRuntimePreferences::default(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_stable_and_can_be_updated_per_provider() {
        let store = SettingsStore::in_memory();
        let defaults = store.get_gateway_timeout("provider-a").unwrap();
        assert_eq!(defaults.connect_seconds, DEFAULT_CONNECT_SECONDS);
        let saved = store
            .save_gateway_timeout(
                "provider-a",
                UpdateGatewayTimeoutInput {
                    connect_seconds: 5,
                    first_byte_seconds: 20,
                    stream_idle_seconds: 60,
                    non_stream_total_seconds: 180,
                },
            )
            .unwrap();
        assert_eq!(saved.connect_seconds, 5);
    }

    #[test]
    fn invalid_timeout_relationship_is_rejected() {
        let store = SettingsStore::in_memory();
        let error = store
            .save_gateway_timeout(
                "provider-a",
                UpdateGatewayTimeoutInput {
                    connect_seconds: 5,
                    first_byte_seconds: 30,
                    stream_idle_seconds: 60,
                    non_stream_total_seconds: 20,
                },
            )
            .unwrap_err();
        assert!(error.contains("不能小于"));
    }

    #[test]
    fn runtime_preferences_default_and_persist() {
        let store = SettingsStore::in_memory();
        let defaults = store.get_codex_runtime_preferences().unwrap();
        assert!(defaults.workspace_write);
        assert!(defaults.sandbox_network);
        assert!(defaults.status_line_git_branch);
        assert!(defaults.multi_agent_v2);
        assert_eq!(defaults.approval_policy, APPROVAL_POLICY_ON_REQUEST);
        let saved = store
            .save_codex_runtime_preferences(CodexRuntimePreferences {
                workspace_write: false,
                sandbox_network: true,
                status_line_git_branch: false,
                multi_agent_v2: false,
                approval_policy: "never".to_string(),
            })
            .unwrap();
        assert!(!saved.workspace_write);
        assert!(saved.sandbox_network);
        assert!(!saved.status_line_git_branch);
        assert!(!saved.multi_agent_v2);
        assert_eq!(saved.approval_policy, "never");
        assert_eq!(store.get_codex_runtime_preferences().unwrap(), saved);
    }

    #[test]
    fn gateway_port_defaults_and_persists() {
        let store = SettingsStore::in_memory();
        assert_eq!(store.get_gateway_port().unwrap(), DEFAULT_GATEWAY_PORT);
        assert_eq!(store.save_gateway_port(43124).unwrap(), 43124);
        assert_eq!(store.get_gateway_port().unwrap(), 43124);
        assert!(store.save_gateway_port(80).is_err());
    }
}
