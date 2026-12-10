# 历史对话中的最终结论

本 skill 于 2026-12-10 依据本地对话、已批准方案、最终插件源码和已安装 Magpie CLI 编写。发布包只保留可复用结论与插件源码，不携带原始对话、个人凭据或其他项目的操作习惯。

## 对话范围与目录改名

只读核查了 Codex 的 `state_5.sqlite` 会话 cwd/title，以及 `thread_history_1.sqlite` 中对应消息。相关主对话是：

| 日期 | 内容 | 历史位置 |
| --- | --- | --- |
| 2026-12-07 | 100 轮错误调研与恢复方案 | `/root/magpie-plugin` |
| 2026-12-07 至 12-08 | 实现、安装、改名、新增 xcmc | `/root/magpie-plugin`，后来实际目录改为 `/root/xingchi-compact` |
| 2026-12-09 | 真实请求未恢复、hook 登记、caller、版本与重载排障 | `/root/xingchi-compact` |

用户称旧目录为“Magpie plugin”；存储中可确认的旧路径是 `/root/magpie-plugin`，未找到另一套 cwd 含空格的同名目录。当前旧路径是指向新目录的兼容软链。其他 `Magpie-Mobile` Android/Actions 对话不是本插件配置需求，不把其构建、推送规则移入 skill。

## 保留下来的用户选择

- 目标是准确恢复原 Codex 主线程：检测 100 轮错误后停止原轮次重试，原生压缩完成，再自动继续原任务一次。
- 名称为 `xingchi-compact`。新增 `xcmc` 同时确保网关和桥接启动，保留原 `mc`。
- 继续必须继承模型、推理、权限和 Plan 模式；不重新播放原 HTTP 请求或工具调用。
- 使用正常 restart，并验证恢复运行；不要只 kill 后让用户自行救活。
- 后续明确取消按 Codex/Magpie 数字版本拒绝启动，也取消 `--version` 失败导致的启动阻断。Node.js >=24、Linux 和实际 RPC/hook 能力仍是条件。
- 过去允许 Magpie 更新带有“更新后会自动重启”的条件；不等于未来配置默认授权升级。

## 会改变配置决策的失败经验

| 现象 | 核实的原因或做法 |
| --- | --- |
| 插件 on、桥接 ready，线程计数仍为 0 | 网关没有注册该 hook；重新 `magpie plugin add <真实目录>` 刷新元数据。不能只反复重启。 |
| 修改 `magpie.hooks` 为绝对路径后加载失败 | 宿主再次拼接插件目录；保持 `./context.hooks.mjs`。 |
| 只接受 `caller.agent=codex`，真实主线程未登记 | 有些 Magpie 路由把主线程标为 `magpie`；要结合可信 origin、主线程 metadata 判断，继续排除子代理。 |
| 假 thread 得到 `thread-not-loaded` | 只证明 hook 到桥接的路径可达；真实线程的 subscribed/registered 才证明登记。 |
| `Codex 最近绕过了 Magpie` | applied 记录可能仍是旧模型；对当前选定模型重新 `magpie codex model <当前模型>`，再核实运行进程与真实流量。 |
| `codex app-server daemon version` 显示 running | 不证明由该 daemon 管理；桥接直接创建的实例曾被 daemon restart 拒绝。 |
| 容器里 `magpie daemon restart` 失败 | systemd user bus 不可用。不能因为 PID 恰好变化就声称 restart 成功。 |
| 更新候选因 build attestation 缺失被拒绝 | 保留校验，报告未更新；不能绕过证明，也不能称已借更新完成重启。 |

## 历史验收边界

12/9 最后已确认源码修复与当时 25 项测试通过；运行中的网关和桥接未证实重载新代码，旧会话的真实触顶恢复及绕过提示消失也未得到最终证明。此 skill 因而要求在目标环境重新检查登记和服务重载，不把对话中途的“打通”当成最终结果。

三段对话没有可靠证据证明用户已持久配置 `codex=as-sent`、`compaction=native`、`errors=pass`、特定 API headers 或上下文窗口。网关参考里的这些条目来自现有 CLI 能力，属于按需选项；不要称为历史强制默认值。

随包源码是创建 skill 时的快照，并加入此次独立隔离验证发现的 socket 清理修补：拒绝旧服务后不能删除它的 socket。对应回归测试位于 `test/socket-ownership.test.mjs`。这是此次交付新增修补，不冒称历史对话已经处理。版本号 `0.1.0` 本身不代表代码新旧；目标已有更新实现时先检查差异，不用此快照覆盖已工作的更新版本。
