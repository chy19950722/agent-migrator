import fs from "fs";
import path from "path";
import { ensureDir, formatBytes, readTextSafe, slugifyKebab, writeJsonPretty, writeTextAtomic } from "../core/utils.mjs";

function maybeRedactSecrets(text, enabled) {
  if (!enabled || !text) return text;
  return text
    .replace(/\b(sk-[A-Za-z0-9_-]{16,})\b/g, "<REDACTED_API_KEY>")
    .replace(/\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "<REDACTED_GITHUB_TOKEN>")
    .replace(/\b(AIza[0-9A-Za-z_-]{25,})\b/g, "<REDACTED_GOOGLE_KEY>")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{16,}/gi, "$1<REDACTED_TOKEN>");
}

function parseClaudeSessionMessages(filePath) {
  const raw = readTextSafe(filePath);
  if (!raw) return { title: null, cwd: null, messages: [] };
  let title = null;
  let cwd = null;
  const messages = [];

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      continue;
    }
    if (!cwd && j.cwd) cwd = j.cwd;
    if (j.type === "custom-title" && j.customTitle) title = j.customTitle;

    if (j.type === "user" && j.message) {
      const content = j.message.content;
      const parts = [];
      if (typeof content === "string") {
        parts.push(content);
      } else if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === "text" && block.text) parts.push(block.text);
          else if (block.type === "tool_result") parts.push(`[Tool Result: ${block.tool_use_id || "tool"}]`);
        }
      }
      const text = parts.join("\n").trim();
      if (text) messages.push({ role: "User", timestamp: j.timestamp || "", text });
    } else if (j.type === "assistant" && j.message) {
      const content = j.message.content;
      const parts = [];
      if (typeof content === "string") {
        parts.push(content);
      } else if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === "text" && block.text) parts.push(block.text);
          else if (block.type === "tool_use") parts.push(`[Tool Call: ${block.name}]`);
        }
      }
      const text = parts.join("\n").trim();
      if (text) messages.push({ role: "Assistant", timestamp: j.timestamp || "", text });
    }
  }
  return { title, cwd, messages };
}

function parseCodexSessionMessages(filePath) {
  const raw = readTextSafe(filePath);
  if (!raw) return { cwd: null, messages: [] };
  let cwd = null;
  const messages = [];

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      continue;
    }
    if (j.type === "session_meta" && j.payload?.cwd) cwd = j.payload.cwd;
    if (j.type === "response_item" && j.payload?.type === "message") {
      const role = j.payload.role;
      if (role !== "user" && role !== "assistant") continue;
      const parts = Array.isArray(j.payload.content) ? j.payload.content : [];
      const text = parts
        .map(p => p.text || "")
        .join("\n")
        .trim();
      if (!text || text.startsWith("<environment_context>") || text.startsWith("<permissions instructions>")) continue;
      messages.push({
        role: role === "user" ? "User" : "Assistant",
        timestamp: j.timestamp || "",
        text
      });
    }
  }
  return { cwd, messages };
}

function parseAntigravityMessages(transcriptPath) {
  const raw = readTextSafe(transcriptPath);
  if (!raw) return [];
  const messages = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line);
      const role = j.role || j.type;
      const text = typeof j.content === "string"
        ? j.content
        : typeof j.text === "string"
          ? j.text
          : Array.isArray(j.parts)
            ? j.parts.map(p => p.text || "").join("\n")
            : "";
      if (text && (role === "user" || role === "model" || role === "assistant")) {
        messages.push({
          role: role === "user" ? "User" : "Assistant",
          timestamp: j.timestamp || "",
          text: text.trim()
        });
      }
    } catch {}
  }
  return messages;
}

function renderTranscriptMarkdown({ source, id, title, cwd, timestamp, messages }, redact) {
  const lines = [
    `# ${title || id}`,
    "",
    `- **Source**: \`${source}\``,
    `- **Session ID**: \`${id}\``,
    cwd ? `- **Workspace**: \`${cwd}\`` : null,
    timestamp ? `- **Date**: ${timestamp}` : null,
    `- **Messages**: ${messages.length}`,
    "",
    "---",
    ""
  ].filter(v => v !== null);

  for (const msg of messages) {
    const ts = msg.timestamp ? ` (${msg.timestamp})` : "";
    lines.push(`## ${msg.role}${ts}`, "", maybeRedactSecrets(msg.text, redact), "");
  }
  return lines.join("\n");
}

