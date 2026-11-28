import fs from "fs";
import path from "path";
import { copyDirRecursive, ensureDir, readTextSafe, slugifyKebab, writeTextAtomic } from "../core/utils.mjs";
import { formatFrontmatter, inferDescription, parseFrontmatter } from "../core/frontmatter.mjs";
import { parseToml } from "../core/toml.mjs";

function replaceCommandArgs(body) {
  return String(body || "")
    .replace(/\$ARGUMENTS\b/g, "what the user asked for")
    .replace(/\{\{args\}\}/g, "what the user asked for")
    .replace(/\$([1-9])\b/g, "argument $1 from the user request");
}

export function convertSkillsAndCommands(
  { skills = [], commands = [] },
  outputSkillsDir,
  { skipAntigravityDuplicates = true } = {}
) {
  const migratedSkills = [];
  const skipped = [];
  const usedNames = new Set();
  const seenHashes = new Set();

  for (const skill of skills) {
    if (skipAntigravityDuplicates && skill.duplicateInAntigravity) {
      skipped.push({
        kind: "skill",
        source: skill.source,
        name: skill.name,
        reason: `Identical skill already exists in ${skill.antigravityMatchOrigin || "Antigravity"}`
      });
      continue;
    }

    if (skill.sha256 && seenHashes.has(skill.sha256)) {
      skipped.push({
        kind: "skill",
        source: skill.source,
        name: skill.name,
        reason: "Duplicate of an already-migrated skill from another source"
      });
      continue;
    }

    let targetName = slugifyKebab(skill.name, "skill");
    if (usedNames.has(targetName)) {
      targetName = `${slugifyKebab(skill.source.split("-")[0])}-${targetName}`;
    }
    usedNames.add(targetName);
    if (skill.sha256) seenHashes.add(skill.sha256);

    const destSkillDir = path.join(outputSkillsDir, targetName);
    copyDirRecursive(skill.dirPath, destSkillDir, { exclude: [".git", "node_modules"] });

    // Normalize SKILL.md frontmatter (`name` must match folder name, description must be non-empty)
    const rawMd = readTextSafe(skill.skillMdPath) || "";
    const { frontmatter, body } = parseFrontmatter(rawMd);
    const normalizedFm = {
      ...frontmatter,
      name: targetName,
      description: frontmatter.description && String(frontmatter.description).trim()
        ? String(frontmatter.description).trim()
        : inferDescription(body, `Migrated ${targetName} skill from ${skill.source}`)
    };
    writeTextAtomic(path.join(destSkillDir, "SKILL.md"), formatFrontmatter(normalizedFm, body));

    migratedSkills.push({
      name: targetName,
      source: skill.source,
      originName: skill.rawName,
      kind: "skill"
    });
  }

  for (const cmd of commands) {
    let targetName = slugifyKebab(cmd.name, "command");
    if (usedNames.has(targetName)) {
      targetName = `${slugifyKebab(cmd.source)}-${targetName}`;
    }
    usedNames.add(targetName);

    const raw = readTextSafe(cmd.filePath) || "";
    let description = "";
    let body = "";

    if (cmd.format === "toml") {
      try {
        const parsed = parseToml(raw);
        description = parsed.description || "";
        body = parsed.prompt || raw;
      } catch {
        body = raw;
      }
    } else {
      const parsed = parseFrontmatter(raw);
      description = parsed.frontmatter.description || "";
      body = parsed.body;
    }

    const adaptedBody = replaceCommandArgs(body);
    const fm = {
      name: targetName,
      description: String(description || "").trim() || inferDescription(adaptedBody, `Migrated command /${cmd.name}`)
    };

    const destSkillDir = path.join(outputSkillsDir, targetName);
    ensureDir(destSkillDir);
    writeTextAtomic(path.join(destSkillDir, "SKILL.md"), formatFrontmatter(fm, adaptedBody));

    migratedSkills.push({
      name: targetName,
      source: cmd.source,
      originName: `/${cmd.name}`,
      kind: "command->skill"
    });
  }

  return { migratedSkills, skipped };
}
