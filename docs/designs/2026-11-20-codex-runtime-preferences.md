# Codex 运行偏好：展示、默认值与版本挂钩

> 状态：active（最后核对 2026-12-09）
> 范围：设置页「Codex 运行偏好」如何呈现纷杂 `config.toml` 项、产品默认值、与本机 Codex 版本的耦合。
> 前置合同：[设置页](2026-11-20-settings-surface.md)（全局统一、非按空间）。
> P0 已落地：schema v26 全局表 + 设置页开关 + 启动物化写入（2026-11-20）。
>
> 2026-12-09 实现核对：当前运行偏好使用固定配置格式，设置页展示检测到的 Codex 版本，但尚未按版本选择写入方式。命名权限方案存在时，工作区写入和沙箱出网设置会跳过，设置页须如实说明；下文版本适配仍是后续目标。

## 1. 结论（先读）

1. **不要把官方 config 参考做成设置页。** 官方 sample / reference 有上百键（模型、权限 profile、MCP、features、TUI、hooks…）；R Codex 只应暴露**少量「编码运行」相关、且不碰到路由/凭据所有权**的项。
2. **展示用「场景分区 + 短开关」**，不是 TOML 编辑器，也不是一长串平铺键名。首版 3～6 个可控点足够；其余保持「Codex 默认 / 播种结果 / R Codex 强制」。
3. **默认值分三层**：Codex 上游缺省 → R Codex 产品默认（可与上游不同）→ 用户全局覆盖。UI 必须标明当前生效的是哪一层，以及「恢复产品默认」。
4. **版本挂钩是一等公民。** 同一键在不同 Codex 上可能：形状变了、枚举变了、语义变了、或根本不存在。每条可配置项要带 `capability`（最低版本 / 写适配器 / 不可用时的 UI 态），物化时按**本机探测到的 CLI/App 版本**选写入形状，不能假设「写了 toml 就一定生效」。
5. **路由强制项永不进可编辑偏好**：`model_provider` / `model_providers` / 目录 / Gateway 头。`approval_policy` 开放 `on-request` / `never` 两档（默认询问）；仍禁止 `granular` 细项。`multi_agent_v2` 可开关，但写入形状强制为布尔。

## 2. 官方配置面有多「纷杂」

