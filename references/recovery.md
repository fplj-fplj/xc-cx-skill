# 迁移、重载、验收与恢复边界

## 必须保持的架构

```text
xcmc → 确保 Magpie 网关 → magpie-codex → 唯一桥接 → Codex app-server
                                             ↕ 同一 canonical socket
                                           Codex TUI
Magpie onRequest → 登记 thread/turn → 桥接观察原生 error/turn 事件
```

canonical socket 是 `$CODEX_HOME/app-server-control/app-server-control.sock`。桥接使用 `codex app-server --listen unix://...`；TUI 使用 `codex --remote unix://...` 连接同一实例。保持 canonical 路径以保留 Codex LocalDaemon 的侧栏和工作区工具能力。连接失败时不能悄悄改用另一个内嵌 app-server。

插件开关从 `${XDG_CONFIG_HOME:-$HOME/.config}/magpie/plugins.json` 读取。hooks 和桥接必须使用相同的 `CODEX_HOME`、XDG 环境以及自定义 `MAGPIE_CODEX_*` 路径。隔离多个 Codex home 时，每个实例有单独 hash 和锁。

## 旧实现的 socket 清理修补

创建 skill 时，隔离实测发现旧源码会在拒绝已占用 canonical socket 后，仍于 `finally` 无条件 unlink 该路径；原服务仍活着，连接路径却消失。`ControlServer.start()` 拒绝已有控制 socket 后调用 `close()` 也有同类问题。

随包快照已修补并附隔离回归测试：`bridge.mjs` 等待 child 发布 canonical 路径后才连接，避免部分容器文件系统在首次失败连接后无法解析新软链；只在本次 child 初始化成功后记录该路径的设备号/inode 和类型，停止时仅清理仍匹配的 socket 或指向 socket 的软链。`control-server.mjs` 的 `close()` 在本实例没有成功启动 server 时不清理路径。不能确认属于本次启动的路径应保留供诊断。

复用旧版本时先看这两处是否仍有无条件 unlink。若存在，比较随包 `src/bridge.mjs` 和 `src/control-server.mjs`，只移植就绪等待及清理 guard；加入 `test/socket-ownership.test.mjs`，并同步 `test-fixtures/fake-codex-cli.mjs` 的 `codex-symlink` 测试模式。保留其他功能，然后跑隔离测试。此修补不允许接管旧 socket，正常迁移仍须先退出旧内嵌会话。

## 迁移与重载

1. 先运行 `magpie-codex status --json`。有 `recovery.active` 时先等待结束；`magpie-codex stop` 会拒绝打断活动恢复周期。
2. 若当前会话运行在旧内嵌 app-server，保留真实线程 ID，完成安装准备，然后在退出旧会话后的新终端执行 `xcmc resume <真实线程ID>`。不要删除在用 socket 或杀掉承载配置任务的会话。
3. 若网关由可用的 systemd user/launchd 服务管理，用 `magpie daemon restart`，检查退出码、PID/started 与 `magpie healthcheck`。容器常无 user bus；先确认管理者，不能硬套此命令。
4. 若由其他 supervisor 管理，使用该 supervisor 的 restart。裸 `magpie serve` 无已确认的 restart 接口时，优先保留现有健康服务；确实需要重载才准备有启动保障的迁移方案并说明依赖。不要为了达到“自动完成”反复 kill、换管理方式或更新软件。
5. 由本插件桥接创建的 app-server 不一定受 `codex app-server daemon` 管理。需要重载桥接时，待无活动恢复且目标 TUI 已正常退出后，`magpie-codex stop`，随后以 `xcmc resume <线程ID>` 重新建立整条链，验证新进程。`stop` 不是独立的 restart 命令，执行前必须有可行启动入口。
6. 桥接复用时会比较服务端配置覆盖的 hash。若启动参数改变，按同样方法正常停止旧实例后重启；不能修改 health 结果或锁来强行复用。

启动器同步 `-c/--config`、`--enable`、`--disable`、`--strict-config` 到 app-server 与 TUI。当前拒绝 `--add-dir`、CLI `--worktree`、`--no-daemon`、手动 `--remote` 和 `sandbox_workspace_write.writable_roots` 覆盖；需要额外根目录时在服务端合适的配置处处理，不绕过启动器检查。

## hook 已启用但没有登记

