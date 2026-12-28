# 多 agent 管理可行性落档

> 状态：active（最后核对 2026-12-25）
> 状态说明：这是可行性分析与产品边界记录，不是当前实现合同，也不纳入 **0.1.9**。后续若启动，须另开切片并先改产品原理与执行计划。当前生效合同仍是 Codex 独立工作区，见 [产品原理](../3rcodex-product-principles.md)、[独立工作区改造](2026-09-21-isolated-only-product-plan.md)。

日期：2026-12-25

依据：公开产品文档与 R Codex 现有合同；未做本机 Claude Code / ZCode 实机探针，未改代码。

## 1. 结论

其他编程 agent **技术上可以被接到** R Codex 的「渠道目录 + 本机 Gateway + 隔离目录」，但 **不能** 把当前 R Codex 直接扩成 CC Switch / cockpit-tools / magpie 那种多工具配置器。

必须同时满足：

1. 共享层只复用模型渠道、Key、透出、回环 Gateway、精确 RouteSet、失败不换路。
2. 每个 agent 单独做发现、隔离目录、配置物化、启动监督和客户端协议。
3. 不改用户默认 agent 配置；不引入订阅账号池、跨 agent 共享官方登录、失败自动换渠道。
4. **0.1.9 保持 Codex-only。** 本文只落档，后续再说。

竞品的「多 agent」和 R Codex 的「多渠道聚合」不是同一层：前者是控制面广度，后者是 Codex 这一条数据路径的深度。

## 2. 目标、范围、非目标

### 目标

- 固定本次分析结论，避免后续把「管理多种 agent」误写成 0.1.9 或当前 Codex 合同。
- 写清若以后要做，R Codex 与竞品的边界、可复用层、按客户端的缺口。

### 本期范围（仅文档）

- 对照 CC Switch、Cockpit Tools、magpie 的公开能力。
- 评估 Claude Code、ZCode 是否具备隔离启动和自定义网关接入点。
- 记录当前 Gateway 客户端入口缺口。

### 非目标

- 不改代码、schema、UI、官网、发版矩阵。
- 不把多 agent 管理写入 0.1.9 候选或当前产品原理。
- 不改用户默认 `~/.codex`、`~/.claude`、`~/.zcode`。
- 不复制 Cockpit Tools 受 CC BY-NC-SA 约束的代码。
- 不做订阅共享、账号池、失败自动换渠道或重试 POST。
- 不一次承诺接入十几家 agent。

## 3. 当前 R Codex 合同（不得被本文改写）

- 产品定位仍是 **专为 Codex** 的本机路由转发工具。见 [AGENTS.md](../../AGENTS.md)、[README](../../README.md)。
- 受管理运行使用独立 `CODEX_HOME`，默认 Codex 不动。
- 多个 API Key 渠道合成一份目录；Gateway 按公共模型 ID 精确转发。
- 客户端入口当前是 Responses。协议兼容方案写明：本地没有 `POST /v1/chat/completions`，Chat 客户端直访 Gateway 会 404；Chat 转换尚未作为完整客户端入口交付。见 [协议兼容方案](../codex-api-protocol-compatibility-plan.md)。
- Gateway 已有 `GET /v1/models`，那是 Codex / 控制面发现接口，不能直接当成 Claude Code 的 Anthropic `/v1/models` 合同。
- 不因 401/502 自动换地址、换模型、换渠道。

## 4. 竞品对照

