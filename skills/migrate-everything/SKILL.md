---
name: migrate-everything
description: Use when the user wants to scan, consolidate, back up, or migrate existing MCP servers, skills, slash commands, subagents, rules, or conversation histories across Antigravity, Claude Code, Codex, Cursor, Gemini CLI, and OpenCode.
---

# Migrate Everything

Safely discover, deduplicate, convert, and bundle configurations and conversation archives across AI coding harnesses without modifying original source files.

## Rules

1. **Always scan read-only first** (`scan --json`). Never print literal secrets, API keys, tokens, or `Authorization` values in chat; refer to them by key name only.
2. **Confirm before writing** to live user directories. Present grouped counts, skipped duplicates/incompatible items, and the proposed target plugin name first.
3. **Never embed raw conversations into active `rules/` or `skills/`**. Archive transcripts to a standalone backup folder with `CONVERSATION_INDEX.md`.
4. **Never mutate or delete source agent configs** (`~/.claude`, `~/.codex`, `~/.cursor`, etc.).

## Workflow

### Step 1: Read-Only Discovery

Locate `bin/agent-migrator.mjs` inside this plugin's directory and run:

```bash
node "<plugin-root>/bin/agent-migrator.mjs" scan
```

Pass `--workspace "<path>"` only if the user currently has an active workspace open and wants project-scoped `.mcp.json` or `.cursor/rules/` included.

### Step 2: Present Plan & Confirm

Summarize findings grouped by source (Claude Code, Codex, Cursor, Gemini CLI, Antigravity):
- Migrated items: unique skills, slash commands converted to skills, subagents, rules, and compatible MCP servers.
- Skipped items and why: identical skills already present in Antigravity, Codex `.system` built-ins, Codex internal `node_repl` pipe MCP, legacy SSE MCPs (unless bridged via `mcp-remote`), third-party marketplace plugins, and raw conversation transcripts (unless exported to an external backup directory).
- Ask the user for:
  1. Items to keep or exclude (and whether to export conversations to a separate backup directory).
  2. Target plugin name (default `migrated-settings`; pick another if that folder already exists).
  3. Target format (`universal` for all-harness manifests or `antigravity`).

### Step 3: Execute Migration

```bash
node "<plugin-root>/bin/agent-migrator.mjs" migrate --name "<plugin-name>" --format universal --with-chats
```

Useful flags: `--dry-run`, `--sources claude,codex`, `--bridge-sse`, `--redact`, `--chats-out "<dir>"`, `--out "<dir>"`. For full schema mappings, read [harness-schemas.md](./references/harness-schemas.md).

### Step 4: Verify & Hand Back

1. Confirm `plugin.json` and `mcp_config.json` (if present) are valid JSON.
2. Report migrated counts, skipped items, backup location (if exported), and any `${VAR}` placeholders declared in `mcp_config.json` that the user must fill in on the plugin settings page.
3. Provide the Antigravity link `[<plugin-name>](customization://<plugin-name>)` so the user can review or toggle it immediately.
