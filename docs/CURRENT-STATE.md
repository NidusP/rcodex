# R Codex 当前状态

> 状态：active（最后核对 2026-12-28）
> 状态说明：本页是当前状态的唯一入口。AI 开工前先读本页；每次任务交接更新「阻塞与未完成」和「最近交接」两节，其余各节只在合同或架构变化时修改。行为约定见 [AGENTS.md](../AGENTS.md)。

## 1. 当前产品合同要点

以下只列最有约束力的条目；完整合同以各文档为准：

- 只保留 R Codex 工作区；默认 Codex 与受管理 App/CLI 完全隔离。受管理 App/CLI 一律使用独立 `CODEX_HOME`、独立模型目录、凭据、会话和 Electron 数据。隔离目录首次启动时可只读默认配置并复制白名单内的非敏感偏好和指导文件，之后不自动同步；仅用户主动项目导入时只读源会话（见 [独立工作区改造](designs/2026-09-21-isolated-only-product-plan.md)）。
- 所有受管理请求走本机回环 Gateway（`codex-gateway` sidecar，仅 127.0.0.1）；第三方请求删除官方认证，凭据只从自有 SQLite `provider_credentials` 读取。
- 渠道发现完整目录，用户勾选「透出」后模型才可进入隔离空间；新启动的图片能力只取当前 supported 证据（见 [模型透出与图片探针](designs/2026-11-07-model-exposure-image-probe.md)）。
- 隔离空间固定 A–E 槽位，最多 5 个；新增创建空空间（`needs_model_selection`，选好前不可启动），不复制现有空间；彻底删除须确认且该空间全部实例停止（见 [排序与删除](designs/2026-11-07-workspace-order-and-deletion.md)、[多实例](designs/2026-10-04-multiple-managed-instances.md)）。
- 官方订阅模型路由保持关闭；当前发布基线 0.1.8，下一版候选 **0.1.9**（发版流程见 AGENTS「开发、测试与打包」）。候选包含 schema **v29**（运行偏好含可配 `approval_policy` / multi_agent，Gateway 端口可配置）；旧 0.1.8 二进制会拒绝打开更高 schema 的库。

## 2. 架构地图

| 模块 | 职责 | 入口 |
| --- | --- | --- |
| `src/App.tsx` | 根组装：标题栏、隔离空间、抽屉/弹窗挂载 | `src/components/` 按功能目录 + `index.ts` 出口 |
| `src/use-app-controller.ts` | 前端状态控制器（快照轮询、写入命令、pending） | 各组件经 `useAppState()` 读写 |
| `src/workspace-surface.tsx` | 工作区卡片、空间 Tab、控制带、校准选择器 | `.workspace-*` 样式在 `src/workspace-surface.css` |
| `src/codex-control.ts` | 快照类型归一化、实例状态工具 | |
| `src/components/model-utility/` | 模型渠道、实例、诊断抽屉与确认弹窗 | `ControlDrawer`/`ControlDialog` |
| `src-tauri/src/managed_launch/` | 启动方案/空间：创建、绑定、启动准备、删除服务 | `workspace.rs`、`deletion.rs` |
| `src-tauri/src/codex_control/` | 实例生命周期、快照、CLI/App 启动 | `lifecycle.rs`、`snapshot.rs` |
| `src-tauri/src/managed_gateway/` | 回环 Gateway：路由、协议适配、压缩 | 数据路径 `Codex → 127.0.0.1 → Provider` |
| `src-tauri/src/model_exposure/`、`model_image_probe.rs` | 透出偏好与按模型图片探针；GPT 透出/图探针 UI 淡出 | schema v25 |
| `src-tauri/src/conversation_archive/` | 完整请求档案四阶段采集与按 scope 删除 | |
| `src-tauri/src/database/` | SQLite 迁移（当前 v29：运行偏好含审批策略、Gateway 端口；v27 multi_agent；v25 `pass_through`）与自有库 | 单一写入路径 |

UI 覆盖 Mantine 样式的注意点：类名前缀是 `rcodex-`（非 `mantine-`），变体覆盖需更高特异性；新增规则用无头探针实测（见 [UI 变更留痕](ui-change-log.md) 2026-11-07 条目）。

## 3. 写入路径

- SQLite：所有写经对应 Store（`ManagedLaunchStore`、`ModelExposureStore`、`providers/store.rs` 等）单事务；UI 不直接写库或凭据。
- 凭据：渠道 Key 事实来源是自有 SQLite `provider_credentials`；API 登录 Key 仅额外投影自有 `auth.json`（0600、原子替换）。用户复制已保存的渠道 Key 时由主进程直接写入系统剪贴板。实例准入密钥明文只经内存与一次性 FIFO。
- 空间配置：工作区修改保存后提示「重启可应用修改」；运行中实例继续用启动时固化的不可变 RouteSet 快照。

## 4. 验证命令

```bash
pnpm run check:all   # check:ui（tsc）+ check:rust（fmt/check）+ check:docs（文档链接）
pnpm run build       # 前端生产构建
pnpm run test:rust   # cargo test --lib --bins（与 CI 一致，含 Gateway 测试）
pnpm run ui-check    # 无头浏览器夹具：workspace-ui-check + model-exposure-ui-check
```

