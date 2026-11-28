import fs from "fs";
import path from "path";
import { copyDirRecursive, ensureDir, exists, getHomeDir, lsEntries, readJsonSafe, writeJsonPretty } from "../core/utils.mjs";

const EXCLUDE_FROM_COPY = [".git", "node_modules", "tests", "migrated-backup", "archived-conversations"];

export function detectHarnesses(homeDir = getHomeDir()) {
  const detected = [];
  if (exists(path.join(homeDir, ".gemini"))) detected.push("antigravity");
  if (exists(path.join(homeDir, ".claude"))) detected.push("claude");
  if (exists(path.join(homeDir, ".codex"))) detected.push("codex");
  if (exists(path.join(homeDir, ".cursor"))) detected.push("cursor");
  if (exists(path.join(homeDir, ".gemini", "extensions")) || exists(path.join(homeDir, ".gemini", "settings.json"))) {
    detected.push("gemini");
  }
  if (exists(path.join(homeDir, ".agents"))) detected.push("shared-agents");
  return [...new Set(detected)];
}

function copySkillsInto(sourceRoot, destSkillsDir, pluginName) {
  const srcSkills = path.join(sourceRoot, "skills");
  if (!exists(srcSkills)) return [];
  ensureDir(destSkillsDir);
  const installed = [];
  for (const entry of lsEntries(srcSkills)) {
    if (!entry.isDirectory()) continue;
    const dst = path.join(destSkillsDir, entry.name);
    copyDirRecursive(path.join(srcSkills, entry.name), dst, { exclude: EXCLUDE_FROM_COPY });
    writeJsonPretty(path.join(dst, ".installed-by.json"), { plugin: pluginName, installedAt: new Date().toISOString() });
    installed.push(dst);
  }
  return installed;
}

export function installPlugin({
  sourceRoot,
  homeDir = getHomeDir(),
  target = "auto", // "auto" | "all" | "antigravity" | "claude" | "codex" | "cursor" | "gemini" | "shared-agents"
  dryRun = false
} = {}) {
  const pkg = readJsonSafe(path.join(sourceRoot, "plugin.json")) || { name: "agent-migrator" };
  const pluginName = pkg.name || "agent-migrator";

  const targets = target === "all"
    ? ["antigravity", "claude", "codex", "cursor", "gemini", "shared-agents"]
    : target === "auto"
      ? (() => {
          const found = detectHarnesses(homeDir);
          return found.length > 0 ? found : ["antigravity", "shared-agents"];
        })()
      : target.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);

  const actions = [];

  for (const t of targets) {
    if (t === "antigravity") {
      const dest = path.join(homeDir, ".gemini", "config", "plugins", pluginName);
      if (!dryRun) {
        copyDirRecursive(sourceRoot, dest, { exclude: EXCLUDE_FROM_COPY });
      }
      actions.push({ harness: "antigravity", mode: "full-plugin", path: dest });
    } else if (t === "gemini") {
      const dest = path.join(homeDir, ".gemini", "extensions", pluginName);
      if (!dryRun) {
        copyDirRecursive(sourceRoot, dest, { exclude: EXCLUDE_FROM_COPY });
      }
      actions.push({ harness: "gemini", mode: "extension", path: dest });
    } else if (t === "claude") {
      const destSkills = path.join(homeDir, ".claude", "skills");
      const paths = dryRun ? [destSkills] : copySkillsInto(sourceRoot, destSkills, pluginName);
      actions.push({ harness: "claude", mode: "skills", paths });
    } else if (t === "codex") {
      const destSkills = path.join(homeDir, ".codex", "skills");
      const paths = dryRun ? [destSkills] : copySkillsInto(sourceRoot, destSkills, pluginName);
      actions.push({ harness: "codex", mode: "skills", paths });
    } else if (t === "cursor") {
      const destSkills = path.join(homeDir, ".cursor", "skills");
      const paths = dryRun ? [destSkills] : copySkillsInto(sourceRoot, destSkills, pluginName);
      actions.push({ harness: "cursor", mode: "skills", paths });
    } else if (t === "shared-agents") {
      const destSkills = path.join(homeDir, ".agents", "skills");
      const paths = dryRun ? [destSkills] : copySkillsInto(sourceRoot, destSkills, pluginName);
      actions.push({ harness: "shared-agents", mode: "skills", paths });
    } else {
      throw new Error(`Unsupported install target: ${t}`);
    }
  }

  return {
    dryRun,
    pluginName,
    targets,
    actions
  };
}

export function uninstallPlugin({ sourceRoot, homeDir = getHomeDir(), pluginName = null } = {}) {
  const pkg = readJsonSafe(path.join(sourceRoot, "plugin.json")) || { name: "agent-migrator" };
  const name = pluginName || pkg.name || "agent-migrator";
  const removed = [];

  for (const dir of [
    path.join(homeDir, ".gemini", "config", "plugins", name),
    path.join(homeDir, ".gemini", "extensions", name)
  ]) {
    if (exists(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      removed.push(dir);
    }
  }

  for (const skillRoot of [
    path.join(homeDir, ".claude", "skills"),
    path.join(homeDir, ".codex", "skills"),
    path.join(homeDir, ".cursor", "skills"),
    path.join(homeDir, ".agents", "skills")
  ]) {
    for (const entry of lsEntries(skillRoot)) {
      if (!entry.isDirectory()) continue;
      const skillDir = path.join(skillRoot, entry.name);
      const marker = readJsonSafe(path.join(skillDir, ".installed-by.json"));
      if (marker?.plugin === name) {
        fs.rmSync(skillDir, { recursive: true, force: true });
        removed.push(skillDir);
      }
    }
  }

  return { pluginName: name, removed };
}
