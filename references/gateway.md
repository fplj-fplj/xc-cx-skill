# Magpie 网关与模型配置

下列命令由创建 skill 时的 Magpie CLI 帮助及官方文档核实。目标机可能更新过，先查实际 help；不按旧数字版本设门槛，也不猜测该版本未公开的 setting 名。

## 首次安装依赖

插件随包提供，Magpie、Codex 和 Node.js 由目标环境安装：

- Node.js 使用目标环境支持的 Node 24 或更新版本，并确保 `npm` 可用。Linux 需要 `flock`，常由 `util-linux` 提供；先检查现有安装。
- 若 Codex 不存在，使用其官方分发方式，例如有适用 npm 环境时 `npm install -g @openai/codex`。已有可用 Codex 不为了套用本 skill 重装或升级。
- 若 Magpie 不存在，官方入口是 [usemagpie.ai/install.sh](https://usemagpie.ai/install.sh)，文档给出 `curl -fsSL https://usemagpie.ai/install.sh | sh`。执行前按目标平台核实当前官方安装说明；也可先下载到本机临时文件查看后执行。保留官方校验，下载失败不使用未经验证的二进制替代。已有 Magpie 不默认更新。

不假定 systemd user、sudo 或桌面存在。插件当前需要 Linux；在其他平台说明实际兼容阻碍，不伪造成功。

## 先复用，再补齐 provider

先核实用户指定的现有 provider/model 与凭据来源。`magpie models codex` 可看可用模型；`magpie codex` 可看当前选择。`magpie providers`、`magpie provider <id>`、`magpie provider keys` 可能显示密钥，不要把它们的原始输出写进对话或产物。需要读取时在本机结构化提取允许字段。

`magpie provider` 不带参数会显示完整 schema，常以非零退出码结束，这是用法帮助。`--help` 在某些版本只有短摘要。

全新自建 Responses provider 的形式如下，变量来自用户输入或明确的现有配置：

```bash
magpie provider add "$provider_name" "id=$provider_id" \
  "responses=$upstream_base" "key=$upstream_key" "models=$upstream_model"
```

由 Agent 从用户指定凭据源读取密钥并通过工具的结构化参数或无 shell 跟踪的本机子进程传入，不能把实际密钥插进可见命令文本。不要使用 `set -x`，不要回显相关参数。上例是语法示例，不是要求用户在聊天中粘贴 key。

已有 provider 使用 `magpie provider set "$provider_id" k=v…`；反复 add 同一名字可能新建 `-2` provider。插件提供登录的上游优先复用其登录状态；需要新登录时使用该插件正式的 login 流程，不打包或转发个人 session/token。

| 上游 API | provider URL 字段 | 说明 |
| --- | --- | --- |
| OpenAI Responses | `responses=` | 设置供应商 API base，不能再手工拼成 `/responses` 单接口 |
| OpenAI Chat Completions | `url=` | 设置 API base；供应商 JSON 中对应字段可能名为 `chat` |
| Anthropic | `anthropic=` | 按该供应商约定的 base；不对所有接口强加 `/v1` |
| Gemini | `gemini=` | 使用当前 Magpie 支持的该供应商端点 |

区分 **Codex → Magpie** 与 **Magpie → 上游** 的协议。Codex 通常以 Responses 连接本机，Magpie 可以转成 Chat、Anthropic 或其他支持的上游协议；不能因 Codex 的 `wire_api=responses` 就断定上游也要 Responses。

需要针对单个模型调整时：

```bash
magpie model api "$model_id" responses
magpie model wire "$model_id" "$actual_upstream_model"
```

`api` 的值按真实上游选 `chat|responses|anthropic|gemini|auto`。`wire` 改实际发送给上游的模型名；`name` 只改显示名，`id` 改对外选择 ID，不能混用。只有供应商明确要求时才用 `header.<名字>=<值>` 补 header。不要自动复制历史机器的固定 macOS UA、originator 或平台伪装。

配置任务包含最小验证时，可执行 `magpie provider test "$provider_id" --as codex "$upstream_model"`；这会产生真实上游请求。模型列表和网关 health 成功不代表推理成功。已有业务请求足以验证时无需重复测试。

## 应用到 Codex

`model_id` 是有效的 `provider/model`，然后执行：

```bash
magpie codex model "$model_id"
```

短形式 `magpie codex "$model_id"` 也可用。推理强度仅按用户选择设置，例如 `magpie codex effort high`；不把历史 `max` 当成统一默认。压缩专用模型、子代理模型同样按任务需要设置，先看 `magpie codex --help`。

Magpie 会写 Codex 的配置与应用记录。API-key 模式典型形状为：

```toml
model = "provider/model"
model_provider = "magpie"

[model_providers.magpie]
name = "magpie"
base_url = "http://127.0.0.1:3425/v1"
wire_api = "responses"
```

这是核对路由的形状，不能用来覆盖完整 `config.toml`。模型目录路径、网关 key/header 等由 Magpie 按目标版本管理。保留 ChatGPT 登录模式时，可能采用 `openai_base_url` 指向网关并保留 OpenAI provider；按 Magpie 当前模式核实，不强制把所有登录迁为 API-key 模式。不只改 shell 的 `OPENAI_BASE_URL`，也不把上游密钥直接复制给 Codex。

“Codex 最近绕过 Magpie”可能由 applied 记录与当前模型不一致引起。先核实实际路由和当前模型，再重新应用当前选择；随后确认 app-server 已读到配置，以及真实请求通过网关。仅修改 `applied.json` 时间戳不能修复路由。

`magpie use` 是 profile 切换；没有必要虚构独立的 `apply` 命令。`magpie codex default` 会撤回 managed settings，并可能迁移会话回其他 provider，不作为无副作用的诊断或临时测试。

## 按需的兼容选项

以下能力来自 CLI，并非历史对话批准的全局默认。只调整有证据需要的 provider，并记录取舍：

| 命令参数，配合 `magpie provider set <id>` | 用途与边界 |
| --- | --- |
| `codex=as-sent` | 按 Codex 原格式转发 Responses 请求，适合检查 Codex 形状的 relay；`codex=default` 由网关适配。其他 middleware 仍可能改写。 |
| `compaction=native` | 请求上游 Codex 原生压缩并原样返回 sealed item，要求该上游支持；默认 `compaction=magpie` 由网关总结。插件调用原生 Codex RPC，不等于所有上游必须开启此开关。 |
| `errors=pass` | 错误原样交还 agent，只请求一次且不再尝试其他 provider；会改变 fallback/重试。默认 `errors=magpie` 由网关处理。 |
| `socket=auto` | 支持时使用 Responses WebSocket，拒绝后暂退 HTTP；`on` 每轮尝试，`off` 只 HTTP。自动恢复不要求 WebSocket。 |

这些选项分开生效，不一次性强制套用。`codex-portable.json` 保存历史整形等工作状态，不是这些 provider 开关的配置证据。

检查影响上下文的现有 middleware：历史密文过滤、渠道修复与本 skill 的自动恢复是不同机制。已观察到 `middleware-codex-history` 对无法安全迁移的 `/compact` 请求会拒绝；不能假定和原生恢复兼容。`magpie-aggregate-repair` 的 safe 模式也不意味着可以无损删除所有密文、previous_response_id 或 item_reference。先看目标已装版本的文档和实际错误，只定向修改冲突项，不默认安装或停用这些插件。

## 上下文和自动压缩阈值

只在用户要求或明确误配置时调整，例如：

```bash
magpie model context "$model_id" 512000
magpie model window codex "$model_id=512000"
magpie model compact-pct codex 80
```

`context` 声明模型窗口，`window codex` 是对 Codex 的覆盖，不要求两条都设。声明不能扩容上游，数字用供应商真实能力。`magpie model compact codex off` 在该 CLI 表示按完整模型窗口运行，不等于关闭所有压缩。模型 token 窗口与 100 个 model turns 是独立限制。

## 启动网关与自定义地址

先 `magpie status --json`、`magpie healthcheck`。已有桌面、TUI、web、serve 或 daemon 正常提供网关时复用，不重复启动。

- 默认本机地址为 `127.0.0.1:3425`。没有现有进程时 `magpie serve` 可提供网关；默认安装器的 `xcmc` 会在端口不通时以 nohup 启动它。
- 确实具备 systemd user/launchd 且用户希望持久服务时，按 `magpie daemon --help` 安装服务。容器里不能默认存在 user bus。
- 自定义 `MAGPIE_ADDR` 或既有自定义端口时，以 `magpie status`、配置与当前 help 为准，同步 Codex 路由和网关启动环境。不要再启动默认端口的第二个网关。
- 随包安装器的 `xcmc` 固定探测 `127.0.0.1:3425`，30 次短等待后仍会启动桥接，不能证明网关健康。自定义地址环境优先用现有服务入口确保网关，再用 `magpie-codex`；需要相同的一条命令入口时，只调整其受管 alias 块以检查实际地址并验证，不覆盖 `mc`。
- 验证自定义地址时使用实际支持的 `magpie status --json --addr <host:port>`、`magpie healthcheck --addr <host:port>`。没有独立 restart 的裸进程重载方式见 [recovery.md](recovery.md)。

## 来源

- [Magpie 官方 llms.txt](https://usemagpie.ai/llms.txt)：安装与文档入口。
- [Codex 模型接入](https://usemagpie.ai/docs/codex-models)：配置模式、模型目录与重启要求。
- [Magpie 起步](https://usemagpie.ai/docs/start)、[官方发布](https://github.com/yetone/magpie-releases/releases/latest)。
- 目标机 CLI：`magpie provider`、`magpie plugin --help`、`magpie codex --help`、`magpie model --help`、`magpie settings list --json`。文件里存在的内部字段不保证可通过 `settings set` 修改。
