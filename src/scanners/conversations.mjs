import fs from "fs";
import path from "path";
import { exists, getHomeDir, isDir, lsEntries, readTextSafe, walkFiles } from "../core/utils.mjs";

function peekClaudeSession(filePath) {
  let cwd = null;
  let customTitle = null;
  let firstUser = null;
  let timestamp = null;
  try {
    const stat = fs.statSync(filePath);
    const fd = fs.openSync(filePath, "r");
    const headLen = Math.min(32768, stat.size);
    const headBuf = Buffer.alloc(headLen);
    fs.readSync(fd, headBuf, 0, headLen, 0);
    // Also peek tail for custom-title if file > headLen
    let tailText = "";
    if (stat.size > headLen) {
      const tailLen = Math.min(16384, stat.size - headLen);
      const tailBuf = Buffer.alloc(tailLen);
      fs.readSync(fd, tailBuf, 0, tailLen, stat.size - tailLen);
      tailText = tailBuf.toString("utf8");
    }
    fs.closeSync(fd);

    for (const line of (headBuf.toString("utf8") + "\n" + tailText).split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const j = JSON.parse(line);
        if (!cwd && j.cwd) cwd = j.cwd;
        if (!timestamp && j.timestamp) timestamp = j.timestamp;
        if (j.type === "custom-title" && j.customTitle) customTitle = j.customTitle;
        if (!firstUser && j.type === "user" && j.message?.content) {
          const c = typeof j.message.content === "string"
            ? j.message.content
            : Array.isArray(j.message.content)
              ? j.message.content.filter(p => p.type === "text").map(p => p.text).join(" ")
              : "";
          const clean = c.replace(/\s+/g, " ").trim();
          if (clean) firstUser = clean.slice(0, 120);
        }
      } catch {}
    }
  } catch {}
  return { cwd, customTitle, firstUser, timestamp };
}

function peekCodexSession(filePath) {
  let id = null;
  let cwd = null;
  let timestamp = null;
  let firstUser = null;
  let modelProvider = null;
  try {
    const stat = fs.statSync(filePath);
    const fd = fs.openSync(filePath, "r");
    const headBuf = Buffer.alloc(Math.min(65536, stat.size));
    fs.readSync(fd, headBuf, 0, headBuf.length, 0);
    fs.closeSync(fd);
    for (const line of headBuf.toString("utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const j = JSON.parse(line);
        if (!timestamp && j.timestamp) timestamp = j.timestamp;
        if (j.type === "session_meta" && j.payload) {
          id = j.payload.id || j.payload.session_id || id;
          cwd = j.payload.cwd || cwd;
          modelProvider = j.payload.model_provider || modelProvider;
        }
        if (!firstUser && j.type === "response_item" && j.payload?.type === "message" && j.payload?.role === "user") {
          const parts = Array.isArray(j.payload.content) ? j.payload.content : [];
          const txt = parts.map(p => p.text || "").join(" ").replace(/\s+/g, " ").trim();
          if (txt && !txt.startsWith("<environment_context>")) firstUser = txt.slice(0, 120);
        }
      } catch {}
    }
  } catch {}
  return { id, cwd, timestamp, firstUser, modelProvider };
}

