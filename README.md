# Agent Migrator

**通用、零依赖、跨平台 AI Harness 配置与对话迁移插件** · [English README](README.en.md)

一次安装，即可帮助任何人**只读扫描、去重转换、跨端合并与离线备份**自己电脑上的历史 AI 编程工具配置与对话记录，支持：
- **Google Antigravity**（`plugin.json` / `.antigravity-plugin/plugin.json`）
- **Claude Code**（`.claude-plugin/plugin.json` + `marketplace.json`）
- **OpenAI Codex**（`.codex-plugin/plugin.json` + `~/.codex/skills`）
- **Cursor**（`.cursor-plugin/plugin.json` + `.cursor/rules/*.mdc`）
- **Gemini CLI**（`gemini-extension.json` + `GEMINI.md`）
- **OpenCode / 通用 Agent**（`AGENTS.md` + `~/.agents/skills/`）

---

## 核心功能

1. **全盘只读安全扫描（`scan`）**
   - 扫描 Claude Code、Claude Desktop、Codex、Cursor、Gemini CLI、Antigravity 与 `~/.agents/skills`。
   - 覆盖 **MCP 服务器**、**Skills**、**斜杠命令 / Prompts**、**子智能体（Subagents）**、**规则文件（`CLAUDE.md` / `AGENTS.md` / `GEMINI.md` / `.cursor/rules/*.mdc`）** 以及 **历史对话与 Plan 方案**。
   - **自动脱敏**：终端展示与 JSON 输出绝不回显 API Key、Token、`Authorization` 明文值；自动标记与目标端 SHA-256 完全一致的重复项及不可跨端使用的内部服务（如 Codex Desktop 内部 `node_repl` 管道）。
2. **跨端无损转换与合并（`migrate`）**
   - 自动转换 MCP 格式（含 Codex TOML `http_headers` / `env_http_headers` / `bearer_token_env_var` → `${VAR}` 变量声明、移除冗余直通环境变量、支持 `--bridge-sse` 自动通过 `mcp-remote` 桥接旧版 SSE）。
   - 自动补全缺失 `SKILL.md` Frontmatter，将斜杠命令与 Gemini `.toml` 命令转为通用 Skill。
   - 自动将 Claude 子智能体工具权限映射到 Antigravity 原生工具集，并在重名时自动加前缀防冲突。
   - 自动将 Cursor `.mdc` 规则的 `alwaysApply` / `globs` / `description` 转为 Antigravity 触发器，超过 24 KB 自动按行切分而不静默截断。
   - 默认生成 **`universal` 全端兼容包**，可备份后直接安装到任意 AI Harness。
3. **历史对话与方案归档（`archive-chats`）**
   - 将 Claude Code（`~/.claude/projects/*/*.jsonl` + `plans/*.md`）、Codex（`sessions/*.jsonl` + `session_index.jsonl`）及 Antigravity（`brain/*/transcript.jsonl` + Artifacts）批量导出为清晰的 **Markdown 对话记录 + `CONVERSATION_INDEX.md` 总索引**。
   - 支持 `--redact` 自动打码常见密钥格式；导出目录与插件 `rules/` 物理隔离，**绝不污染常驻上下文**。

---

## 一键安装方式（Node.js >= 18.18.0，零第三方依赖）

> 请将下方 `<YOUR_GITHUB_USER>` 替换为你的 GitHub 用户名。

### 方式一：本地克隆后一键自动安装到本机所有已装 Harness
```bash
git clone https://github.com/<YOUR_GITHUB_USER>/agent-migrator.git
cd agent-migrator
node install.mjs
```
- Windows PowerShell 一键安装：`./install.ps1`
- macOS / Linux 一键安装：`./install.sh`

### 方式二：一行命令远程一键安装
- **Windows PowerShell**：
  ```powershell
  $env:AGENT_MIGRATOR_REPO="https://github.com/<YOUR_GITHUB_USER>/agent-migrator.git"; irm "https://raw.githubusercontent.com/<YOUR_GITHUB_USER>/agent-migrator/main/install.ps1" | iex
  ```
- **macOS / Linux**：
  ```bash
  AGENT_MIGRATOR_REPO="https://github.com/<YOUR_GITHUB_USER>/agent-migrator.git" bash -c "$(curl -fsSL https://raw.githubusercontent.com/<YOUR_GITHUB_USER>/agent-migrator/main/install.sh)"
  ```
- **直接通过 `npx` 运行（无需手动克隆）**：
  ```bash
  npx github:<YOUR_GITHUB_USER>/agent-migrator install --target auto
  ```

### 方式三：按各 AI 工具原生方式安装
- **Antigravity**：运行 `node bin/agent-migrator.mjs install --target antigravity`（或直接克隆至 `~/.gemini/config/plugins/agent-migrator`）。
- **Claude Code**：在 Claude Code 内执行 `/plugin marketplace add <YOUR_GITHUB_USER>/agent-migrator`，然后执行 `/plugin install agent-migrator@agent-migrator`。
- **Codex / OpenCode / Cursor / Gemini CLI**：运行 `node bin/agent-migrator.mjs install --target codex`（支持 `claude`、`codex`、`cursor`、`gemini`、`shared-agents`、`all`）。

---

## 常用 CLI 命令

```bash
# 1. 只读扫描本机所有 AI 工具配置与历史对话（自动脱敏密钥）
node bin/agent-migrator.mjs scan

# 2. 预览迁移计划（不写入任何文件）
node bin/agent-migrator.mjs migrate --dry-run

# 3. 合并生成全端通用插件 + 同步备份所有对话为 Markdown
node bin/agent-migrator.mjs migrate --name my-migrated-bundle --format universal --with-chats --redact

# 4. 仅导出并索引所有历史对话与计划文档
node bin/agent-migrator.mjs archive-chats --out ~/agent-conversations-backup --redact

# 5. 一键卸载本插件（仅移除本插件安装的文件，不触碰用户原有数据）
node bin/agent-migrator.mjs uninstall
```

---

## 安全与隐私承诺

- 本仓库代码**完全开源且不含任何个人路径、密钥或私有数据**，所有迁移仅在用户本地执行。
- 扫描与迁移过程**绝不修改或删除**任何原始配置与会话文件。
- 建议对外分享备份包前加上 `--redact` 参数。

## License

MIT