验证深度按风险选择，规则见 [AGENTS.md「开发、测试与打包」](../AGENTS.md)。

## 5. 当前阻塞与未完成

- **GitHub 自动验证**。0.1.8 的 Test #25 在 2026-11-19 通过 macOS 和 Windows 检查。0.1.9 已通过本机复核和发布脚本离线预演，候选改动仍待 GitHub Actions 验证。
- **Windows 0.1.7 实机验收未做**：安装/更新后旧实例目录保留、双隔离 App 不同 Electron 数据目录、卸载不删 `%APPDATA%\io.rcodex`、空间删除（含文件锁重试）。安装器见 release v0.1.7。
- **渠道编辑桌面验收待做**：macOS 私有测试剪贴板与浏览器夹具已通过，需在实际开发窗口确认复制操作。Windows 剪贴板模块交叉编译通过，仍需实机验证。
- **macOS 验收**。2026-12-28 commander 确认本机开发环境简单试用通过，开发包可用。真实渠道专项、发布安装包和 0.1.8 到 0.1.9 的升级仍待验证。
- **schema v29 单向升级边界（已接受）**：旧 0.1.8 二进制会拒绝打开 v29 数据库。当前用户量很少，旧二进制回退兼容暂不作为发布阻塞；0.1.9 的自动发布说明已包含该边界。
- **运行偏好版本适配**：设置页目前使用固定配置格式，尚未按 Codex 版本选择写入方式；页面已说明版本差异和命名权限方案可能影响效果。
- **Gateway 端口设置已接入**：schema v29 保存端口，输入框下方显示后端提供的默认端口作为推荐值。有活动实例、绑定或请求时禁用修改，开发端口由启动脚本管理。
- 真实 Codex App 的独立 API 登录、多渠道连续会话、重启与导入后恢复验收；不得读取默认认证验证。macOS 真实 Provider 复测结果待 commander 提供。
- 隔离 Browser/Computer Use：Windows 0.1.5 隔离 App 上仍禁用，不要再归因于目录开关、混用斜杠或 CLI symlink；Chat 自动审核仍不指向自己。
- Windows 打包、签名/公证、凭据文件权限，以及散装 DirectExe 的虚拟机验收。
- 官方账户与订阅模型路由仍关闭；不接管原 Codex 登录态。
- 跨渠道旧历史的字段兼容性和旁路模型须按真实合同验证；不能通过改源历史、自动换渠道或回退默认上游修复。
- Gateway 重启时的流中途续接；项目导入外部附件搬运、自定义源 SQLite 位置和异常中止遗留副本清理不属于首版。
- 官网 Pages 未开启，website workflow 在守卫步快速失败（预期行为）。

## 6. 最近任务交接

- **2026-12-28 0.1.9 发布说明与回归复核**。发布说明补入模型渠道编辑复制、诊断、设置和启动配色。回归覆盖已用端口重复保存、活动实例阻止改端口、旧渠道响应隔离和迟到的主题查询。自动检查、构建和发布脚本离线预演通过。见[执行计划](codex-hybrid-routing-execution-plan.md)。
- **2026-12-28 全屏启动加载跟随外观**。遮罩读取界面底色，三条加载动画使用亮暗主题对应的强调色。浏览器验证了保存的强调色、系统明暗切换和正常启动后收起遮罩。`check:all`、`build` 和 `ui-check` 通过。见[设置页方案](designs/2026-11-20-settings-surface.md)。
- **2026-12-28 渠道地址和密钥编辑与复制**：渠道铅笔弹窗支持改地址、换密钥、补录缺失密钥和复制。运行实例会锁定连接修改；保存连接后需重新检测。旧检测不能覆盖新修订或改动模型选择。`check:all`、`test:rust`、`build`、`ui-check` 和官网构建通过；桌面验收见上。详见[执行计划](codex-hybrid-routing-execution-plan.md)。未提交、未推送。
- 更早（2026-12-25 暗色背景统一为标题栏实色 / 暗色页面背景对齐系统窗口 / 系统标题栏跟随系统 / 多 agent 管理可行性落档 / 渠道状态徽章跟随主题 / 候选版本改为 0.1.9 / 设置页收口 / 2026-12-07 P0-1 / 文档合同同步 / CI 全绿 / 子项目 AGENTS / 0.1.7）见[治理提案实施记录](project-governance-proposal.md)。

## 7. P0 收口顺序（2026-12-07）

1. [x] 修正 Rust 格式和 GPT 参考探针、502 文案回归测试，跑 Rust 定向与全量验证。
2. 0.1.9 的发布说明和发布验证步骤已通过本机预演，待 GitHub Actions 实际构建。0.1.8 的回退按已接受的数据库兼容边界处理。
3. macOS 开发包基本试用已确认。真实服务商与只接受 Codex 客户端身份的 GPT 渠道仍待专项复测。正式包安装升级待验证，Windows 桌面实机验收暂缓。
