# Agent Migrator

When the user asks to migrate, audit, back up, merge, or export AI harness configurations (MCP servers, skills, slash commands, subagents, rules) or historical conversations/plans across Claude Code, Codex, Cursor, Gemini CLI, Antigravity, or OpenCode:

1. **Always scan read-only first** (`node <plugin-root>/bin/agent-migrator.mjs scan --json`). Never read raw secret values into chat; display only key names.
2. **Confirm before writing** to live user config directories or modifying existing setups. Never delete or mutate source files from other harnesses.
3. **Keep raw conversations out of active runtime rules/skills**: archive transcripts into a separate backup directory as Markdown + a lightweight `CONVERSATION_INDEX.md` so context windows stay fast.
4. Use the `migrate-everything` skill for full migrations and `archive-conversations` for chat backups and plan extraction.