| 工具 | 公开主能力 | 与 R Codex 的差别 |
| --- | --- | --- |
| [CC Switch](https://ccswitch.io/en/docs?section=getting-started) | 管理约 19 个编程工具的供应商配置。部分工具可直连、本机路由或聚合；路由可做协议转换，并支持失败自动切换备用渠道 | 核心是改各工具自己的配置。聚合是后加能力，且会碰到默认配置 |
| [Cockpit Tools](https://github.com/jlcodes99/cockpit-tools) | 多 IDE / CLI 的账号、配额、多开；公开列表含 Codex、Claude、ZCode 等 | 核心是账号和实例，不是一份渠道多模型精确转发。R Codex 只参考实例生命周期，不复制代码或凭据做法 |
| [magpie](https://usemagpie.ai/llms.txt) | 本机网关 `127.0.0.1:3425`，OpenAI / Anthropic / Gemini 互转；给每个 agent 写模型。公开支持 Claude Code、Codex、ZCode 等 | 核心是任意 agent 用任意模型或订阅。默认会改各 agent 自己的配置；另有订阅共享和账号切换 |

magpie 也提供 `claude-magpie` 一类「不改默认配置、只给当前会话注入网关」的启动方式。这更接近 R Codex 的隔离启动，但仍包含订阅共享等 R Codex 不做的能力。

## 5. 按客户端评估

隔离启动和聚合转发必须拆开看。隔离相对容易；聚合必须按每个客户端自己的协议、目录和会话合同来做。

### 5.1 Claude Code

公开文档给出的接入点：

- 隔离：[`CLAUDE_CONFIG_DIR`](https://code.claude.com/docs/en/env-vars) 覆盖默认 `~/.claude`。设置、会话历史、插件落在该目录；凭据也按该目录分开。路径须写绝对路径。
- 网关：[`ANTHROPIC_BASE_URL`](https://code.claude.com/docs/en/llm-gateway-connect) 加网关凭据。请求走 Anthropic Messages 的 `/v1/messages`，不是 Codex 的 `/v1/responses`。
- 模型列表：打开 [`CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1`](https://code.claude.com/docs/en/llm-gateway-protocol) 后，客户端会请求 Gateway 的 `GET /v1/models`。它只保留 ID 里带 `claude` 或 `anthropic` 的条目。Grok、DeepSeek 等名字进不了这个自动发现列表，除非做公共 ID 映射，或改用手动模型项。

若以后接入，至少还缺：

1. Messages 客户端入口，以及 Messages 与各渠道 Responses / Chat 的转换。
2. 符合 Claude Code 过滤规则的模型目录，不能复用 Codex 的 `model_catalog_json`。
3. Claude 自己的工具、思考块、压缩和会话恢复合同。
4. 独立 `CLAUDE_CONFIG_DIR` 启动、进程识别、停机。不能改用户默认 `~/.claude`。

### 5.2 ZCode

公开 CLI 配置文档给出的接入点：

- 供应商默认在 `~/.zcode/v2/provider_config.json`，并与 Desktop 共用。改供应商或保存的默认模型会影响两边。
- 自定义渠道可声明 `anthropic-messages`、`openai-chat-completions` 或 `openai-responses`。
- 隔离变量包括 `ZCODE_PERSONAL_PROVIDER_CONFIG_FILE`、`ZCODE_DATA_BASE_DIR`、`ZCODE_CLI_SETTINGS_FILE`、`ZCODE_SESSION_DB_PATH`。只改 settings 文件不会同时隔离凭据和会话库。
- 客户端本身可以挂多个 provider，并用 `/model` 切换。

因此 ZCode 对 R Codex 的增量，主要是共用渠道目录、隔离启动、按模型精确转发，而不是补一个它没有的多供应商开关。若只是把多家 Key 写进 ZCode 自己的默认配置，那是竞品路径，与「不改默认环境」冲突。

本文未对本机 ZCode 做启动或 Desktop 共用配置的实机核对。后续若选它做第二个 agent，必须先做隔离探针。

### 5.3 其他 agent

Gemini CLI、OpenCode、Grok Build 等已被竞品列入管理范围。每个都要单独做发现、隔离、物化、监督和协议。没有通用的「改一个 base URL 就全部接通」。

## 6. 若后续启动，建议切法

R Codex 继续当渠道与路由中枢，每个 agent 只是一种启动目标。

```text
共享层（已有）
  模型渠道 / Key / 透出 / 精确 RouteSet
        ↓
本机 Gateway
  Codex：/v1/responses          ← 现有
  Claude Code：/v1/messages     ← 新入口
  ZCode：按其声明的协议          ← 新入口或复用
        ↓
各 agent 自己的隔离目录与进程
  Codex：CODEX_HOME
  Claude Code：CLAUDE_CONFIG_DIR
  ZCode：ZCODE_DATA_BASE_DIR 等
```

可共享：渠道、密钥、模型透出、回环 Gateway、失败不换路。

不可共享：客户端协议、模型目录格式、会话库、压缩、工具回合、官方登录。

建议顺序：

1. 先改合同：是否仍「不改默认 agent 配置」，第二个 agent 选谁。
2. 任一新 agent 先做「隔离启动 + 单渠道打通」，再做多渠道聚合。
3. Claude Code 用户面更熟，但协议和模型 ID 过滤更绕。
4. ZCode 若能稳定走 Responses，和现有 Gateway 更近，但必须先核隔离变量和 Desktop / CLI 共用配置。

## 7. 验收、风险、回滚

### 本文验收

- 文档标明非当前合同、不纳入 0.1.9。
- 当前产品原理、AGENTS 定位、0.1.9 候选范围不因本文改变。
- 状态页交接指向本文。

### 风险

- 把竞品的默认配置改写、订阅池或自动换路带进 R Codex，会打破隔离和失败关闭。
- Claude Code 模型发现过滤会让非 Claude 名字的聚合目录不可见。
- ZCode Desktop 与 CLI 默认共用 `provider_config.json`，漏设隔离变量会改到用户默认环境。
- 未做实机探针前，不能把公开文档写成已验证接入。

### 回滚

删除本文，并从 [当前状态页](../CURRENT-STATE.md) 交接中去掉对应条目。无代码、数据库或运行目录影响。

## 8. 下一步

commander 决定启动第二 agent 之前，不改实现。启动时先选定 Claude Code 或 ZCode，补实机探针，再写实施合同。
