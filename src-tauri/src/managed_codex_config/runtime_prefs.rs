//! 全局 Codex 运行偏好：写入隔离 config.toml 的纯函数。
//!
//! 不读 SQLite、不碰路由 Provider。
//! multi_agent_v2 / approval_policy 由全局偏好决定，并收口成 Codex 仍接受的形状。

use serde::{Deserialize, Serialize};

const STATUS_GIT_BRANCH: &str = "git-branch";
const STATUS_LINE_BASELINE: &[&str] = &[
    "model-with-reasoning",
    "context-remaining",
    "current-dir",
    STATUS_GIT_BRANCH,
];

pub const APPROVAL_POLICY_ON_REQUEST: &str = "on-request";
pub const APPROVAL_POLICY_NEVER: &str = "never";

/// R Codex 全局运行偏好（产品默认偏编码友好、审批询问）。
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodexRuntimePreferences {
    pub workspace_write: bool,
    pub sandbox_network: bool,
    pub status_line_git_branch: bool,
    /// Codex `features.multi_agent_v2` as a boolean (never a nested table).
    pub multi_agent_v2: bool,
    /// Codex `approval_policy`: only `on-request` or `never` (no granular UI yet).
    pub approval_policy: String,
}

impl Default for CodexRuntimePreferences {
    fn default() -> Self {
        Self {
            workspace_write: true,
            sandbox_network: true,
            status_line_git_branch: true,
            multi_agent_v2: true,
            approval_policy: APPROVAL_POLICY_ON_REQUEST.to_string(),
        }
    }
}

pub fn normalize_approval_policy(raw: &str) -> Result<&'static str, String> {
    match raw.trim() {
        APPROVAL_POLICY_ON_REQUEST => Ok(APPROVAL_POLICY_ON_REQUEST),
        APPROVAL_POLICY_NEVER => Ok(APPROVAL_POLICY_NEVER),
        other => Err(format!("不支持的命令审批策略：{other}")),
    }
}

/// Write approval_policy and drop auto-reviewer (which can reject sandbox prompts).
pub fn apply_approval_policy(config: &mut toml::Table, policy: &str) {
    let policy = normalize_approval_policy(policy).unwrap_or(APPROVAL_POLICY_ON_REQUEST);
    config.insert(
        "approval_policy".to_string(),
        toml::Value::String(policy.to_string()),
    );
    config.remove("approvals_reviewer");
}

/// 把全局偏好合并进隔离 `config.toml` 表（在 Profile 路由块之前调用）。
pub fn apply_codex_runtime_preferences(config: &mut toml::Table, prefs: &CodexRuntimePreferences) {
    // 旧播种顶层字符串不会打开外网；统一删掉，改由 sandbox 表表达。
    config.remove("network_access");

    let permissions_blocks_legacy = config
        .get("default_permissions")
        .and_then(toml::Value::as_str)
        .is_some_and(|value| !value.trim().is_empty());

    if !permissions_blocks_legacy {
        config.insert(
            "sandbox_mode".to_string(),
            toml::Value::String(
                if prefs.workspace_write {
                    "workspace-write"
                } else {
                    "read-only"
                }
                .to_string(),
            ),
        );
        let mut sandbox = match config.remove("sandbox_workspace_write") {
            Some(toml::Value::Table(table)) => table,
            _ => toml::Table::new(),
        };
        sandbox.insert(
            "network_access".to_string(),
            toml::Value::Boolean(prefs.sandbox_network),
        );
        config.insert(
            "sandbox_workspace_write".to_string(),
            toml::Value::Table(sandbox),
        );
    }

    let mut tui = match config.remove("tui") {
        Some(toml::Value::Table(table)) => table,
        _ => toml::Table::new(),
    };
    let mut items = tui
        .get("status_line")
        .and_then(toml::Value::as_array)
        .map(|values| {
            values
                .iter()
                .filter_map(toml::Value::as_str)
                .map(str::to_string)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if prefs.status_line_git_branch {
        if items.is_empty() {
            items = STATUS_LINE_BASELINE
                .iter()
                .map(|item| (*item).to_string())
                .collect();
        } else if !items.iter().any(|item| item == STATUS_GIT_BRANCH) {
            items.push(STATUS_GIT_BRANCH.to_string());
        }
        tui.insert(
            "status_line".to_string(),
            toml::Value::Array(items.into_iter().map(toml::Value::String).collect()),
        );
    } else if !items.is_empty() {
        items.retain(|item| item != STATUS_GIT_BRANCH);
        tui.insert(
            "status_line".to_string(),
            toml::Value::Array(items.into_iter().map(toml::Value::String).collect()),
        );
    }
    if !tui.is_empty() {
        config.insert("tui".to_string(), toml::Value::Table(tui));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn applies_sandbox_and_translates_legacy_network_access() {
        let mut config = toml::Table::new();
        config.insert(
            "network_access".to_string(),
            toml::Value::String("enabled".to_string()),
        );
        apply_codex_runtime_preferences(&mut config, &CodexRuntimePreferences::default());
        assert!(config.get("network_access").is_none());
        assert_eq!(config["sandbox_mode"].as_str(), Some("workspace-write"));
        assert_eq!(
            config["sandbox_workspace_write"]["network_access"].as_bool(),
            Some(true)
        );
        assert!(config["tui"]["status_line"]
            .as_array()
            .unwrap()
            .iter()
            .any(|value| value.as_str() == Some("git-branch")));
    }

    #[test]
    fn apply_approval_policy_writes_never_and_drops_reviewer() {
        let mut config = toml::Table::new();
        config.insert(
            "approvals_reviewer".to_string(),
            toml::Value::String("auto_review".to_string()),
        );
        apply_approval_policy(&mut config, APPROVAL_POLICY_NEVER);
        assert_eq!(config["approval_policy"].as_str(), Some("never"));
        assert!(config.get("approvals_reviewer").is_none());
    }

    #[test]
    fn skips_sandbox_when_named_permissions_present() {
        let mut config = toml::Table::new();
        config.insert(
            "default_permissions".to_string(),
            toml::Value::String("workspace".to_string()),
        );
        apply_codex_runtime_preferences(
            &mut config,
            &CodexRuntimePreferences {
                workspace_write: true,
                sandbox_network: true,
                status_line_git_branch: false,
                multi_agent_v2: true,
                approval_policy: APPROVAL_POLICY_ON_REQUEST.to_string(),
            },
        );
        assert!(config.get("sandbox_mode").is_none());
        assert!(config.get("sandbox_workspace_write").is_none());
    }

    #[test]
    fn removes_git_branch_when_disabled() {
        let mut config = toml::Table::new();
        let mut tui = toml::Table::new();
        tui.insert(
            "status_line".to_string(),
            toml::Value::Array(vec![
                toml::Value::String("model".to_string()),
                toml::Value::String("git-branch".to_string()),
            ]),
        );
        config.insert("tui".to_string(), toml::Value::Table(tui));
        apply_codex_runtime_preferences(
            &mut config,
            &CodexRuntimePreferences {
                workspace_write: false,
                sandbox_network: false,
                status_line_git_branch: false,
                multi_agent_v2: false,
                approval_policy: APPROVAL_POLICY_NEVER.to_string(),
            },
        );
        let items = config["tui"]["status_line"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].as_str(), Some("model"));
        assert_eq!(config["sandbox_mode"].as_str(), Some("read-only"));
        assert_eq!(
            config["sandbox_workspace_write"]["network_access"].as_bool(),
            Some(false)
        );
    }
}
