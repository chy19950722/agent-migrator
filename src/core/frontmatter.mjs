/**
 * Lightweight dependency-free YAML frontmatter parser & serializer.
 */

export function parseFrontmatter(text) {
  const raw = String(text || "").replace(/^\uFEFF/, "");
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/);
  if (!match) {
    return { frontmatter: {}, body: raw, hasFrontmatter: false };
  }

  const yamlBlock = match[1];
  const body = match[2] || "";
  const frontmatter = {};
  const lines = yamlBlock.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    const rest = kv[2].trim();

    if (rest === ">-" || rest === ">" || rest === "|-" || rest === "|") {
      const folded = rest.startsWith(">");
      const blockLines = [];
      let baseIndent = null;
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        if (!nextLine.trim()) {
          blockLines.push("");
          i++;
          continue;
        }
        const indentMatch = nextLine.match(/^(\s+)/);
        if (!indentMatch) break;
        if (baseIndent === null) baseIndent = indentMatch[1].length;
        blockLines.push(nextLine.slice(Math.min(baseIndent, indentMatch[1].length)));
        i++;
      }
      while (blockLines.length && !blockLines[blockLines.length - 1]) blockLines.pop();
      frontmatter[key] = folded
        ? blockLines.map(l => l.trim()).join(" ").replace(/\s+/g, " ").trim()
        : blockLines.join("\n");
      continue;
    }

    if (!rest) {
      // Check YAML list items (`  - item`) or indented continuation lines
      const items = [];
      const textLines = [];
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        if (/^\s+-\s+/.test(nextLine)) {
          items.push(unquote(nextLine.replace(/^\s+-\s+/, "").trim()));
          i++;
        } else if (/^\s+/.test(nextLine) && nextLine.trim()) {
          textLines.push(nextLine.trim());
          i++;
        } else {
          break;
        }
      }
      if (items.length > 0) frontmatter[key] = items;
      else if (textLines.length > 0) frontmatter[key] = textLines.join(" ");
      else frontmatter[key] = "";
      continue;
    }

    if (rest.startsWith("[") && rest.endsWith("]")) {
      const inner = rest.slice(1, -1).trim();
      frontmatter[key] = inner
        ? inner.split(",").map(s => unquote(s.trim())).filter(Boolean)
        : [];
      continue;
    }

    if (rest === "true") frontmatter[key] = true;
    else if (rest === "false") frontmatter[key] = false;
    else frontmatter[key] = unquote(rest);
  }

  return { frontmatter, body, hasFrontmatter: true };
}

function unquote(s) {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function formatYamlValue(val) {
  if (typeof val === "boolean" || typeof val === "number") return String(val);
  if (Array.isArray(val)) {
    return `[${val.map(v => (typeof v === "string" && /[:\[\],#]/.test(v) ? JSON.stringify(v) : String(v))).join(", ")}]`;
  }
  const str = String(val ?? "");
  if (str.includes("\n")) {
    return "|-\n" + str.split(/\r?\n/).map(l => `  ${l}`).join("\n");
  }
  if (/[:#\[\]{}&*!|>'"%@`]|^\s|\s$/.test(str) || str === "") {
    return JSON.stringify(str);
  }
  return str;
}

export function formatFrontmatter(fields, body = "") {
  const lines = ["---"];
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) continue;
    lines.push(`${k}: ${formatYamlValue(v)}`);
  }
  lines.push("---");
  const cleanBody = String(body || "").replace(/^\r?\n+/, "");
  return `${lines.join("\n")}\n\n${cleanBody}${cleanBody.endsWith("\n") ? "" : "\n"}`;
}

export function inferDescription(body, fallback = "Migrated skill") {
  const lines = String(body || "").split(/\r?\n/);
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith("#") || t.startsWith("```") || t === "---") continue;
    return t.slice(0, 240);
  }
  return fallback;
}