- 检查 `package.json`：`magpie.hooks` 应为 `./context.hooks.mjs`，不是绝对路径。
- 使用真实绝对路径注册。插件重命名后核对目录名、注册 spec、启停 ID；只保留一条对应路径，处理软链旧记录前先备份注册表。
- `magpie plugin list` 中应看到 `async gateway hook onRequest`。`--json` 的 loaded 对象可能只列 spec，不能单看有无 hooks 属性。
- 元数据失效时重新 `magpie plugin add "$plugin_dir"`，再启用正确 ID。确需先移除时仅 rm 本插件旧 ID；不覆盖整个 `plugins.json`、`plugins.yml`，不删除无关插件。
- 正常通过新入口运行一次已加载线程。`thread-not-loaded` 的假线程拒绝只证明链路可达；不能把它作为真实登记成功。
- 旧服务若仍缓存改动前的 hooks，按实际管理者重载后再测。

## 日志与只读检查

实例 hash 为规范化 `CODEX_HOME` 绝对路径的 SHA-256 前 16 个十六进制字符。探测脚本直接给出对应目录：

| 位置 | 默认值 |
| --- | --- |
| 状态根目录 | `${XDG_STATE_HOME:-$HOME/.local/state}/magpie-codex/<hash>/` |
| 运行根目录 | `${XDG_RUNTIME_DIR:-/tmp/magpie-codex-runtime-<uid>}/magpie-codex/<hash>/` |
| 周期状态 | `state.json` |
| 事件 | `recovery.jsonl` |
| 生命周期与 RPC 诊断 | `bridge.log`、`app-server.log` |

`MAGPIE_CODEX_STATE_DIR`、`MAGPIE_CODEX_RUNTIME_DIR` 覆盖对应根目录。运行目录权限为 0700，socket/状态文件为 0600；`flock` 保证每个 Codex home 一个桥接。

在本机筛选 `subscribed`、`registered`、`registration-rejected`、压缩、继续和失败事件，并匹配当前真实 thread/turn；不整份导出日志。注册统计或 state 应显示该线程已跟踪/启用。网关健康、bridge compatible 和真实登记是三项不同检查。

## 自动恢复的实际条件

- `ctx.origin` 为 `local` 或 `magpie-key`，`ctx.kind` 为空，caller 为 `codex` 或 `magpie`。
- `client_metadata` 中有准确 `thread_id`、`turn_id`，`x-codex-turn-metadata.request_kind` 为 `turn`；排除子代理、compaction、prewarm、memory。
- 线程在当前 app-server 的 `thread/loaded/list` 中；登记只订阅已加载线程，不自动加载任意旧线程。
- 原生错误属于已登记的同一个 thread/turn，同时包含明确的“100 轮”与 `/compact` 提示。普通 400、429、断网和其他模型错误不触发。
- 流程为 `turn/interrupt` 并等待原轮次终止 → `thread/compact/start` → 同一新压缩轮次的 `contextCompaction` 完成和无错 `turn/completed` → 一次最小 `turn/start`。
- 压缩 RPC 的 ACK 只是提交成功。旧压缩事件、只有成功响应而没有完成证据，均不足以继续。
- 不发送字面 `/compact` 给模型来替代原生 RPC；不把错误改写成 `context_length_exceeded`；不重放原请求或工具调用。
- 继续不覆盖模型、推理、权限或协作模式，继承原线程，包括 Plan 模式。

遇到用户新轮次、插件停用、线程卸载、断线或超时，停止尚未提交的后续动作。压缩失败、压缩也触顶、继续立即触顶或继续失败均结束当前周期，不循环。重启后未完成周期标记失败并保持线程停用；只有新的普通主轮次成功才重新启用。压缩/继续已提交但连接断开时不盲目重发。

默认登记超时 700ms，一般 RPC 10s，中断 15s，压缩 600s，停止宽限 5s。确需修改时分别使用 `MAGPIE_CODEX_REGISTRATION_TIMEOUT_MS`、`MAGPIE_CODEX_RPC_TIMEOUT_MS`、`MAGPIE_CODEX_INTERRUPT_TIMEOUT_MS`、`MAGPIE_CODEX_COMPACTION_TIMEOUT_MS`、`MAGPIE_CODEX_STOP_TIMEOUT_MS`，且网关 hooks 和桥接继承一致环境。超时不是盲目重试的理由。

## 验证与回退

安装后运行 `npm test` 和 `npm run check`；测试使用隔离 fake Codex/临时目录，不要求消耗真实上游轮次。不要固定期望测试数量，按当前套件结果判断。

线上至少验证：正确网关健康 → 桥接 compatible → 真实线程登记 → 普通请求通过正确路由。只有观察到精准限额错误后的完整事件顺序，才能额外宣布真实恢复闭环。

需要回退时，等待无活动恢复并正常退出 TUI，再 `magpie-codex stop`；停用/移除实际插件 ID，保留日志用于诊断。仅在用户要求退出 Magpie 接管时使用 `magpie codex default`。删除启动器链接前核实它仍指向本插件，移除别名时只删除受管 `xingchi-compact` 块并保留 `mc`。
