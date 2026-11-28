import path from "path";
import { ensureDir, exists, getHomeDir, readJsonSafe, readTextSafe, slugifyKebab, writeJsonPretty, writeTextAtomic } from "../core/utils.mjs";
import { convertMcpServers } from "../converters/mcp-converter.mjs";
import { convertSkillsAndCommands } from "../converters/skill-converter.mjs";
import { convertSubagents } from "../converters/agent-converter.mjs";
import { convertRules } from "../converters/rule-converter.mjs";
import { archiveConversations } from "../converters/chat-archiver.mjs";
import { scanAll } from "../scanners/index.mjs";

export async function buildMigratedPlugin({
  homeDir = getHomeDir(),
  workspaceDir = null,
  pluginName = "migrated-settings",
  outputDir = null,
  format = "universal", // "antigravity" | "universal"
  sources = null,
  includeDuplicates = false,
  bridgeSse = false,
  withChats = false,
  chatsOutputDir = null,
  redactChats = false,
  overwrite = false,
  dryRun = false
} = {}) {
  const safeName = slugifyKebab(pluginName, "migrated-settings");
  const targetDir = outputDir || path.join(homeDir, ".gemini", "config", "plugins", safeName);

  if (!dryRun && exists(targetDir) && !overwrite) {
    throw new Error(
      `Target plugin directory already exists: ${targetDir}. Pass --name <new-name> or --overwrite to replace.`
    );
  }

  const scan = await scanAll({ homeDir, workspaceDir, sources });
  const explicitAntigravity = Array.isArray(sources) && sources.some(s => s.toLowerCase() === "antigravity");
  const effectiveServers = explicitAntigravity
    ? scan.mcp.servers
    : scan.mcp.servers.filter(s => s.source !== "antigravity");
  const effectiveSkills = explicitAntigravity
    ? scan.skills
    : scan.skills.filter(s => s.source !== "antigravity");

  // Dry-run returns plan without touching disk
  if (dryRun) {
    return {
      dryRun: true,
      pluginName: safeName,
      targetDir,
      format,
      scan
    };
  }

  ensureDir(targetDir);

  // 1. MCP config
  const mcpRes = convertMcpServers(effectiveServers, {
    existingAntigravity: scan.mcp.existingAntigravity,
    homeDir,
    workspaceDir,
    bridgeSse
  });
  if (Object.keys(mcpRes.mcpServers).length > 0) {
    writeJsonPretty(path.join(targetDir, "mcp_config.json"), { mcpServers: mcpRes.mcpServers });
  }

  // 2. Skills & Slash Commands
  const skillsDir = path.join(targetDir, "skills");
  const skillRes = convertSkillsAndCommands(
    { skills: effectiveSkills, commands: scan.commands },
    skillsDir,
    { skipAntigravityDuplicates: !includeDuplicates }
  );

  // 3. Subagents
  const agentsDir = path.join(targetDir, "agents");
  const agentRes = convertSubagents(scan.agents, agentsDir);

  // 4. Rules
  const rulesDir = path.join(targetDir, "rules");
  const ruleRes = convertRules(scan.rules, rulesDir);

  // 5. plugin.json (Antigravity root manifest)
  const sourceLabels = [...new Set([
    ...scan.mcp.servers.map(s => s.source),
    ...skillRes.migratedSkills.map(s => s.source),
    ...agentRes.migrated.map(a => a.source),
    ...ruleRes.migrated.map(r => r.source)
  ])];
  const descSources = sourceLabels.length > 0 ? sourceLabels.join(", ") : "local coding agents";

  const pluginJson = {
    name: safeName,
    displayName: safeName === "migrated-settings" ? "Migrated settings" : safeName,
    version: "1.0.0",
    description: `MCP servers, skills, subagents, and instructions migrated from ${descSources}.`
  };
  writeJsonPretty(path.join(targetDir, "plugin.json"), pluginJson);

  // 6. Optional universal cross-harness manifests (Claude Code, Codex, Cursor, Gemini CLI, OpenCode)
  if (format === "universal") {
    writeJsonPretty(path.join(targetDir, ".antigravity-plugin", "plugin.json"), pluginJson);
    writeJsonPretty(path.join(targetDir, ".claude-plugin", "plugin.json"), {
      name: safeName,
      description: pluginJson.description,
      version: "1.0.0"
    });
    writeJsonPretty(path.join(targetDir, ".claude-plugin", "marketplace.json"), {
      name: `${safeName}-marketplace`,
      description: pluginJson.description,
      owner: { name: "local-user" },
      plugins: [{ name: safeName, description: pluginJson.description, version: "1.0.0", source: "./" }]
    });
    writeJsonPretty(path.join(targetDir, ".codex-plugin", "plugin.json"), {
      name: safeName,
      version: "1.0.0",
      description: pluginJson.description,
      skills: "./skills/"
    });
    writeJsonPretty(path.join(targetDir, ".cursor-plugin", "plugin.json"), {
      name: safeName,
      displayName: pluginJson.displayName,
      version: "1.0.0",
      description: pluginJson.description,
      skills: "./skills/"
    });
    writeJsonPretty(path.join(targetDir, "gemini-extension.json"), {
      name: safeName,
      description: pluginJson.description,
      version: "1.0.0",
      contextFileName: "GEMINI.md"
    });
    if (Object.keys(mcpRes.mcpServers).length > 0) {
      writeJsonPretty(path.join(targetDir, ".mcp.json"), { mcpServers: mcpRes.mcpServers });
    }

    // Build consolidated AGENTS.md / GEMINI.md from rules if total <= 20 KB
    if (ruleRes.migrated.length > 0) {
      const combinedRules = ruleRes.migrated
        .map(r => readTextSafe(path.join(rulesDir, r.fileName)) || "")
        .map(t => t.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n+/, ""))
        .join("\n\n---\n\n");
      if (Buffer.byteLength(combinedRules, "utf8") <= 20000) {
        writeTextAtomic(path.join(targetDir, "AGENTS.md"), combinedRules + "\n");
        writeTextAtomic(path.join(targetDir, "GEMINI.md"), combinedRules + "\n");
      }
    }
  }

  // 7. Optional Conversation Backup (always stored OUTSIDE active rules/skills!)
  let archiveRes = null;
  if (withChats) {
    const archiveTarget = chatsOutputDir || `${targetDir}-conversations-backup`;
    archiveRes = archiveConversations(scan.conversations, archiveTarget, { redact: redactChats });
  }

  // 8. Validate generated JSON files
  const parsedPluginJson = readJsonSafe(path.join(targetDir, "plugin.json"));
  const mcpPath = path.join(targetDir, "mcp_config.json");
  const parsedMcpJson = exists(mcpPath) ? readJsonSafe(mcpPath) : null;
  if (!parsedPluginJson || (exists(mcpPath) && !parsedMcpJson)) {
    throw new Error("Generated JSON validation failed.");
  }

  // 9. Write user-facing README.md (never read by Antigravity agent)
  const readmeLines = [
    `# ${pluginJson.displayName} (\`${safeName}\`)`,
    "",
    `Generated by \`agent-migrator\` on ${new Date().toISOString()}.`,
    `Format: \`${format}\``,
    "",
    "## Contents",
    `- MCP servers: ${Object.keys(mcpRes.mcpServers).length}`,
    `- Skills & converted commands: ${skillRes.migratedSkills.length}`,
    `- Subagents: ${agentRes.migrated.length}`,
    `- Rules: ${ruleRes.migrated.length}`,
    archiveRes ? `- Archived conversations: ${archiveRes.exportedCount} (at \`${archiveRes.outputDir}\`)` : null,
    "",
    "## Warnings & Skipped Items",
    ...[...mcpRes.warnings, ...agentRes.warnings, ...ruleRes.warnings].map(w => `- Warning: ${w}`),
    ...[...scan.skipped, ...mcpRes.skipped, ...skillRes.skipped].map(s => `- Skipped (${s.source} ${s.name}): ${s.reason}`)
  ].filter(v => v !== null);
  writeTextAtomic(path.join(targetDir, "README.md"), readmeLines.join("\n") + "\n");

  return {
    dryRun: false,
    pluginName: safeName,
    targetDir,
    format,
    counts: {
      mcpServers: Object.keys(mcpRes.mcpServers).length,
      skills: skillRes.migratedSkills.length,
      agents: agentRes.migrated.length,
      rules: ruleRes.migrated.length
    },
    requiredVariables: mcpRes.requiredVariables,
    warnings: [...mcpRes.warnings, ...agentRes.warnings, ...ruleRes.warnings],
    skipped: [...scan.skipped, ...mcpRes.skipped, ...skillRes.skipped],
    archive: archiveRes
  };
}
