---
name: magpie-codex-setup
description: 自动安装、迁移和排查 Magpie 网关与 Xingchi Compact 插件，让 Codex 在上游“100 轮上限 + /compact”错误后原生压缩并继续任务。适用于 magpie-plugin、旧称 Magpie plugin、xingchi-compact、magpie-codex 和 xcmc 的配置请求。
---

# Magpie 网关与 Codex 自动压缩配置

完成用户指定环境中的配置并验证真实请求链路。默认复用已有 provider、凭据、模型和网关；缺少本插件时使用随包源码。用户要求配置即授权完成该范围内的依赖安装、配置和检查，不必逐步索取确认。只有缺少真实凭据、目标机器或当前会话必须退出等实际阻碍时，完成独立准备工作后明确说明剩余动作。

本 skill 源自原 `/root/magpie-plugin` 与改名后 `/root/xingchi-compact` 的对话和最终源码。路径、模型、线程 ID 都应从目标环境发现。历史数字版本只作诊断，不能作为拒绝启动的门槛。

## 随包资源

- [assets/xingchi-compact.tar.gz](assets/xingchi-compact.tar.gz)：插件、桥接、安装器和隔离测试的源码快照；无需原机器或私人仓库，仍需安装 npm 依赖。
- [assets/xingchi-compact.sha256](assets/xingchi-compact.sha256)：源码包校验值。
- [scripts/probe.mjs](scripts/probe.mjs)：只读环境和健康探测，不输出凭据、原始日志或对话。
- [references/gateway.md](references/gateway.md)：配置 provider、Responses 路由、模型和网关启动时阅读。
- [references/recovery.md](references/recovery.md)：迁移、重载、恢复异常和验收时阅读。
- [references/history-lessons.md](references/history-lessons.md)：历史决策与已踩过的坑；不要把旧测试结果当成当前线上验证。

## 1. 发现环境并保留已有选择

1. 确定本 skill 的绝对路径，记为 `skill_dir`；不要假设终端工作目录就是 skill 目录。
2. 检查 Linux、Node.js >=24、npm、`flock`、`codex`、`magpie`。先读目标机的 CLI help，再用其实际支持的命令。缺少 Magpie/Codex 时按 [gateway.md](references/gateway.md) 的首次安装规则补齐；已有安装不默认升级。
3. 优先读取 Magpie 中已登记的本插件真实路径；没有时使用稳定目录 `$HOME/.local/share/xingchi-compact`。把真实绝对路径记为 `plugin_dir`，运行：

   ```bash
   node "$skill_dir/scripts/probe.mjs" --plugin-dir "$plugin_dir"
   ```

   脚本默认检查默认安装目录，其他路径必须显式传入。读取 JSON 中的检查结果；脚本退出 0 仅表示探测完成，不代表安装已通过。
4. 查明 `CODEX_HOME`、XDG 路径、网关地址和服务管理者、Codex 当前模型及 `model_provider`。只提取所需字段；不整份输出可能含密钥的配置或备份。
5. 对将要改动的现有文件做带时间戳的本机备份并保护其权限。保持原有 `mc`、其他插件、模型选择和权限设置。不要照搬原机器的 provider 列表、`danger-full-access`、`approval_policy=never` 或线程 ID。

## 2. 安装或复用插件

若已有同一插件目录，检查 `package.json` 的 `magpie.hooks` 和源码，优先使用其已验证版本。不要直接用快照覆盖更新的版本。启动旧实现前检查 [recovery.md](references/recovery.md) 的 socket 清理修补；确需修复时只移植已证实问题的最小差异并运行对应测试。

全新安装时先校验源码包；在一个空的稳定目录解压，避免覆盖已有文件：

```bash
cd "$skill_dir/assets"
sha256sum -c xingchi-compact.sha256
mkdir -p "$HOME/.local/share"
tar -xzf xingchi-compact.tar.gz -C "$HOME/.local/share"
plugin_dir="$(realpath "$HOME/.local/share/xingchi-compact")"
```

需要自定义位置时，在目标父目录解压同一源码包，再按实际目录赋值。路径里有空格也必须正确引用。

```bash
cd "$plugin_dir"
npm ci
npm test
npm run check
npm run install:bin
export PATH="$HOME/.local/bin:$PATH"
command -v magpie-codex
magpie-codex --version
magpie plugin add "$plugin_dir"
```

