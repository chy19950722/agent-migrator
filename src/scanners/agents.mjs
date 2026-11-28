import path from "path";
import { exists, getHomeDir, lsEntries, readTextSafe, sha256File, slugifyKebab, walkFiles } from "../core/utils.mjs";
import { parseFrontmatter } from "../core/frontmatter.mjs";

const BUILTIN_AGENT_NAMES = new Set(["self", "browser", "research", "deepagent", "review-agent"]);

export function scanSubagents({ homeDir = getHomeDir(), workspaceDir = null } = {}) {
  const agents = [];
  const existingAntigravity = new Set(BUILTIN_AGENT_NAMES);

  const agAgentsDir = path.join(homeDir, ".gemini", "config", "agents");
  for (const e of lsEntries(agAgentsDir)) {
    if (e.name.endsWith(".md")) {
      existingAntigravity.add(e.name.replace(/\.md$/i, ""));
    }
  }
  const agPluginsDir = path.join(homeDir, ".gemini", "config", "plugins");
  for (const p of lsEntries(agPluginsDir)) {
    const pa = path.join(agPluginsDir, p.name, "agents");
    for (const e of lsEntries(pa)) {
      if (e.name.endsWith(".md")) existingAntigravity.add(e.name.replace(/\.md$/i, ""));
    }
  }

  const roots = [
    { source: "claude", dir: path.join(homeDir, ".claude", "agents") },
    { source: "codex", dir: path.join(homeDir, ".codex", "agents") }
  ];
  if (workspaceDir) {
    roots.push({ source: "workspace-claude", dir: path.join(workspaceDir, ".claude", "agents") });
  }

  for (const { source, dir } of roots) {
    if (!exists(dir)) continue;
    for (const f of walkFiles(dir, n => n.endsWith(".md"))) {
      const text = readTextSafe(f.path) || "";
      const { frontmatter } = parseFrontmatter(text);
      const base = path.basename(f.path, ".md");
      const rawName = frontmatter.name ? String(frontmatter.name).trim() : base;
      const slug = slugifyKebab(rawName, slugifyKebab(base, "agent"));
      agents.push({
        kind: "agent",
        source,
        fileName: path.basename(f.path),
        filePath: f.path,
        rawName,
        name: slug,
        description: frontmatter.description || "",
        tools: frontmatter.tools || null,
        clashesWithAntigravity: existingAntigravity.has(slug) || existingAntigravity.has(rawName),
        sha256: sha256File(f.path)
      });
    }
  }

  return {
    agents,
    existingNames: [...existingAntigravity]
  };
}
