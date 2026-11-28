import path from "path";
import { fileURLToPath } from "url";
import { exists, getHomeDir, readJsonSafe } from "./core/utils.mjs";
import { formatScanReport, scanAll } from "./scanners/index.mjs";
import { buildMigratedPlugin } from "./builders/plugin-builder.mjs";
import { archiveConversations } from "./converters/chat-archiver.mjs";
import { installPlugin, uninstallPlugin } from "./builders/harness-installer.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const args = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (token === "-h") {
      flags.help = true;
    } else {
      args.push(token);
    }
  }
  return { command: args[0] || "help", rest: args.slice(1), flags };
}

function printHelp() {
  console.log(`agent-migrator — Universal AI Harness Config & Conversation Migrator

Usage:
  agent-migrator <command> [options]

Commands:
  scan             Read-only discovery of MCPs, skills, commands, subagents, rules, and conversations
  migrate          Build a unified Antigravity or universal cross-harness plugin from discovered items
  archive-chats    Export Claude Code, Codex, and Antigravity sessions/plans into Markdown + index
  install          One-click install this plugin into detected AI harnesses (antigravity/claude/codex/cursor/gemini)
  uninstall        Remove agent-migrator from installed harnesses
  verify           Validate plugin manifests and run local health checks

Common Options:
  --home <path>         Override home directory (useful for backups or testing)
  --workspace <path>    Also scan workspace-scoped configs (.mcp.json, .cursor/rules, CLAUDE.md, AGENTS.md)
  --sources <list>      Comma-separated source filter (e.g. claude,codex,cursor,gemini)
  --json                Output machine-readable JSON (secrets automatically redacted in scan)

Migrate Options:
  --name <name>         Target plugin name (default: migrated-settings)
  --out <dir>           Custom output directory (default: ~/.gemini/config/plugins/<name>)
  --format <fmt>        "universal" (default, all harness manifests) or "antigravity"
  --with-chats          Also archive conversations into <out>-conversations-backup (or --chats-out)
  --chats-out <dir>     Custom directory for archived Markdown conversations
  --include-duplicates  Include skills identical to ones already installed in Antigravity
  --bridge-sse          Convert legacy SSE MCPs into npx -y mcp-remote stdio bridges
  --redact              Redact common API key / Bearer token patterns in exported chats
  --overwrite           Overwrite existing output directory
  --dry-run             Preview migration plan without writing files

Install Options:
  --target <targets>    auto (default), all, or comma-separated: antigravity,claude,codex,cursor,gemini,shared-agents
  --dry-run             Show install targets without copying files
`);
}

function redactScanForOutput(scan) {
  return {
    ...scan,
    mcp: {
      ...scan.mcp,
      servers: scan.mcp.servers.map(({ raw, ...safe }) => safe)
    }
  };
}

