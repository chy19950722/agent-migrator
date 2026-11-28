import path from "path";
import { ensureDir, readTextSafe, slugifyKebab, writeTextAtomic } from "../core/utils.mjs";
import { formatFrontmatter, parseFrontmatter } from "../core/frontmatter.mjs";

const MAX_RULE_BYTES = 24000;

function expandBraces(pattern) {
  const m = pattern.match(/\{([^{}]+)\}/);
  if (!m) return [pattern];
  const parts = m[1].split(",").map(s => s.trim()).filter(Boolean);
  const out = [];
  for (const part of parts) {
    out.push(...expandBraces(pattern.replace(m[0], part)));
  }
  return out;
}

function splitTopLevelCommas(str) {
  const items = [];
  let cur = "";
  let depth = 0;
  for (const ch of String(str || "")) {
    if (ch === "{") depth++;
    else if (ch === "}" && depth > 0) depth--;
    if (ch === "," && depth === 0) {
      if (cur.trim()) items.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) items.push(cur.trim());
  return items;
}

function normalizeCursorGlobs(rawGlobs) {
  const list = Array.isArray(rawGlobs)
    ? rawGlobs
    : splitTopLevelCommas(rawGlobs);
  const expanded = [];
  for (const item of list) {
    for (const g of expandBraces(item)) {
      const cleaned = g.trim();
      if (!cleaned) continue;
      if (cleaned.startsWith("**/") || cleaned.startsWith("/")) expanded.push(cleaned);
      else expanded.push(`**/${cleaned}`);
    }
  }
  return expanded.join(", ");
}

function sanitizeToolSpecificLines(text) {
  const removed = [];
  const kept = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    if (/\buse the (Bash|Edit|MultiEdit|Write|Glob|Grep) tool\b/i.test(line)) {
      removed.push(line.trim());
    } else {
      kept.push(line);
    }
  }
  return { text: kept.join("\n"), removed };
}

function splitByByteLimit(content, maxBytes = MAX_RULE_BYTES) {
  if (Buffer.byteLength(content, "utf8") <= maxBytes) return [content];
  const lines = content.split(/\r?\n/);
  const chunks = [];
  let current = [];
  let currentBytes = 0;

  for (const line of lines) {
    const lineBytes = Buffer.byteLength(line + "\n", "utf8");
    if (currentBytes + lineBytes > maxBytes && current.length > 0) {
      chunks.push(current.join("\n"));
      current = [];
      currentBytes = 0;
    }
    current.push(line);
    currentBytes += lineBytes;
  }
  if (current.length > 0) chunks.push(current.join("\n"));
  return chunks;
}

export function convertRules(rules = [], outputRulesDir) {
  const migrated = [];
  const warnings = [];
  const usedNames = new Set();

  if (rules.length > 0) ensureDir(outputRulesDir);

  for (const rule of rules) {
    const raw = readTextSafe(rule.filePath) || "";
    const parsed = parseFrontmatter(raw);
    const { text: cleanBody, removed } = sanitizeToolSpecificLines(
      rule.format === "mdc" ? parsed.body : raw.replace(/^\uFEFF/, "")
    );
    if (removed.length > 0) {
      warnings.push(`Rule "${rule.label}": removed ${removed.length} old-tool-specific line(s): ${removed.join(" | ")}`);
    }

    let fm = { trigger: "always_on" };
    if (rule.format === "mdc") {
      const rfm = parsed.frontmatter || {};
      if (rfm.alwaysApply === true) {
        fm = { trigger: "always_on" };
      } else if (rfm.globs && String(rfm.globs).trim()) {
        fm = { trigger: "glob", globs: normalizeCursorGlobs(rfm.globs) };
      } else if (rfm.description && String(rfm.description).trim()) {
        fm = { trigger: "model_decision", description: String(rfm.description).trim() };
      } else {
        fm = { trigger: "manual" };
      }
    }

    const baseName = slugifyKebab(rule.label, "rule");
    const headerStr = formatFrontmatter(fm, "");
    const maxBodyBytes = Math.max(4000, MAX_RULE_BYTES - Buffer.byteLength(headerStr, "utf8") - 64);
    const parts = splitByByteLimit(cleanBody, maxBodyBytes);
    if (parts.length > 1) {
      warnings.push(`Rule "${rule.label}" exceeded 24 KB limit and was split into ${parts.length} files.`);
    }

    parts.forEach((partBody, idx) => {
      let fileBase = parts.length > 1 ? `${baseName}-part${idx + 1}` : baseName;
      if (usedNames.has(fileBase)) {
        fileBase = `${fileBase}-${slugifyKebab(rule.source)}`;
      }
      usedNames.add(fileBase);
      const outPath = path.join(outputRulesDir, `${fileBase}.md`);
      writeTextAtomic(outPath, formatFrontmatter(fm, partBody));
      migrated.push({
        fileName: `${fileBase}.md`,
        source: rule.source,
        trigger: fm.trigger,
        bytes: Buffer.byteLength(partBody, "utf8")
      });
    });
  }

  return { migrated, warnings };
}
