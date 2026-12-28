---
title: 隐私与安全
description: 凭据、会话和诊断数据如何归属。
---

## 凭据

API Key 以 R Codex 自有 SQLite 的 `provider_credentials` 表为存储来源。运行时按 Provider 修订读取对应密钥，在当前 Gateway 上游请求边界使用；选为 API 登录渠道的 Key 还会以私有权限写入 R Codex 自有隔离目录的 `auth.json`。用户主动复制已保存的密钥时，桌面端直接写入本机剪贴板。IPC 快照、日志、模型目录和官网都不保存密钥原文。

## 默认 App

默认 App 的 `auth.json`、Electron 数据、会话、Cookie、MCP 和模型路由归默认 Codex 自己管理。R Codex 不把默认 App 纳入独立工作区，也不写入 Provider、RouteSet 或实例状态。

## 隔离 App

隔离 App 使用独立 `CODEX_HOME`、会话 SQLite、Electron 数据目录和进程身份。R Codex 写进这个目录的路由和功能开关见[隔离环境配置](/rcodex/guides/isolated-config/)。

初始化隔离空间时，R Codex 可以从默认 Codex 目录只读复制白名单非秘密配置。凭据、会话、Cookie、Electron 数据、MCP、模型路由和运行状态不会复制，复制完成后两个环境互不自动同步。真实签名和桌面发布验收仍按发布门进行。

## 诊断

诊断和用量记录是 best-effort（尽力记录），不能阻断模型请求。它们不保存请求正文、响应正文、认证 Token 或完整敏感 URL。

## 会话连续性

不同 Provider 之间不能默认复用加密推理内容、工具调用关系、图片和 `previous_response_id`。R Codex 会先验证目标能力；无法无损转换时应提示历史不兼容，而不是静默删除历史。
