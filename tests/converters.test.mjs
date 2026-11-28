import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { convertMcpServers } from "../src/converters/mcp-converter.mjs";
import { convertSubagents } from "../src/converters/agent-converter.mjs";
import { convertRules } from "../src/converters/rule-converter.mjs";

test("convertMcpServers handles env passthrough, ${VAR} declarations, SSE bridging, and name clashes", () => {
  const home = os.tmpdir();
  const servers = [
    {
      name: "github",
      source: "claude",
      isLegacySse: false,
      raw: {
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-github"],
        cwd: "~/workspace",
        env: { GITHUB_TOKEN: "${GITHUB_TOKEN}", MODE: "${MODE:-read}" },
        type: "stdio"
      },
      redacted: {}
    },
    {
      name: "legacy",
      source: "cursor",
      isLegacySse: true,
      raw: { type: "sse", url: "https://mcp.example.com/sse" },
      redacted: { url: "https://mcp.example.com/sse" }
    },
    {
      name: "api",
      source: "codex",
      isLegacySse: false,
      raw: {
        url: "https://api.example.com/mcp",
        bearer_token_env_var: "API_TOKEN",
        env_http_headers: { "X-Org": "ORG_ID" }
      },
      redacted: {}
    }
  ];

  const out = convertMcpServers(servers, {
    existingAntigravity: ["github"],
    homeDir: home,
    bridgeSse: true
  });

  assert.ok(out.mcpServers["claude-github"]);
  assert.equal(out.mcpServers["claude-github"].type, undefined);
  assert.equal(out.mcpServers["claude-github"].env.GITHUB_TOKEN, undefined);
  assert.equal(out.mcpServers["claude-github"].env.MODE, "${MODE}");
  assert.equal(out.mcpServers["claude-github"].cwd, path.join(home, "workspace"));
  assert.equal(out.mcpServers["claude-github"].variables[0].name, "MODE");

  assert.deepEqual(out.mcpServers.legacy.args, ["-y", "mcp-remote", "https://mcp.example.com/sse"]);
  assert.equal(out.mcpServers.api.headers.Authorization, "Bearer ${API_TOKEN}");
  assert.equal(out.mcpServers.api.headers["X-Org"], "${ORG_ID}");
});

test("convertSubagents maps tools, prefixes clashes, and enforces subagent flags", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ag-agent-"));
  try {
    const src = path.join(tmp, "research.md");
    fs.writeFileSync(src, "---\nname: research\ndescription: Custom researcher\ntools: Read, Bash, Skill\nmodel: opus\n---\nPrompt body\n");
    const outDir = path.join(tmp, "out");
    const res = convertSubagents([{
      source: "claude",
      fileName: "research.md",
      filePath: src,
      rawName: "research",
      name: "research",
      clashesWithAntigravity: true
    }], outDir);

    assert.equal(res.migrated[0].name, "claude-research");
    const written = fs.readFileSync(path.join(outDir, "claude-research.md"), "utf8");
    assert.match(written, /subagent: true/);
    assert.match(written, /mainAgent: false/);
    assert.match(written, /read_file/);
    assert.match(written, /run_command/);
    assert.equal(written.includes("model:"), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("convertRules expands Cursor globs, strips Bash-tool lines, and splits oversized rules", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ag-rule-"));
  try {
    const mdcPath = path.join(tmp, "ts.mdc");
    fs.writeFileSync(mdcPath, "---\nglobs: src/**/*.{ts,tsx}\n---\nAlways check types.\nUse the Bash tool to run tests.\n");
    const bigPath = path.join(tmp, "big.md");
    fs.writeFileSync(bigPath, ("# Heading\n" + "x".repeat(200) + "\n").repeat(140));

    const outDir = path.join(tmp, "rules");
    const res = convertRules([
      { source: "cursor-workspace", label: "ts", format: "mdc", filePath: mdcPath },
      { source: "claude", label: "big", format: "markdown", filePath: bigPath }
    ], outDir);

    const tsOut = fs.readFileSync(path.join(outDir, "ts.md"), "utf8");
    assert.match(tsOut, /trigger: glob/);
    assert.match(tsOut, /\*\*\/src\/\*\*\/\*\.ts, \*\*\/src\/\*\*\/\*\.tsx/);
    assert.equal(tsOut.includes("Use the Bash tool"), false);
    assert.ok(res.migrated.filter(r => r.fileName.startsWith("big-part")).length >= 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
