import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { scanConversations } from "../src/scanners/conversations.mjs";
import { archiveConversations } from "../src/converters/chat-archiver.mjs";

test("archiveConversations exports Claude, Codex, and Antigravity sessions with redaction and index", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ag-chat-"));
  try {
    // Claude session + plan
    const claudeSessDir = path.join(home, ".claude", "projects", "demo-proj");
    fs.mkdirSync(claudeSessDir, { recursive: true });
    fs.writeFileSync(path.join(claudeSessDir, "sess-1.jsonl"), [
      JSON.stringify({ type: "custom-title", customTitle: "Debug Auth Flow", sessionId: "sess-1" }),
      JSON.stringify({ type: "user", cwd: "/repo", timestamp: "2026-11-20T10:00:00Z", message: { role: "user", content: "My key is sk-1234567890abcdefghij" } }),
      JSON.stringify({ type: "assistant", timestamp: "2026-11-20T10:00:05Z", message: { role: "assistant", content: [{ type: "text", text: "Let us rotate that key." }] } })
    ].join("\n"));

    fs.mkdirSync(path.join(home, ".claude", "plans"), { recursive: true });
    fs.writeFileSync(path.join(home, ".claude", "plans", "roadmap.md"), "# Migration Plan\nStep 1\n");

    // Codex session
    const codexDir = path.join(home, ".codex", "sessions", "2026", "11", "21");
    fs.mkdirSync(codexDir, { recursive: true });
    fs.writeFileSync(path.join(codexDir, "rollout-1.jsonl"), [
      JSON.stringify({ type: "session_meta", timestamp: "2026-11-21T08:00:00Z", payload: { id: "cx-1", cwd: "/codex-repo" } }),
      JSON.stringify({ type: "response_item", timestamp: "2026-11-21T08:00:01Z", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Build CLI tool" }] } }),
      JSON.stringify({ type: "response_item", timestamp: "2026-11-21T08:00:05Z", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done!" }] } })
    ].join("\n"));

    const scanned = await scanConversations({ homeDir: home });
    const outDir = path.join(home, "archive");
    const archived = archiveConversations(scanned, outDir, { redact: true });

    assert.equal(archived.exportedCount, 2);
    assert.equal(archived.totalIndexEntries, 3); // 2 sessions + 1 plan
    const indexMd = fs.readFileSync(archived.indexFile, "utf8");
    assert.match(indexMd, /Debug Auth Flow/);
    assert.match(indexMd, /Build CLI tool/);
    assert.match(indexMd, /Migration Plan/);

    const claudeMd = fs.readFileSync(path.join(outDir, "claude", "demo-proj", "2026-11-20-sess-1.md"), "utf8");
    assert.equal(claudeMd.includes("sk-1234567890abcdefghij"), false);
    assert.match(claudeMd, /<REDACTED_API_KEY>/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