export function archiveConversations(conversations, outputDir, { redact = false, limit = null } = {}) {
  ensureDir(outputDir);
  const indexRows = [];
  let exportedCount = 0;

  const take = list => (limit && limit > 0 ? list.slice(0, limit) : list);

  // 1. Claude sessions & plans
  for (const s of take(conversations?.claude?.sessions || [])) {
    const parsed = parseClaudeSessionMessages(s.filePath);
    if (parsed.messages.length === 0) continue;
    const datePrefix = String(s.timestamp || "").slice(0, 10) || "undated";
    const projSlug = slugifyKebab(s.projectFolder || "default", "default");
    const relFile = path.join("claude", projSlug, `${datePrefix}-${slugifyKebab(s.id)}.md`).replace(/\\/g, "/");
    const md = renderTranscriptMarkdown(
      {
        source: "claude-code",
        id: s.id,
        title: parsed.title || s.title,
        cwd: parsed.cwd || s.cwd,
        timestamp: s.timestamp,
        messages: parsed.messages
      },
      redact
    );
    writeTextAtomic(path.join(outputDir, relFile), md);
    indexRows.push({
      date: datePrefix,
      source: "claude-code",
      title: parsed.title || s.title || s.id,
      cwd: parsed.cwd || s.cwd || "-",
      messages: parsed.messages.length,
      file: relFile
    });
    exportedCount++;
  }

  for (const plan of conversations?.claude?.plans || []) {
    const txt = readTextSafe(plan.filePath);
    if (!txt) continue;
    const relFile = path.join("claude", "plans", plan.fileName).replace(/\\/g, "/");
    writeTextAtomic(path.join(outputDir, relFile), maybeRedactSecrets(txt, redact));
    indexRows.push({
      date: "-",
      source: "claude-plan",
      title: plan.title || plan.fileName,
      cwd: "-",
      messages: "-",
      file: relFile
    });
  }

  // 2. Codex sessions
  const allCodex = [...(conversations?.codex?.sessions || []), ...(conversations?.codex?.archivedSessions || [])];
  for (const s of take(allCodex)) {
    const parsed = parseCodexSessionMessages(s.filePath);
    if (parsed.messages.length === 0) continue;
    const datePrefix = String(s.timestamp || "").slice(0, 10) || "undated";
    const relFile = path.join("codex", `${datePrefix}-${slugifyKebab(s.id)}.md`).replace(/\\/g, "/");
    const md = renderTranscriptMarkdown(
      {
        source: s.archived ? "codex-archived" : "codex",
        id: s.id,
        title: s.title,
        cwd: parsed.cwd || s.cwd,
        timestamp: s.timestamp,
        messages: parsed.messages
      },
      redact
    );
    writeTextAtomic(path.join(outputDir, relFile), md);
    indexRows.push({
      date: datePrefix,
      source: "codex",
      title: s.title || s.id,
      cwd: parsed.cwd || s.cwd || "-",
      messages: parsed.messages.length,
      file: relFile
    });
    exportedCount++;
  }

  // 3. Antigravity conversations
  for (const c of take(conversations?.antigravity?.conversations || [])) {
    const messages = c.transcriptPath ? parseAntigravityMessages(c.transcriptPath) : [];
    const artifactCopies = [];
    for (const art of c.artifacts || []) {
      const txt = readTextSafe(art);
      if (!txt) continue;
      const artRel = path.join("antigravity", slugifyKebab(c.id), path.basename(art)).replace(/\\/g, "/");
      writeTextAtomic(path.join(outputDir, artRel), maybeRedactSecrets(txt, redact));
      artifactCopies.push(artRel);
    }
    if (messages.length > 0) {
      const datePrefix = String(c.timestamp || "").slice(0, 10) || "undated";
      const relFile = path.join("antigravity", slugifyKebab(c.id), "transcript.md").replace(/\\/g, "/");
      const md = renderTranscriptMarkdown(
        {
          source: "antigravity",
          id: c.id,
          title: c.id,
          cwd: "-",
          timestamp: c.timestamp,
          messages
        },
        redact
      );
      writeTextAtomic(path.join(outputDir, relFile), md);
      indexRows.push({
        date: datePrefix,
        source: "antigravity",
        title: c.id,
        cwd: "-",
        messages: messages.length,
        file: relFile
      });
      exportedCount++;
    } else if (artifactCopies.length > 0) {
      indexRows.push({
        date: String(c.timestamp || "").slice(0, 10) || "-",
        source: "antigravity-artifacts",
        title: c.id,
        cwd: "-",
        messages: "-",
        file: artifactCopies[0]
      });
    }
  }

  indexRows.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const indexMd = [
    "# Conversation & Plan Archive Index",
    "",
    `Generated: ${new Date().toISOString()} | Total entries: ${indexRows.length} | Exported transcripts: ${exportedCount}`,
    "",
    "| Date | Source | Title | Workspace | Messages | File |",
    "| :--- | :--- | :--- | :--- | ---: | :--- |",
    ...indexRows.map(r => {
      const safeTitle = String(r.title || "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").slice(0, 80);
      const safeCwd = String(r.cwd || "-").replace(/\|/g, "\\|");
      return `| ${r.date} | ${r.source} | ${safeTitle} | \`${safeCwd}\` | ${r.messages} | [${path.basename(r.file)}](${r.file}) |`;
    }),
    ""
  ].join("\n");

  writeTextAtomic(path.join(outputDir, "CONVERSATION_INDEX.md"), indexMd);
  writeJsonPretty(path.join(outputDir, "archive-manifest.json"), {
    generatedAt: new Date().toISOString(),
    exportedCount,
    entries: indexRows
  });

  return {
    outputDir,
    exportedCount,
    totalIndexEntries: indexRows.length,
    indexFile: path.join(outputDir, "CONVERSATION_INDEX.md")
  };
}