export async function runCli(argv = process.argv.slice(2)) {
  const { command, flags } = parseArgs(argv);
  if (flags.help || command === "help") {
    printHelp();
    return 0;
  }

  const homeDir = flags.home ? path.resolve(flags.home) : getHomeDir();
  const workspaceDir = flags.workspace ? path.resolve(flags.workspace) : null;
  const sources = typeof flags.sources === "string"
    ? flags.sources.split(",").map(s => s.trim()).filter(Boolean)
    : null;

  if (command === "scan") {
    const scan = await scanAll({ homeDir, workspaceDir, sources });
    if (flags.json) {
      console.log(JSON.stringify(redactScanForOutput(scan), null, 2));
    } else {
      console.log(formatScanReport(scan));
    }
    return 0;
  }

  if (command === "migrate") {
    const res = await buildMigratedPlugin({
      homeDir,
      workspaceDir,
      pluginName: typeof flags.name === "string" ? flags.name : "migrated-settings",
      outputDir: typeof flags.out === "string" ? path.resolve(flags.out) : null,
      format: flags.format === "antigravity" ? "antigravity" : "universal",
      sources,
      includeDuplicates: Boolean(flags["include-duplicates"]),
      bridgeSse: Boolean(flags["bridge-sse"]),
      withChats: Boolean(flags["with-chats"]),
      chatsOutputDir: typeof flags["chats-out"] === "string" ? path.resolve(flags["chats-out"]) : null,
      redactChats: Boolean(flags.redact),
      overwrite: Boolean(flags.overwrite),
      dryRun: Boolean(flags["dry-run"])
    });
    if (flags.json) {
      console.log(JSON.stringify(res.dryRun ? { ...res, scan: redactScanForOutput(res.scan) } : res, null, 2));
    } else if (res.dryRun) {
      console.log(`Dry-run migration target: ${res.targetDir} (${res.format})`);
      console.log(formatScanReport(res.scan));
    } else {
      console.log(`[OK] Migrated plugin created at: ${res.targetDir}`);
      console.log(
        `Summary: ${res.counts.mcpServers} MCP server(s), ${res.counts.skills} skill(s), ${res.counts.agents} subagent(s), ${res.counts.rules} rule(s)`
      );
      if (res.requiredVariables.length > 0) {
        console.log("Variables to configure in plugin settings:");
        for (const rv of res.requiredVariables) {
          console.log(`  - ${rv.server}: ${rv.variables.join(", ")}`);
        }
      }
      if (res.archive) {
        console.log(`Archived ${res.archive.exportedCount} conversation(s) -> ${res.archive.indexFile}`);
      }
    }
    return 0;
  }

  if (command === "archive-chats") {
    const scan = await scanAll({ homeDir, workspaceDir, sources });
    const outDir = typeof flags.out === "string"
      ? path.resolve(flags.out)
      : path.join(homeDir, "agent-conversations-backup");
    const limit = typeof flags.limit === "string" ? Number(flags.limit) : null;
    const res = archiveConversations(scan.conversations, outDir, {
      redact: Boolean(flags.redact),
      limit: Number.isFinite(limit) ? limit : null
    });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`[OK] Exported ${res.exportedCount} transcript(s) (${res.totalIndexEntries} index entries)`);
      console.log(`Index file: ${res.indexFile}`);
    }
    return 0;
  }

  if (command === "install") {
    const res = installPlugin({
      sourceRoot: REPO_ROOT,
      homeDir,
      target: typeof flags.target === "string" ? flags.target : "auto",
      dryRun: Boolean(flags["dry-run"])
    });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`[OK] ${res.dryRun ? "Dry-run" : "Installed"} ${res.pluginName} -> targets: ${res.targets.join(", ")}`);
      for (const a of res.actions) {
        console.log(`  - ${a.harness} (${a.mode}): ${a.path || a.paths.join(", ")}`);
      }
    }
    return 0;
  }

  if (command === "uninstall") {
    const res = uninstallPlugin({ sourceRoot: REPO_ROOT, homeDir });
    if (flags.json) console.log(JSON.stringify(res, null, 2));
    else console.log(`[OK] Removed ${res.removed.length} installed path(s) for ${res.pluginName}`);
    return 0;
  }

  if (command === "verify") {
    const manifests = [
      "plugin.json",
      ".antigravity-plugin/plugin.json",
      ".claude-plugin/plugin.json",
      ".claude-plugin/marketplace.json",
      ".codex-plugin/plugin.json",
      ".cursor-plugin/plugin.json",
      "gemini-extension.json",
      "package.json"
    ];
    const results = manifests.map(rel => {
      const full = path.join(REPO_ROOT, rel);
      const parsed = readJsonSafe(full);
      return { file: rel, ok: exists(full) && Boolean(parsed) };
    });
    const allOk = results.every(r => r.ok);
    console.log(JSON.stringify({ ok: allOk, manifests: results }, null, 2));
    return allOk ? 0 : 1;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  return 1;
}
