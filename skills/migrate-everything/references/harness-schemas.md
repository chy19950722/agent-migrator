# Cross-Harness Schema Reference

## Configuration Discovery Roots

| Harness | MCP Config | Skills / Commands | Subagents | Rules / Instructions | Conversations / Plans |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Claude Code** | `~/.claude.json`, `<ws>/.mcp.json` | `~/.claude/skills/*/SKILL.md`, `~/.claude/commands/**/*.md` | `~/.claude/agents/*.md` | `~/.claude/CLAUDE.md`, `~/.claude/rules/**/*.md`, `<ws>/CLAUDE.md` | `~/.claude/projects/*/*.jsonl`, `history.jsonl`, `~/.claude/plans/*.md` |
| **Codex** | `~/.codex/config.toml` (`[mcp_servers.*]`) | `~/.codex/skills/*/SKILL.md`, `~/.codex/prompts/**/*.md` | `~/.codex/agents/*` | `~/.codex/AGENTS.md`, `~/.codex/rules/*`, `<ws>/AGENTS.md` | `~/.codex/sessions/**/*.jsonl`, `archived_sessions/`, `session_index.jsonl`, `state_5.sqlite` |
| **Cursor** | `~/.cursor/mcp.json`, `<ws>/.cursor/mcp.json` | `~/.cursor/skills/*/SKILL.md` | — | `<ws>/.cursor/rules/*.mdc` | — |
| **Gemini CLI** | `~/.gemini/settings.json` | `~/.gemini/commands/**/*.toml` | — | `~/.gemini/GEMINI.md` | — |
| **Antigravity** | `~/.gemini/config/mcp_config.json`, `plugins/*/mcp_config.json` | `~/.gemini/config/skills/*/SKILL.md`, `plugins/*/skills/` | `~/.gemini/config/agents/*.md`, `plugins/*/agents/` | `plugins/*/rules/*.md`, `AGENTS.md` | `~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl` |

## Conversion Rules

- **MCP Servers**: Allowed keys in Antigravity `mcp_config.json` are `command`, `args`, `env`, `cwd`, `url`, `headers`, `disabled`, `variables`. Drop `type`, `timeout`, `trust`, `alwaysAllow`. Normalize `$VAR`, `${env:VAR}`, `${VAR:-default}`, Codex `env_http_headers`, and `bearer_token_env_var` into `${VAR}` with entries in `variables`. Legacy SSE endpoints require `npx -y mcp-remote <url>` (`--bridge-sse`).
- **Skills & Commands**: `SKILL.md` frontmatter `name` must match the folder name and have a non-empty `description`. Slash commands and prompts map to `skills/<name>/SKILL.md`, replacing `$ARGUMENTS`, `$1`, and `{{args}}`.
- **Subagents**: Map `Read`/`Glob`/`Grep` -> `read_file`, `Edit`/`MultiEdit` -> `edit_file`, `Write` -> `write_file`, `Bash` -> `run_command` + `manage_task`, `WebSearch`/`WebFetch` -> `search_web`. Drop `model` and `color`; set `subagent: true`, `mainAgent: false`.
- **Rules**: Prefix Antigravity rule files with `trigger: always_on` (or map Cursor `.mdc` `alwaysApply` / `globs` / `description` triggers). Keep every rule file at or below 24,000 bytes.
