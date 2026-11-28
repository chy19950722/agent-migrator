import { formatBytes, getHomeDir } from "../core/utils.mjs";
import { scanMcpServers } from "./mcp.mjs";
import { scanSkillsAndCommands } from "./skills.mjs";
import { scanSubagents } from "./agents.mjs";
import { scanRules } from "./rules.mjs";
import { scanConversations } from "./conversations.mjs";

export async function scanAll({ homeDir = getHomeDir(), workspaceDir = null, sources = null } = {}) {
  const mcp = scanMcpServers({ homeDir, workspaceDir });
  const skillScan = scanSkillsAndCommands({ homeDir, workspaceDir });
  const agentScan = scanSubagents({ homeDir, workspaceDir });
  const ruleScan = scanRules({ homeDir, workspaceDir });
  const conversations = await scanConversations({ homeDir });

  const filterBySource = list => {
    if (!sources || sources.length === 0) return list;
    const set = new Set(sources.map(s => s.toLowerCase()));
    return list.filter(item => set.has(item.source.toLowerCase()) || set.has(item.source.split("-")[0]));
  };

  return {
    scannedAt: new Date().toISOString(),
    homeDir,
    workspaceDir,
    mcp: {
      servers: filterBySource(mcp.servers),
      existingAntigravity: mcp.existingAntigravity,
      skipped: mcp.skipped
    },
    skills: filterBySource(skillScan.skills),
    commands: filterBySource(skillScan.commands),
    plugins: skillScan.plugins,
    agents: filterBySource(agentScan.agents),
    rules: filterBySource(ruleScan.rules),
    conversations,
    skipped: [...mcp.skipped, ...skillScan.skipped, ...ruleScan.skipped]
  };
}

export function formatScanReport(scan) {
  const lines = [];
  lines.push("=== Agent Migrator Discovery Report ===");
  lines.push(`Home: ${scan.homeDir}`);
  if (scan.workspaceDir) lines.push(`Workspace: ${scan.workspaceDir}`);
  lines.push("");

  // MCP
  lines.push(`[MCP Servers] (${scan.mcp.servers.length} discovered)`);
  for (const s of scan.mcp.servers) {
    const flags = [];
    if (s.isLegacySse) flags.push("legacy-sse");
    if (scan.mcp.existingAntigravity.includes(s.name)) flags.push("name-clash-in-antigravity");
    const flagStr = flags.length ? ` [${flags.join(", ")}]` : "";
    const keys = [...s.redacted.envKeys, ...s.redacted.headerKeys];
    const keyInfo = keys.length ? ` (keys: ${keys.join(", ")})` : "";
    lines.push(`  - ${s.source}: ${s.name} (${s.transport})${flagStr}${keyInfo}`);
  }

  // Skills & Commands
  const uniqueSkills = scan.skills.filter(s => !s.duplicateInAntigravity);
  const dupSkills = scan.skills.filter(s => s.duplicateInAntigravity);
  lines.push("");
  lines.push(`[Skills] (${scan.skills.length} total: ${uniqueSkills.length} unique, ${dupSkills.length} matching existing Antigravity)`);
  for (const s of uniqueSkills) {
    lines.push(`  - ${s.source}: ${s.name}${s.rawName !== s.name ? ` (raw: ${s.rawName})` : ""}`);
  }
  if (dupSkills.length > 0) {
    lines.push(`  (Duplicates skipped by default: ${dupSkills.map(s => `${s.source}:${s.name}`).join(", ")})`);
  }

  lines.push(`[Slash Commands / Prompts] (${scan.commands.length})`);
  for (const c of scan.commands) {
    lines.push(`  - ${c.source}: /${c.name} (${c.relativePath})`);
  }

  // Subagents
  lines.push("");
  lines.push(`[Subagents] (${scan.agents.length})`);
  for (const a of scan.agents) {
    lines.push(`  - ${a.source}: ${a.name}${a.clashesWithAntigravity ? " [name-clash -> will prefix]" : ""}`);
  }

  // Rules
  lines.push("");
  lines.push(`[Rules / Instructions] (${scan.rules.length})`);
  for (const r of scan.rules) {
    lines.push(`  - ${r.source}: ${r.label} (${formatBytes(r.bytes)})`);
  }

  // Conversations
  lines.push("");
  lines.push("[Conversations & Plans]");
  lines.push(
    `  - Claude Code: ${scan.conversations.claude.sessions.length} sessions (${formatBytes(scan.conversations.claude.totalBytes)}), ${scan.conversations.claude.plans.length} plans, ${scan.conversations.claude.historyCount} history rows`
  );
  lines.push(
    `  - Codex: ${scan.conversations.codex.sessions.length} active + ${scan.conversations.codex.archivedSessions.length} archived sessions (${formatBytes(scan.conversations.codex.totalBytes)}), ${scan.conversations.codex.indexCount} indexed threads`
  );
  lines.push(
    `  - Antigravity: ${scan.conversations.antigravity.conversations.length} conversations (${formatBytes(scan.conversations.antigravity.totalBytes)})`
  );

  if (scan.plugins.length > 0) {
    lines.push("");
    lines.push(`[Installed Third-Party Plugins / Extensions (skipped by default)] (${scan.plugins.length})`);
    for (const p of scan.plugins) {
      lines.push(`  - ${p.source}: ${p.id}`);
    }
  }

  if (scan.skipped.length > 0) {
    lines.push("");
    lines.push("[Automatically Skipped]");
    for (const sk of scan.skipped) {
      lines.push(`  - ${sk.source} ${sk.name}: ${sk.reason}`);
    }
  }

  return lines.join("\n");
}
