import path from "path";
import { ensureDir, readTextSafe, slugifyKebab, writeTextAtomic } from "../core/utils.mjs";
import { formatFrontmatter, inferDescription, parseFrontmatter } from "../core/frontmatter.mjs";

const DEFAULT_ANTIGRAVITY_TOOLS = [
  "read_file",
  "edit_file",
  "write_file",
  "run_command",
  "manage_task",
  "search_web"
];

const TOOL_MAP = {
  read: ["read_file"],
  glob: ["read_file"],
  grep: ["read_file"],
  edit: ["edit_file"],
  multiedit: ["edit_file"],
  write: ["write_file"],
  bash: ["run_command", "manage_task"],
  websearch: ["search_web"],
  webfetch: ["search_web"]
};

function mapTools(rawTools) {
  if (!rawTools || (Array.isArray(rawTools) && rawTools.length === 0)) {
    return { tools: [...DEFAULT_ANTIGRAVITY_TOOLS], dropped: [] };
  }
  const list = Array.isArray(rawTools)
    ? rawTools
    : String(rawTools).split(",").map(s => s.trim()).filter(Boolean);

  const mapped = new Set();
  const dropped = [];
  for (const t of list) {
    const k = t.toLowerCase();
    if (TOOL_MAP[k]) {
      for (const native of TOOL_MAP[k]) mapped.add(native);
    } else {
      dropped.push(t);
    }
  }
  if (mapped.size === 0) {
    return { tools: [...DEFAULT_ANTIGRAVITY_TOOLS], dropped };
  }
  return { tools: [...mapped], dropped };
}

export function convertSubagents(agents = [], outputAgentsDir) {
  const migrated = [];
  const warnings = [];
  const usedNames = new Set();

  if (agents.length > 0) ensureDir(outputAgentsDir);

  for (const agent of agents) {
    const raw = readTextSafe(agent.filePath) || "";
    const { frontmatter, body } = parseFrontmatter(raw);

    let name = slugifyKebab(agent.name, "subagent");
    if (agent.clashesWithAntigravity || usedNames.has(name)) {
      const prefix = slugifyKebab(agent.source.split("-")[0], "ext");
      name = `${prefix}-${name}`;
      warnings.push(`Prefixed colliding subagent "${agent.rawName}" -> "${name}"`);
    }
    usedNames.add(name);

    const { tools, dropped } = mapTools(frontmatter.tools);
    if (dropped.length > 0) {
      warnings.push(`Subagent "${name}": dropped unsupported tool grants (${dropped.join(", ")})`);
    }

    const description =
      frontmatter.description && String(frontmatter.description).trim()
        ? String(frontmatter.description).trim()
        : inferDescription(body, `Migrated subagent ${name} from ${agent.source}`);

    const outFm = {
      name,
      description,
      subagent: true,
      mainAgent: false,
      tools
    };

    const destPath = path.join(outputAgentsDir, `${name}.md`);
    writeTextAtomic(destPath, formatFrontmatter(outFm, body));

    migrated.push({
      name,
      source: agent.source,
      originFile: agent.fileName,
      tools,
      droppedTools: dropped
    });
  }

  return { migrated, warnings };
}