Magpie 本地路径插件的启停标识来自**安装路径的目录名**；`package.json.name` 不能代替该标识。使用真实路径注册，读取列表确认实际 ID 后启用，例如目录名为 `xingchi-compact` 时：

```bash
magpie plugin on xingchi-compact
magpie plugin list
magpie plugin list --json
```

不要因列表中状态为 on/loaded 就结束。可读列表应识别到 `async gateway hook onRequest`；JSON 的单个 loaded 对象不一定包含 hooks 字段。若元数据失效，按 [recovery.md](references/recovery.md) 只重新注册本插件。

安装器将链接 `~/.local/bin/magpie-codex`，并在 `~/.bash_aliases` 中幂等维护 `xcmc` 函数。它保留原 `mc`；单独执行 `magpie plugin add` 不会安装命令或此函数。新终端或 `source ~/.bash_aliases` 后可用 `xcmc`。

## 3. 接通网关与 Codex

阅读 [gateway.md](references/gateway.md)，先复用已有可用 provider 和用户选定的模型。只有缺少上游配置时才添加 provider；凭据从用户指定的环境变量、凭据文件或已登录插件取得，不进入 skill、日志或交付文件。

对目标模型使用当前 CLI 的模型应用入口，例如：

```bash
magpie codex model "$model_id"
```

`model_id` 必须是目标机确实存在的 `provider/model`。这会同步 Magpie 的应用记录与 Codex 配置。不要虚构 `magpie apply`；`magpie use` 是切换 profile。

确认 Codex 的有效路由指向实际网关，典型本机配置为 `model_provider="magpie"`、provider `base_url="http://127.0.0.1:3425/v1"`、`wire_api="responses"`。由 Magpie 管理其接入字段；不整份重写 `config.toml`。上下文窗口、压缩模型、代理专用 headers、错误透传等只在目标任务确实需要时配置，不能用放大 token 窗口消除 100 轮限制。

## 4. 使用同一 app-server 启动

`xcmc` 会先确保默认 `127.0.0.1:3425` 网关在运行，再执行 `magpie-codex`。自定义地址须按 [gateway.md](references/gateway.md) 适配，不能把固定端口的 TCP 探测视为网关验收。

- 全新终端：`xcmc`。
- 迁移已有线程：`xcmc resume <目标机的原线程ID>`。
- 检查：`magpie-codex status --json`。

必须让桥接和 TUI 连接同一个 `$CODEX_HOME/app-server-control/app-server-control.sock`。直接运行独立的 `codex` 不具备这条自动恢复链。

若当前 Agent 就在占用 canonical socket 的旧内嵌 Codex 中，先完成安装、配置、备份与离线检查，再给出已填入真实路径和线程 ID 的迁移命令；退出当前旧会话后才能执行。不要停止承载当前任务的进程来假装完成迁移，也不要删除在用 socket。已有未知服务只能识别管理者并正常退出或通过其 restart 重载。

重载前查活动恢复状态。存在恢复周期时等待结束，不强停。按照 [recovery.md](references/recovery.md) 使用正确管理者的 restart；直接运行的进程不一定归 daemon 管理。更新 Magpie 不是通用重启手段。

## 5. 分层验收并准确交付

1. **源码与安装**：校验包、依赖、测试与语法检查通过，命令链接有效，插件真实路径和启用标识一致。
2. **网关与服务**：`magpie status --json`、`magpie healthcheck` 与桥接状态一致；检查 canonical socket、相同 `CODEX_HOME`、`compatible=true`。配置有改动时确认运行服务已重载该改动。
3. **真实登记**：通过新入口恢复目标线程，完成一次普通主轮次。在本机恢复日志中确认该真实已加载线程的 `subscribed` / `registered`，以及启用状态或线程计数。只检查必要事件，不向用户输出整份对话、请求体或秘密。
4. **恢复行为**：随包测试验证精准错误匹配与“中断完成 → 压缩证据 → 一次继续”。不为验收强行消耗 100 个真实模型轮次。不主动对任意旧线程提交压缩或续跑；需要真实闭环时，在用户指定的测试线程使用隔离模拟或等待自然触发。未观察到闭环时明确区分已验证的层级。

交付用中文说明插件位置、启动与恢复命令、已保留的模型、网关地址、各层验证结果和必要的剩余动作。只有配置和真实链路都核实后才称“已配置并验证”；只有测试通过、假线程被拒绝或文件写入不能代表线上恢复成功。
