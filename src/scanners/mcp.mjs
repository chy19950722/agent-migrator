import path from "path";
import {
  exists,
  getAppDataDirs,
  getHomeDir,
  lsEntries,
  readJsonSafe,
  readTextSafe,
  redactEnvOrHeaders
} from "../core/utils.mjs";
import { parseToml } from "../core/toml.mjs";

function classifyMcp(name, source, raw, scope = "global", workspacePath = null) {
  const isCodexInternal =
    source === "codex" &&
    name === "node_repl" &&
    (String(raw.command || "").includes("node_repl.exe") ||
      String(raw.command || "").includes("cua_node") ||
      Boolean(raw.env?.CODEX_HOME));

  const url = raw.url || raw.httpUrl || raw.serverUrl || null;
  const isLegacySse =
    raw.type === "sse" ||
    (typeof url === "string" && /\/sse(\?|$)/i.test(url)) ||
    (source === "gemini" && Boolean(raw.url) && !raw.httpUrl);

  const transport = raw.command ? "stdio" : isLegacySse ? "sse" : url ? "http" : "unknown";

  return {
    name,
    source,
    scope,
    workspacePath,
    transport,
    isLegacySse,
    internalRuntime: isCodexInternal,
    raw,
    redacted: {
      command: raw.command || null,
      args: Array.isArray(raw.args) ? raw.args : null,
      cwd: raw.cwd || null,
      url,
      envKeys: raw.env ? Object.keys(raw.env) : [],
      envPreview: raw.env ? redactEnvOrHeaders(raw.env, true) : undefined,
      headerKeys: raw.headers || raw.http_headers ? Object.keys(raw.headers || raw.http_headers) : [],
      envHttpHeaders: raw.env_http_headers || undefined,
      bearerTokenEnvVar: raw.bearer_token_env_var || undefined
    }
  };
}

export function scanMcpServers({ homeDir = getHomeDir(), workspaceDir = null } = {}) {
  const servers = [];
  const skipped = [];
  const existingAntigravity = new Set();
  const appData = getAppDataDirs(homeDir);

  // Existing Antigravity MCP servers (for duplicate/clash detection)
  const agMcp = readJsonSafe(path.join(homeDir, ".gemini", "config", "mcp_config.json"));
  if (agMcp?.mcpServers) {
    for (const k of Object.keys(agMcp.mcpServers)) existingAntigravity.add(k);
  }
  const agPluginsDir = path.join(homeDir, ".gemini", "config", "plugins");
  for (const p of lsEntries(agPluginsDir)) {
    if (!p.isDirectory()) continue;
    const pm = readJsonSafe(path.join(agPluginsDir, p.name, "mcp_config.json"));
    if (pm?.mcpServers) {
      for (const k of Object.keys(pm.mcpServers)) existingAntigravity.add(k);
    }
  }

  // 1. Claude Code (~/.claude.json + <workspace>/.mcp.json)
  const claudeJson = readJsonSafe(path.join(homeDir, ".claude.json"));
  if (claudeJson?.mcpServers) {
    for (const [name, cfg] of Object.entries(claudeJson.mcpServers)) {
      servers.push(classifyMcp(name, "claude", cfg, "global"));
    }
  }
  const innerClaudeJson = readJsonSafe(path.join(homeDir, ".claude", ".claude.json"));
  if (innerClaudeJson?.mcpServers) {
    for (const [name, cfg] of Object.entries(innerClaudeJson.mcpServers)) {
      if (!servers.some(s => s.source === "claude" && s.name === name)) {
        servers.push(classifyMcp(name, "claude", cfg, "global"));
      }
    }
  }
  if (workspaceDir) {
    const wsMcp = readJsonSafe(path.join(workspaceDir, ".mcp.json"));
    if (wsMcp?.mcpServers) {
      for (const [name, cfg] of Object.entries(wsMcp.mcpServers)) {
        servers.push(classifyMcp(name, "claude-workspace", cfg, "workspace", workspaceDir));
      }
    }
  }

  // 2. Claude Desktop (Roaming & Local AppData)
  for (const base of [path.join(appData.roaming, "Claude"), path.join(appData.local, "Claude")]) {
    const cd = readJsonSafe(path.join(base, "claude_desktop_config.json"));
    if (cd?.mcpServers) {
      for (const [name, cfg] of Object.entries(cd.mcpServers)) {
        servers.push(classifyMcp(name, "claude-desktop", cfg, "global"));
      }
    }
  }

  // 3. Codex (~/.codex/config.toml)
  const codexTomlRaw = readTextSafe(path.join(homeDir, ".codex", "config.toml"));
  if (codexTomlRaw) {
    try {
      const parsed = parseToml(codexTomlRaw);
      if (parsed?.mcp_servers && typeof parsed.mcp_servers === "object") {
        for (const [name, cfg] of Object.entries(parsed.mcp_servers)) {
          if (!cfg || typeof cfg !== "object") continue;
          const entry = classifyMcp(name, "codex", cfg, "global");
          if (entry.internalRuntime) {
            skipped.push({
              kind: "mcp",
              source: "codex",
              name,
              reason: "Codex Desktop internal computer-use/browser runtime bound to local named pipe"
            });
          } else {
            servers.push(entry);
          }
        }
      }
    } catch (err) {
      skipped.push({
        kind: "mcp",
        source: "codex",
        name: "config.toml",
        reason: `Failed to parse Codex config.toml: ${err.message}`
      });
    }
  }

  // 4. Cursor (~/.cursor/mcp.json + <workspace>/.cursor/mcp.json)
  const cursorGlobal = readJsonSafe(path.join(homeDir, ".cursor", "mcp.json"));
  if (cursorGlobal?.mcpServers) {
    for (const [name, cfg] of Object.entries(cursorGlobal.mcpServers)) {
      servers.push(classifyMcp(name, "cursor", cfg, "global"));
    }
  }
  if (workspaceDir) {
    const cursorWs = readJsonSafe(path.join(workspaceDir, ".cursor", "mcp.json"));
    if (cursorWs?.mcpServers) {
      for (const [name, cfg] of Object.entries(cursorWs.mcpServers)) {
        servers.push(classifyMcp(name, "cursor-workspace", cfg, "workspace", workspaceDir));
      }
    }
  }

  // 5. Gemini CLI (~/.gemini/settings.json)
  const geminiSettings = readJsonSafe(path.join(homeDir, ".gemini", "settings.json"));
  if (geminiSettings?.mcpServers) {
    for (const [name, cfg] of Object.entries(geminiSettings.mcpServers)) {
      servers.push(classifyMcp(name, "gemini", cfg, "global"));
    }
  }

  // 6. Antigravity standalone (~/.gemini/config/mcp_config.json) when scanning from another harness
  if (agMcp?.mcpServers) {
    for (const [name, cfg] of Object.entries(agMcp.mcpServers)) {
      servers.push(classifyMcp(name, "antigravity", cfg, "global"));
    }
  }

  return {
    servers,
    existingAntigravity: [...existingAntigravity],
    skipped
  };
}
