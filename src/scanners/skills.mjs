import path from "path";
import {
  exists,
  getHomeDir,
  isDir,
  lsEntries,
  readJsonSafe,
  readTextSafe,
  sha256File,
  slugifyKebab,
  walkFiles
} from "../core/utils.mjs";
import { parseFrontmatter } from "../core/frontmatter.mjs";
import { parseToml } from "../core/toml.mjs";

function collectExistingAntigravitySkills(homeDir) {
  const byName = new Map();
  const byHash = new Set();

  const addSkill = (folderName, skillMdPath, origin) => {
    const hash = sha256File(skillMdPath);
    if (!hash) return;
    const text = readTextSafe(skillMdPath) || "";
    const { frontmatter } = parseFrontmatter(text);
    const fmName = frontmatter.name ? String(frontmatter.name).trim() : folderName;
    byHash.add(hash);
    byName.set(folderName, { origin, hash });
    byName.set(fmName, { origin, hash });
  };

  // Standalone user skills
  const standaloneDir = path.join(homeDir, ".gemini", "config", "skills");
  for (const e of lsEntries(standaloneDir)) {
    const sm = path.join(standaloneDir, e.name, "SKILL.md");
    if (exists(sm)) addSkill(e.name, sm, "antigravity:standalone");
  }

  // User plugins
  const pluginsDir = path.join(homeDir, ".gemini", "config", "plugins");
  for (const p of lsEntries(pluginsDir)) {
    const sDir = path.join(pluginsDir, p.name, "skills");
    for (const s of lsEntries(sDir)) {
      const sm = path.join(sDir, s.name, "SKILL.md");
      if (exists(sm)) addSkill(s.name, sm, `antigravity:plugin:${p.name}`);
    }
  }

  // Builtin plugins / skills
  for (const root of [
    path.join(homeDir, ".gemini", "antigravity", "builtin", "skills"),
    path.join(homeDir, ".gemini", "antigravity", "builtin", "plugins")
  ]) {
    if (!exists(root)) continue;
    for (const e of lsEntries(root)) {
      const direct = path.join(root, e.name, "SKILL.md");
      if (exists(direct)) addSkill(e.name, direct, "antigravity:builtin");
      const subSkills = path.join(root, e.name, "skills");
      if (exists(subSkills)) {
        for (const s of lsEntries(subSkills)) {
          const sm = path.join(subSkills, s.name, "SKILL.md");
          if (exists(sm)) addSkill(s.name, sm, `antigravity:builtin:${e.name}`);
        }
      }
    }
  }

  return { byName, byHash };
}

function scanSkillDir(dir, source, existingAg) {
  const found = [];
  const skipped = [];
  if (!exists(dir)) return { found, skipped };

  for (const entry of lsEntries(dir)) {
    if (entry.name.startsWith(".")) {
      if (entry.name === ".system" && source === "codex") {
        const sysSkills = lsEntries(path.join(dir, entry.name))
          .filter(x => !x.name.startsWith("."))
          .map(x => x.name);
        if (sysSkills.length > 0) {
          skipped.push({
            kind: "skills",
            source,
            name: `.system (${sysSkills.join(", ")})`,
            reason: "Codex bundled system skills (managed by Codex itself)"
          });
        }
      }
      continue;
    }

    const skillDir = path.join(dir, entry.name);
    if (!isDir(skillDir)) continue;
    const skillMdPath = path.join(skillDir, "SKILL.md");
    if (!exists(skillMdPath)) continue;

    const text = readTextSafe(skillMdPath) || "";
    const { frontmatter } = parseFrontmatter(text);
    const skillName = frontmatter.name ? String(frontmatter.name).trim() : entry.name;
    const sha = sha256File(skillMdPath);
    const agMatch = existingAg.byName.get(entry.name) || existingAg.byName.get(skillName);
    const duplicateInAg = source !== "antigravity" && (Boolean(agMatch && agMatch.hash === sha) || existingAg.byHash.has(sha));

    found.push({
      kind: "skill",
      source,
      folderName: entry.name,
      name: slugifyKebab(skillName, slugifyKebab(entry.name)),
      rawName: skillName,
      description: frontmatter.description || "",
      dirPath: skillDir,
      skillMdPath,
      sha256: sha,
      duplicateInAntigravity: duplicateInAg,
      antigravityMatchOrigin: agMatch?.origin || null
    });
  }

  return { found, skipped };
}

