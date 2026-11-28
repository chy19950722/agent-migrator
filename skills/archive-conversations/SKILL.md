---
name: archive-conversations
description: Use when the user asks to export, back up, index, or search historical conversations, transcripts, or plan files from Claude Code, Codex, or Antigravity.
---

# Archive Conversations

Export raw `.jsonl` session transcripts and saved plan documents into clean Markdown files with a searchable `CONVERSATION_INDEX.md`, stored separately from active plugin rules so they never bloat context windows.

## Steps

1. Inspect available conversations read-only first:
   ```bash
   node "<plugin-root>/bin/agent-migrator.mjs" scan
   ```
2. Ask the user where to write the backup (default: `~/agent-conversations-backup`) and whether to redact common API key / Bearer token patterns (`--redact`).
3. Run the archiver:
   ```bash
   node "<plugin-root>/bin/agent-migrator.mjs" archive-chats --out "<backup-dir>" --redact
   ```
   Optional filters: `--sources claude,codex`, `--limit <N>`.
4. Report the number of exported transcripts and provide a clickable link to `<backup-dir>/CONVERSATION_INDEX.md`.