export async function scanConversations({ homeDir = getHomeDir() } = {}) {
  const result = {
    claude: { sessions: [], plans: [], historyCount: 0, totalBytes: 0 },
    codex: { sessions: [], archivedSessions: [], indexCount: 0, sqliteThreadsCount: 0, memoriesCount: 0, totalBytes: 0 },
    antigravity: { conversations: [], totalBytes: 0 }
  };

  // 1. Claude Code sessions + history + plans
  const claudeProjDir = path.join(homeDir, ".claude", "projects");
  if (exists(claudeProjDir)) {
    for (const proj of lsEntries(claudeProjDir)) {
      if (!proj.isDirectory()) continue;
      const dp = path.join(claudeProjDir, proj.name);
      for (const f of walkFiles(dp, n => n.endsWith(".jsonl"), 2)) {
        const meta = peekClaudeSession(f.path);
        result.claude.totalBytes += f.size;
        result.claude.sessions.push({
          source: "claude",
          id: path.basename(f.path, ".jsonl"),
          projectFolder: proj.name,
          cwd: meta.cwd,
          title: meta.customTitle || meta.firstUser || path.basename(f.path, ".jsonl"),
          timestamp: meta.timestamp || new Date(f.mtimeMs).toISOString(),
          bytes: f.size,
          filePath: f.path
        });
      }
    }
  }
  const claudeHistory = readTextSafe(path.join(homeDir, ".claude", "history.jsonl"));
  if (claudeHistory) {
    result.claude.historyCount = claudeHistory.split(/\r?\n/).filter(Boolean).length;
  }
  const claudePlansDir = path.join(homeDir, ".claude", "plans");
  for (const f of walkFiles(claudePlansDir, n => n.endsWith(".md"), 2)) {
    const txt = readTextSafe(f.path) || "";
    const firstHeading = txt.split(/\r?\n/).find(l => l.trim()) || path.basename(f.path);
    result.claude.plans.push({
      fileName: path.basename(f.path),
      title: firstHeading.replace(/^#+\s*/, "").trim(),
      bytes: f.size,
      filePath: f.path
    });
  }

  // 2. Codex sessions + session_index + sqlite threads/memories
  const codexIndexRaw = readTextSafe(path.join(homeDir, ".codex", "session_index.jsonl"));
  const codexTitleMap = new Map();
  if (codexIndexRaw) {
    const lines = codexIndexRaw.split(/\r?\n/).filter(Boolean);
    result.codex.indexCount = lines.length;
    for (const l of lines) {
      try {
        const j = JSON.parse(l);
        if (j.id && j.thread_name) codexTitleMap.set(j.id, { title: j.thread_name, updatedAt: j.updated_at });
      } catch {}
    }
  }

  for (const [bucket, dir] of [
    ["sessions", path.join(homeDir, ".codex", "sessions")],
    ["archivedSessions", path.join(homeDir, ".codex", "archived_sessions")]
  ]) {
    for (const f of walkFiles(dir, n => n.endsWith(".jsonl"), 6)) {
      const meta = peekCodexSession(f.path);
      const indexed = meta.id ? codexTitleMap.get(meta.id) : null;
      result.codex.totalBytes += f.size;
      result.codex[bucket].push({
        source: "codex",
        archived: bucket === "archivedSessions",
        id: meta.id || path.basename(f.path, ".jsonl"),
        cwd: meta.cwd,
        title: indexed?.title || meta.firstUser || path.basename(f.path, ".jsonl"),
        timestamp: indexed?.updatedAt || meta.timestamp || new Date(f.mtimeMs).toISOString(),
        bytes: f.size,
        filePath: f.path
      });
    }
  }

  // Optional node:sqlite read for Codex metadata counts (Node >= 22.13)
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const statePath = path.join(homeDir, ".codex", "state_5.sqlite");
    if (exists(statePath)) {
      const db = new DatabaseSync(statePath, { readOnly: true });
      const row = db.prepare("SELECT COUNT(*) as c FROM threads").get();
      result.codex.sqliteThreadsCount = row?.c || 0;
      db.close();
    }
    const memPath = path.join(homeDir, ".codex", "memories_1.sqlite");
    if (exists(memPath)) {
      const mdb = new DatabaseSync(memPath, { readOnly: true });
      const row = mdb.prepare("SELECT COUNT(*) as c FROM stage1_outputs").get();
      result.codex.memoriesCount = row?.c || 0;
      mdb.close();
    }
  } catch {
    // Older Node (< 22.13) gracefully skips sqlite metadata
  }

  // 3. Antigravity conversations (~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript.jsonl)
  const agBrainDir = path.join(homeDir, ".gemini", "antigravity", "brain");
  if (exists(agBrainDir)) {
    for (const e of lsEntries(agBrainDir)) {
      if (!e.isDirectory() || e.name.startsWith(".")) continue;
      const convDir = path.join(agBrainDir, e.name);
      const transcript = path.join(convDir, ".system_generated", "logs", "transcript.jsonl");
      const artifacts = lsEntries(convDir)
        .filter(x => x.isFile() && x.name.endsWith(".md"))
        .map(x => path.join(convDir, x.name));
      if (exists(transcript) || artifacts.length > 0) {
        let size = 0;
        let mtimeMs = 0;
        if (exists(transcript)) {
          const st = fs.statSync(transcript);
          size += st.size;
          mtimeMs = st.mtimeMs;
        }
        result.antigravity.totalBytes += size;
        result.antigravity.conversations.push({
          source: "antigravity",
          id: e.name,
          transcriptPath: exists(transcript) ? transcript : null,
          artifacts,
          bytes: size,
          timestamp: mtimeMs ? new Date(mtimeMs).toISOString() : null
        });
      }
    }
  }

  return result;
}