依据 [ChatGPT Learn · Sample Configuration](https://learn.chatgpt.com/docs/config-file/config-sample) 与 [Configuration Reference](https://learn.chatgpt.com/docs/config-file/config-reference)（2026-11-20 核对）：

| 大类 | 例子 | 是否适合进 R Codex 设置 |
| --- | --- | --- |
| 核心模型/Provider | `model`、`model_provider`、`review_model`、`service_tier` | **否**（工作区 + 物化所有） |
| 推理/压缩窗口 | `model_reasoning_effort`、`model_auto_compact_*` | **否**（工作区模型行 / 族默认已有合同） |
| 审批与沙箱 | `approval_policy`、`sandbox_mode`、`[sandbox_workspace_write]`、`default_permissions`、`[permissions.*]` | **部分**：审批两档（询问/默认通过）；沙箱联网可暴露；permissions 域规则 / network_proxy **首版不做** |
| TUI | `[tui] status_line`、`terminal_title`、notifications、theme、keymap | **部分**：status_line / 标题类可做精简开关；主题/keymap 留给 Codex 本体 |
| Features | `multi_agent_v2`、`network_proxy`、`apps`、`hooks`、实验表 | **极少**：协作布尔可开关但形状强制；实验旗不开 |
| 认证/MCP/插件/项目信任 | `cli_auth_*`、MCP OAuth、`[plugins]`、`[projects]` | **否**（播种白名单已有路径；设置页不复制凭据/MCP） |

`status_line` 一项本身就很「版本敏感」：缺省 ID 列表随版本变；社区记录 0.163 约 31 个内置 ID；新版本还在加 MCP 自定义 statusline 等。R Codex **不要**做完整 ID 多选器首版，只做「推荐布局」开关即可。

## 3. 本仓库已存在的写入真相（调研证据）

| 来源 | 行为 | 对设置页的含义 |
| --- | --- | --- |
| `materialize` Profile / home | 按全局偏好写 `approval_policy`（`on-request` \| `never`），删除 `approvals_reviewer` | 产品默认询问；缺省不写会落 0.162 granular 拒沙箱提权 |
| `ensure_collaboration_feature` | 每次把 `features.multi_agent_v2` 写成**布尔**（开 true / 关 false） | 0.160+ 嵌套表会拆掉 `collaboration`；设置页若暴露 features 极易踩坑 |
| `seed_default_codex_preferences` | 首次从用户 `~/.codex` 白名单复制：`notify`、顶层 `network_access`、`[desktop]`、`[features]`、插件开关、项目信任等 | 与「产品默认」可能冲突；全局偏好落库后应用顺序必须定义清楚 |
| 目录兼容 `codex_catalog_compatibility` | 按版本前缀选 `visibility` 枚举与字段 | 已有「版本档案」模式，运行偏好应复用同一思路，而不是硬编码单一 toml |

历史踩坑（执行计划 / 独立工作区计划已记）：

- **0.159 → 0.160**：`multi_agent_v2` 布尔 vs 嵌套表，工具命名空间消失。
- **0.150**：目录 `visibility` 要 `hide` 不是 `hidden`。
- **0.162**：`approvals_reviewer = auto_review` / 缺省 granular 导致沙箱提权直接拒绝。
- **顶层 `network_access`（旧字符串 `"enabled"`）** vs **`[sandbox_workspace_write].network_access`（布尔）**：播种白名单仍拷顶层键；官方 sample 强调的是 sandbox 表内布尔。展示与物化必须声明写哪一层、旧键如何对待。

## 4. 所有权分层（展示前先分类）

每条候选配置先贴标签，再决定 UI：

| 标签 | 含义 | UI |
| --- | --- | --- |
| `owned_routing` | R Codex 路由/目录/Gateway | 不出现 |
| `forced_safety` | 产品强制安全/协作合同 | 只读说明 +「为何锁定」 |
| `product_default` | R Codex 推荐默认（可与 Codex 缺省不同） | 可改；提供「恢复产品默认」 |
| `codex_default` | 跟上游缺省，产品不改写 | 可不展示；或「高级」里只读 |
| `seeded_once` | 仅首次从用户默认 Codex 复制 | 说明「来自首次播种」；全局偏好覆盖后以全局为准 |
| `version_gated` | 键或值依赖 Codex 版本 | 不可用时禁用 + 文案「需 Codex ≥ x.y / 当前 z」 |
| `experimental` | 官方标 under development | 首版不进设置 |

## 5. 默认值怎么定

### 5.1 三层模型

```
生效值 = 用户全局覆盖
       ?? R Codex 产品默认（若该键在产品清单内）
       ?? 播种残留 / Codex 上游缺省（未写入则由 Codex 自己解释）
```

物化时：

1. 读全局偏好库（R Codex SQLite，**不是**用户 `~/.codex`）。
2. 对 `product_default` / 用户覆盖的键，按版本适配器写入各空间 `CODEX_HOME`（下次启动）。
3. 形状收口（合法 `approval_policy`、布尔 `multi_agent_v2`、删 `approvals_reviewer`）在 Profile 合并后再写一遍。
4. `owned_routing` 仍只由启动物化写入。

### 5.2 产品默认（建议草案，可在实现前再收）

面向「编码友好、默认仍可询问提权」：

| 用户可见名 | 写入目标（按现行官方 sample） | 产品默认 | Codex 常见缺省 | 备注 |
| --- | --- | --- | --- | --- |
| 状态栏显示分支 | `[tui] status_line` 含 `git-branch`（保留/合并推荐 ID） | 开 | 缺省无 branch（如 `model-with-reasoning` + context + dir） | 不做完整 ID 编辑；关 = 不强制写或恢复缺省策略（实现时二选一并写死） |
| 工作区可写 | `sandbox_mode = "workspace-write"` | 开（写该值） | sample 示例常写 `read-only`；运行时常按模式变 | 与「完全访问」区分；不提供 danger-full-access 快捷开 |
| 沙箱内出网 | `[sandbox_workspace_write].network_access = true` | 开 | `false` | 询问策略下仍会先弹审批；与旧顶层 `network_access` 关系见 §7 |
| 命令审批 | `approval_policy` | 询问（`on-request`） | 版本相关（0.162 缺省 granular 拒沙箱） | 可选「默认通过」=`never`；不开放 granular |

**不**把「一键 danger-full-access」「打开 network_proxy 全域规则」做成默认或首版开关。

### 5.3 「恢复默认」语义

- 「恢复产品默认」：清用户覆盖，下次物化写回产品表。
- 「恢复 Codex 缺省」：对该键停止写入（删除隔离 toml 中由 R Codex 管理的键），让 Codex 自己缺省——仅高级/明确文案，避免和产品默认混淆。
- 首版只做「恢复产品默认」。

## 6. 版本挂钩：模式与 UI

### 6.1 挂钩类型（实现要覆盖的）

| 类型 | 例子 | 策略 |
| --- | --- | --- |
| 键存在性 | 旧版无 `status_line` / 无 permissions profile | 低于 `min_version` → 控件禁用 |
| 值形状 | `multi_agent_v2` 布尔 vs 表 | **写适配器收口**为布尔（开/关都写布尔）；UI 用「收口」标记说明，用户不可选嵌套表 |
| 枚举集 | `visibility`、`status_line` item ID | 只写入当前版本允许的 ID；未知 ID 丢弃并记诊断 |
| 同键异义 | 0.162 审批缺省行为 | 强制覆盖 + 说明文案挂版本 |
| 双轨键 | 顶层 `network_access` vs sandbox 表 | 产品只认一条权威写入路径；迁移时清理或忽略旧键 |

### 6.2 Capability 描述（建议数据结构）

每条设置项在代码/文档中声明：

- `id`（稳定产品 ID，如 `sandbox_network`）
- `toml_path` / `write_adapter(codex_version) -> TomlPatch`
- `min_version` / `max_version`（可空）
- `product_default`
- `ui`: label、help、danger level
- `unavailable_reason(version) -> string`

探测版本：已有 `codex_version` 探针与启动准备入参；设置页只读展示「当前 CLI / App 版本」，保存时不猜。

### 6.3 UI 对版本的呈现

- 分区展示本机 `CLI · App` 版本（未检测到则明示）。
- 页首说明：**开关只表达意图**；R Codex 启动写入时按版本收口键/值形状。
- 每项旁「收口」/「锁定」徽标 + Tooltip；下方短说明写清版本陷阱（0.160 嵌套表、旧 network_access、named permissions 等）。
- 单项将来可按 `min_version` 禁用并 Tooltip 说明；当前 P0 以说明 + 写适配器为主。
- **不**为旧版本伪造新键；**不**因 401/解析失败自动降级改写其它键。
- 若 CLI 与 App 版本不一致：以**即将启动的那条路径**的版本为准分别物化。

## 7. 展示结构（推荐）

设置左栏增加 **「Codex 运行偏好」**（或「编码环境」），右栏：

```
┌ 本机 Codex：CLI 0.xxx · App …                    [?]
│ 对全部隔离空间生效；保存后需重启实例。
├─ 安全与沙箱
│    · 命令审批                           [询问 | 默认通过]
│    · 工作区可写                         [开关]
│    · 沙箱内允许出网                     [开关]
├─ 终端信息
│    · 状态栏显示 git 分支                [开关]
└─ （折叠）说明
     路由、模型、渠道不在此页；见工作区 / 模型渠道。
     完整 TUI / 权限域规则请在 Codex 内配置；R Codex 不镜像全量参考。
```

**明确不做的首版交互：**

- 原始 TOML 编辑、JSON schema 动态表单生成全量 reference。
- status_line 31 项拖拽排序器。
- `[permissions.*]` / `features.network_proxy` 可视化规则编辑。
- 按空间覆盖（已否决）。
- 「预设包」多选市场（可留作二期：一张「编码推荐」一键套用产品默认）。

二期若仍觉得「开关太散」，可加**单一场景卡片**：「编码推荐（已应用 / 自定义）」——内部仍是同一组键，不是第二套数据模型。

## 8. 与播种、隔离 home 的次序

推荐合并顺序（写入各空间 `config.toml` 时）：

1. 已有隔离文件（用户在 Codex UI 里改过的非路由键）
2. 首次播种白名单（仅无 seed marker 时）
3. **全局运行偏好**（本设计，产品默认 ∪ 用户覆盖）
4. 启动 Profile 路由块（provider、目录、Gateway…）
5. 形状收口（`approval_policy` 合法枚举、`multi_agent_v2` 布尔、删 `approvals_reviewer` 等）

冲突时：**路由强制块 > 全局偏好（含审批/协作）> 播种 > 旧残留**；形状收口在最后再写一遍，避免 Profile 合并冲掉。
顶层遗留 `network_access = "enabled"`：物化「沙箱出网」时以 sandbox 表布尔为准；是否删除顶层旧键单独做迁移条款（实现票里写清，避免双源）。

## 9. P0 候选清单（给 commander 过目）

下列为**首批可进「Codex 运行偏好」**的项。版本注记来自本仓库探针记录 + 现行官方 reference/sample（2026-11-20）；实现前仍须对本机 CLI 做解析探针。

### 9.1 建议进 UI（可写或只读）

| P0 | 用户文案（草案） | 写入 | 产品默认 | Codex 缺省/现状 | 跨版本注意 |
| --- | --- | --- | --- | --- | --- |
| P0-1 | 命令审批 | `approval_policy` = `on-request` \| `never`；删 `approvals_reviewer` | **询问**（`on-request`） | 0.162 TUI 缺省易走 `granular` 且拒沙箱提权 | 仅两档；不开放 `granular`。选「默认通过」= `never`（不再弹审批） |
| P0-2 | 工作区可写 | `sandbox_mode = "workspace-write"` | 开（写该值） | 文档常写 `read-only`；运行时也常是 workspace-write | 与 `default_permissions` **不要同写**（reference：勿与 sandbox_mode / sandbox_workspace_write 混用）。若隔离里已有命名 permissions profile，本开关可能无效 → UI 需探测/提示 |
| P0-3 | 沙箱内允许出网 | `[sandbox_workspace_write].network_access = true` | 开 | `false` | **权威键是表内布尔**。旧顶层 `network_access = "enabled"`（播种白名单仍在拷）在较新 CLI **不生效**（本仓 2026-10-10 记录）。若存在命名 `default_permissions` profile，legacy 表可能被**静默忽略**（上游 issue 分析）；届时要改写 `[permissions.*.network].enabled` 或避免写入 named profile |
| P0-4 | 状态栏显示 git 分支 | `[tui].status_line` 含 `git-branch`（与推荐基线合并） | 开 | 缺省无 branch（如 model-with-reasoning + dir + …；列表随版本变） | ID 集合随版本增（~0.163 约 31 项）；未知 ID 被丢弃。首版只做「带上 git-branch」开关，不做全量多选。App 桌面是否读同一键未逐版确认，文案偏 CLI/TUI |
| P0-5 | 协作多智能体 | `features.multi_agent_v2` **布尔** true/false | 开 | 0.159 仅 `goals` 也曾够用；0.160+ 嵌套表会拆掉 collaboration | **可配置**，但写入必须是布尔，禁止嵌套表；关=false |

### 9.2 明确不进 P0（或降为以后）

| 项 | 原因 |
| --- | --- |
| 播种顶层 `network_access` 字符串 | 已失效/误导；应迁移到 P0-3，勿做成第二个开关 |
| `notify` / `personality` / `hide_agent_reasoning` | 形状相对稳，但非编码阻塞；personality 官方已标兼容废弃 |
| 整表 `[desktop]` / `[features]` | 不透明 + 版本雷 |
| 插件 enabled、项目 trust、onboarding atom、AGENTS/skills | 不同所有权；插件还有每次强制开 Browser/CU |
| `default_permissions` + `[permissions.*]` 全编辑 | 新栈；与 P0-2/3 互斥风险高；首版最多「检测到 named profile 则禁用 legacy 开关并说明」 |
| `danger-full-access` | 安全面过大（`never` 审批已单独开放，不等同全开沙箱） |

### 9.3 MVP 范围与非目标

**MVP（实现票）**

- 全局存储 + 设置页分区 UI（§7）。
- 可写：P0-1（询问/默认通过）、P0-2、P0-3、P0-4、P0-5。
- 物化时：**不写** `default_permissions`；若读到 named profile，对 P0-2/3 降级为警告态（实现细节开票）。
- 播种路径：把旧顶层 `network_access = "enabled"` **翻译**成 P0-3，避免双源。
- P0-5 始终写成布尔；P0-1 只写 `on-request`/`never` 并清 `approvals_reviewer`；适配器单测覆盖 P0-3 与 multi_agent 布尔形状。

**非目标**

- 全量 config reference、按空间偏好、危险全开沙箱、`granular` 审批细项、MCP/插件/主题/keymap、permissions 域规则编辑器。

## 10. 风险

- 官方默认与 sample 文案不一致（例如 sample 里 `sandbox_mode = "read-only"` 与真实 CLI 行为）；产品默认必须以**探针/文档合同**为准，并在 UI 写「R Codex 推荐」而非「Codex 官方默认」。
- status_line ID 更名会导致「开了却不显示」；适配器应写入当前版本仍识别的 ID，失败则降级为不写并提示。
- 用户在隔离 Codex UI 内改同一键，与全局偏好下次启动覆盖——需在说明里写清「以 R Codex 设置为准（强制/全局偏好键）」。

## 11. 验收（调研阶段）

- [x] 所有权分层与三层默认值写清。
- [x] 版本挂钩类型与 UI 态写清。
- [x] 推荐信息架构与 MVP 短名单写清。
- [ ] 实现前：对本机当前 CLI 跑一次只读探针，确认 `status_line` / sandbox 键仍被接受（实现票执行，不在本调研票伪造通过）。

## 12. 下一步

1. 实现票：SQLite 全局偏好表 + IPC + 物化挂钩 + 设置右栏。
2. 实现前用本机 `codex` 对临时 `CODEX_HOME` 做 config 解析探针（写入 MVP 三键）。
3. 若 commander 要改产品默认（例如默认不出网），只改 §5.2 表，不改分层模型。