export function scanSkillsAndCommands({ homeDir = getHomeDir(), workspaceDir = null } = {}) {
  const existingAg = collectExistingAntigravitySkills(homeDir);
  const skills = [];
  const commands = [];
  const skipped = [];
  const plugins = [];

  const skillRoots = [
    { source: "claude", dir: path.join(homeDir, ".claude", "skills") },
    { source: "codex", dir: path.join(homeDir, ".codex", "skills") },
    { source: "cursor", dir: path.join(homeDir, ".cursor", "skills") },
    { source: "shared-agents", dir: path.join(homeDir, ".agents", "skills") },
    { source: "antigravity", dir: path.join(homeDir, ".gemini", "config", "skills") }
  ];
  if (workspaceDir) {
    skillRoots.push(
      { source: "workspace-claude", dir: path.join(workspaceDir, ".claude", "skills") },
      { source: "workspace-agents", dir: path.join(workspaceDir, ".agents", "skills") }
    );
  }

  for (const { source, dir } of skillRoots) {
    const res = scanSkillDir(dir, source, existingAg);
    skills.push(...res.found);
    skipped.push(...res.skipped);
  }

  // Claude slash commands (~/.claude/commands/**/*.md)
  const claudeCmdDir = path.join(homeDir, ".claude", "commands");
  for (const f of walkFiles(claudeCmdDir, n => n.endsWith(".md"))) {
    const rel = path.relative(claudeCmdDir, f.path).replace(/\\/g, "/");
    const slug = slugifyKebab(rel.replace(/\.md$/i, "").replace(/\//g, "-"));
    commands.push({
      kind: "command",
      source: "claude",
      format: "markdown",
      name: slug,
      relativePath: rel,
      filePath: f.path,
      sha256: sha256File(f.path)
    });
  }

  // Codex prompts (~/.codex/prompts/**/*.md)
  const codexPromptDir = path.join(homeDir, ".codex", "prompts");
  for (const f of walkFiles(codexPromptDir, n => n.endsWith(".md"))) {
    const rel = path.relative(codexPromptDir, f.path).replace(/\\/g, "/");
    const slug = slugifyKebab(rel.replace(/\.md$/i, "").replace(/\//g, "-"));
    commands.push({
      kind: "command",
      source: "codex",
      format: "markdown",
      name: slug,
      relativePath: rel,
      filePath: f.path,
      sha256: sha256File(f.path)
    });
  }

  // Gemini CLI commands (~/.gemini/commands/**/*.toml)
  const geminiCmdDir = path.join(homeDir, ".gemini", "commands");
  for (const f of walkFiles(geminiCmdDir, n => n.endsWith(".toml"))) {
    const rel = path.relative(geminiCmdDir, f.path).replace(/\\/g, "/");
    const slug = slugifyKebab(rel.replace(/\.toml$/i, "").replace(/\//g, "-"));
    let parsed = null;
    try {
      parsed = parseToml(readTextSafe(f.path) || "");
    } catch {}
    commands.push({
      kind: "command",
      source: "gemini",
      format: "toml",
      name: slug,
      relativePath: rel,
      filePath: f.path,
      description: parsed?.description || "",
      sha256: sha256File(f.path)
    });
  }

  // Inventory installed third-party plugins (for user awareness, skipped by default)
  const claudeInstalled = readJsonSafe(path.join(homeDir, ".claude", "plugins", "installed_plugins.json"));
  if (claudeInstalled?.plugins) {
    for (const [id, entries] of Object.entries(claudeInstalled.plugins)) {
      const info = Array.isArray(entries) ? entries[0] : entries;
      plugins.push({
        source: "claude-plugin",
        id,
        version: info?.version || null,
        installPath: info?.installPath || null
      });
    }
  }
  const geminiExtDir = path.join(homeDir, ".gemini", "extensions");
  for (const e of lsEntries(geminiExtDir)) {
    if (e.isDirectory()) {
      plugins.push({
        source: "gemini-extension",
        id: e.name,
        installPath: path.join(geminiExtDir, e.name)
      });
    }
  }

  return {
    skills,
    commands,
    plugins,
    skipped
  };
}
