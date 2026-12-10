# XC CX Skill

这个仓库提供 Magpie 网关与 Xingchi Compact（`xingchi-compact`）配置 skill。它指导 AI Agent 检查环境、安装或迁移插件、配置 Codex 路由，并分层验证“100 轮上限 + `/compact`”后的原生压缩和自动继续。

## 内容

- `SKILL.md`：Agent 的主流程和约束。
- `references/`：Magpie provider、网关、迁移、故障诊断及历史经验。
- `scripts/probe.mjs`：只读环境、插件和服务健康探测。
- `assets/xingchi-compact.tar.gz`：可部署插件与隔离测试源码。
- `xc-cx-skill.zip`：完整 skill 的独立压缩包，可从 GitHub 页面下载。

压缩包包含完整插件源码与测试；SHA-256 校验值在 `assets/xingchi-compact.sha256`。包中不包含个人 API key、登录凭据或原始对话。首次部署仍需在目标环境安装 npm 依赖，并准备可用的 Magpie 上游/provider 凭据。

## 安装到 Codex

Linux/macOS 上可将仓库克隆到 Codex skills 目录：

```bash
skill_root="${CODEX_HOME:-$HOME/.codex}/skills"
mkdir -p "$skill_root"
git clone https://github.com/fplj-fplj/xc-cx-skill.git \
  "$skill_root/magpie-codex-setup"
```

如果该目录已经是克隆的 Git 仓库，更新时运行：

```bash
git -C "${CODEX_HOME:-$HOME/.codex}/skills/magpie-codex-setup" pull --ff-only
```

也可以从 GitHub 页面下载 `xc-cx-skill.zip`，解压到 `${CODEX_HOME:-$HOME/.codex}/skills/`。压缩包会生成 `magpie-codex-setup/` 目录。

在 Codex 中开始新对话后，使用 `$magpie-codex-setup` 调用。仓库名是 `xc-cx-skill`，skill 的调用名保持为 `magpie-codex-setup`。

## 交给其他 AI Agent

将 `SKILL.md`、`references/`、`scripts/` 和 `assets/` 一并提供给 Agent，并发送类似提示：

> 阅读 `SKILL.md` 及其中引用的文件，按 skill 配置本机 Magpie 网关与 Xingchi Compact。保留现有 provider、模型、权限和凭据；完成可安全执行的安装与验证，并明确报告需要人工完成的迁移或重启步骤。

不要只发送 `SKILL.md`：插件源码包及引用资料也是完整配置流程的一部分。

## 运行要求

插件支持 Linux，需要 Node.js 24 或更新版本、`npm`、`flock`、Codex CLI 和 Magpie CLI。skill 会先检查目标环境和服务状态；不会把旧版本号、无效 `/compact` 错误或测试通过本身当作线上自动恢复已验证。迁移已有 Codex 会话可能需要先保存真实线程 ID，并在旧会话正常退出后使用 `xcmc resume <thread-id>`。
