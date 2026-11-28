# Agent Migrator

**Universal, zero-dependency, cross-harness AI configuration & conversation migrator** · [中文文档](README.md)

Scan, deduplicate, convert, merge, and back up MCP servers, skills, slash commands, subagents, instruction rules, and conversation transcripts across **Antigravity**, **Claude Code**, **Codex**, **Cursor**, **Gemini CLI**, and **OpenCode**.

## Quick Install (Node.js >= 18.18.0, Zero Dependencies)

Replace `<YOUR_GITHUB_USER>` with the repository owner:

### Option 1: Clone & One-Click Install
```bash
git clone https://github.com/<YOUR_GITHUB_USER>/agent-migrator.git
cd agent-migrator
node install.mjs
```
Or run `./install.ps1` (Windows) / `./install.sh` (macOS/Linux).

### Option 2: Remote One-Liner
- **Windows PowerShell**:
  ```powershell
  $env:AGENT_MIGRATOR_REPO="https://github.com/<YOUR_GITHUB_USER>/agent-migrator.git"; irm "https://raw.githubusercontent.com/<YOUR_GITHUB_USER>/agent-migrator/main/install.ps1" | iex
  ```
- **macOS / Linux**:
  ```bash
  AGENT_MIGRATOR_REPO="https://github.com/<YOUR_GITHUB_USER>/agent-migrator.git" bash -c "$(curl -fsSL https://raw.githubusercontent.com/<YOUR_GITHUB_USER>/agent-migrator/main/install.sh)"
  ```
- **Via `npx`**:
  ```bash
  npx github:<YOUR_GITHUB_USER>/agent-migrator install --target auto
  ```

### Option 3: Native Harness Install
- **Antigravity**: `node bin/agent-migrator.mjs install --target antigravity` (or clone into `~/.gemini/config/plugins/agent-migrator`).
- **Claude Code**: `/plugin marketplace add <YOUR_GITHUB_USER>/agent-migrator` then `/plugin install agent-migrator@agent-migrator`.
- **Codex / Cursor / Gemini CLI / OpenCode**: `node bin/agent-migrator.mjs install --target all` (or pick `codex`, `cursor`, `gemini`, `shared-agents`).

## CLI Usage

```bash
# Read-only scan across all detected harnesses (secrets redacted in output)
node bin/agent-migrator.mjs scan

# Dry-run migration preview
node bin/agent-migrator.mjs migrate --dry-run

# Build a universal multi-harness plugin bundle + Markdown conversation archive
node bin/agent-migrator.mjs migrate --name my-migrated-bundle --format universal --with-chats --redact

# Archive conversations & plans only
node bin/agent-migrator.mjs archive-chats --out ~/agent-conversations-backup --redact

# Uninstall cleanly
node bin/agent-migrator.mjs uninstall
```

## License

MIT
