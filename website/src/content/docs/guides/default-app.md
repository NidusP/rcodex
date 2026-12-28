---
title: 默认 App
description: 默认 App 与 R Codex 独立工作区的边界。
---

## 默认 App 属于你自己的 Codex 环境

默认 App 继续使用自己的 `CODEX_HOME`、`auth.json`、会话、Cookie、MCP、模型路由和 Electron 数据。R Codex 不把它注册为受管理实例，也不把独立工作区的 Provider、RouteSet 或实例状态写入默认 App。

## 初始化隔离空间时的有限复制

创建隔离空间时，R Codex 可以从默认 Codex 目录只读复制一组白名单非秘密配置，例如界面偏好、部分功能开关、项目可信状态、通知设置，以及根目录的 `AGENTS.md`、`rules/` 和个人 `skills/`。

这次复制只用于初始化隔离环境。复制完成后，默认 App 和隔离空间各自保存配置，默认目录后续变化不会自动覆盖隔离目录。

## 不会复制或同步的内容

- API Key、官方登录令牌和 `auth.json`
- 会话、历史、草稿和 `previous_response_id`
- Cookie、Electron 数据、MCP、marketplace 和运行实例
- Provider、模型路由、Gateway binding 和实例密钥

## 直接打开默认 App

从 Finder、Dock 或原有命令行直接打开默认 App，仍然只会使用默认环境。R Codex 的隔离工作区需要从 R Codex 启动，以便注入独立的 CODEX_HOME、实例准入信息和回环 `NO_PROXY/no_proxy`。
