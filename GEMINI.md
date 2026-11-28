# Agent Migrator (Gemini CLI / Antigravity)

Use the `migrate-everything` skill when migrating MCP servers, skills, commands, subagents, and rules across AI coding harnesses, and `archive-conversations` when exporting or indexing past chat sessions.

Safety rules:
- Run `scan` read-only first and present a clear summary before writing any files.
- Never echo tokens, API keys, passwords, or Authorization header values.
- Never overwrite existing user plugins or modify source agent files.
- Store exported conversations in a standalone archive folder rather than inside active `rules/`.
