import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { scanAll, formatScanReport } from "../src/scanners/index.mjs";

function makeTempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "ag-migrator-scan-"));
}

test("scanAll discovers Claude, Codex, Cursor, Gemini configs and skips Codex internal node_repl", async () => {
  const home = makeTempHome();
  const ws = path.join(home, "workspace");
  try {
    // Claude MCP + Skill + Command + Agent + Rule + Plan + Session
    fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify({
      mcpServers: {
        linear: { url: "https://mcp.linear.app/mcp", headers: { Authorization: "Bearer secret123" } }
      }
    }));
    fs.mkdirSync(path.join(home, ".claude", "skills", "custom-skill"), { recursive: true });
    fs.writeFileSync(path.join(home, ".claude", "skills", "custom-skill", "SKILL.md"), "---\nname: custom-skill\ndescription: Custom\n---\nHello\n");
    fs.mkdirSync(path.join(home, ".claude", "commands"), { recursive: true });
    fs.writeFileSync(path.join(home, ".claude", "commands", "review.md"), "---\ndescription: Review code\n---\nCheck $ARGUMENTS\n");
    fs.mkdirSync(path.join(home, ".claude", "agents"), { recursive: true });
    fs.writeFileSync(path.join(home, ".claude", "agents", "helper.md"), "---\nname: helper\ndescription: Helper agent\ntools: Read, Bash\n---\nHelp\n");
    fs.mkdirSync(path.join(home, ".claude", "plans"), { recursive: true });
    fs.writeFileSync(path.join(home, ".claude", "plans", "plan-1.md"), "# Plan One\nDetails\n");

    // Codex config.toml (with internal node_repl + user server) + AGENTS.md
    fs.mkdirSync(path.join(home, ".codex"), { recursive: true });
    fs.writeFileSync(path.join(home, ".codex", "config.toml"), `
[mcp_servers.node_repl]
command = 'C:\\Users\\Demo\\cua_node\\node_repl.exe'

[mcp_servers.context7]
command = "npx"
args = ["-y", "@upstash/context7-mcp"]
`);
    fs.writeFileSync(path.join(home, ".codex", "AGENTS.md"), "# Codex Rules\nKeep edits minimal.\n");

    // Gemini CLI command
    fs.mkdirSync(path.join(home, ".gemini", "commands", "git"), { recursive: true });
    fs.writeFileSync(path.join(home, ".gemini", "commands", "git", "commit.toml"), 'description = "Draft commit"\nprompt = "Commit {{args}}"');

    // Workspace Cursor rule
    fs.mkdirSync(path.join(ws, ".cursor", "rules"), { recursive: true });
    fs.writeFileSync(path.join(ws, ".cursor", "rules", "ts.mdc"), "---\nglobs: src/**/*.{ts,tsx}\n---\nUse strict types.\n");

    const res = await scanAll({ homeDir: home, workspaceDir: ws });
    assert.equal(res.mcp.servers.length, 2);
    assert.equal(res.skipped.some(s => s.name === "node_repl"), true);
    assert.equal(res.skills.length, 1);
    assert.equal(res.commands.length, 2);
    assert.equal(res.agents.length, 1);
    assert.equal(res.rules.length, 2);
    assert.equal(res.conversations.claude.plans.length, 1);

    const report = formatScanReport(res);
    assert.equal(report.includes("secret123"), false);
    assert.match(report, /linear/);
    assert.match(report, /context7/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
