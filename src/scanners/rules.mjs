import path from "path";
import { exists, getHomeDir, readTextSafe, sha256File, walkFiles } from "../core/utils.mjs";
import { parseFrontmatter } from "../core/frontmatter.mjs";

export function scanRules({ homeDir = getHomeDir(), workspaceDir = null } = {}) {
  const rules = [];
  const skipped = [];

  const candidates = [
    { source: "claude", label: "claude-global", filePath: path.join(homeDir, ".claude", "CLAUDE.md"), scope: "global", format: "markdown" },
    { source: "codex", label: "codex-global", filePath: path.join(homeDir, ".codex", "AGENTS.md"), scope: "global", format: "markdown" },
    { source: "gemini", label: "gemini-global", filePath: path.join(homeDir, ".gemini", "GEMINI.md"), scope: "global", format: "markdown" }
  ];

  for (const item of candidates) {
    if (!exists(item.filePath)) continue;
    const text = readTextSafe(item.filePath) || "";
    if (!text.trim()) continue;
    rules.push({
      kind: "rule",
      ...item,
      bytes: Buffer.byteLength(text, "utf8"),
      sha256: sha256File(item.filePath)
    });
  }

  // Claude modular rules (~/.claude/rules/**/*.md)
  const claudeRulesDir = path.join(homeDir, ".claude", "rules");
  for (const f of walkFiles(claudeRulesDir, n => n.endsWith(".md"))) {
    const rel = path.relative(claudeRulesDir, f.path).replace(/\\/g, "/");
    rules.push({
      kind: "rule",
      source: "claude",
      label: `claude-rule-${rel.replace(/\.md$/i, "").replace(/\//g, "-")}`,
      filePath: f.path,
      scope: "global",
      format: "markdown",
      bytes: f.size,
      sha256: sha256File(f.path)
    });
  }

  // Codex rules (~/.codex/rules/**/*)
  const codexRulesDir = path.join(homeDir, ".codex", "rules");
  for (const f of walkFiles(codexRulesDir, n => /\.(md|txt|rules)$/i.test(n))) {
    const rel = path.relative(codexRulesDir, f.path).replace(/\\/g, "/");
    rules.push({
      kind: "rule",
      source: "codex",
      label: `codex-rule-${rel.replace(/\.[^.]+$/, "").replace(/\//g, "-")}`,
      filePath: f.path,
      scope: "global",
      format: "markdown",
      bytes: f.size,
      sha256: sha256File(f.path)
    });
  }

  // Workspace rules if workspaceDir is explicitly supplied
  if (workspaceDir) {
    for (const [fname, source] of [["CLAUDE.md", "claude-workspace"], ["AGENTS.md", "codex-workspace"]]) {
      const p = path.join(workspaceDir, fname);
      if (exists(p)) {
        const text = readTextSafe(p) || "";
        if (text.trim()) {
          rules.push({
            kind: "rule",
            source,
            label: `${source}`,
            filePath: p,
            scope: "workspace",
            format: "markdown",
            bytes: Buffer.byteLength(text, "utf8"),
            sha256: sha256File(p)
          });
        }
      }
    }
    const cursorRulesDir = path.join(workspaceDir, ".cursor", "rules");
    for (const f of walkFiles(cursorRulesDir, n => n.endsWith(".mdc") || n.endsWith(".md"))) {
      const text = readTextSafe(f.path) || "";
      const { frontmatter } = parseFrontmatter(text);
      rules.push({
        kind: "rule",
        source: "cursor-workspace",
        label: path.basename(f.path, path.extname(f.path)),
        filePath: f.path,
        scope: "workspace",
        format: "mdc",
        frontmatter,
        bytes: f.size,
        sha256: sha256File(f.path)
      });
    }
  }

  return { rules, skipped };
}
