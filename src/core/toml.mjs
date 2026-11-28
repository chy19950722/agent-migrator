/**
 * Lightweight dependency-free TOML parser and serializer tailored for
 * Codex config.toml and Gemini CLI command .toml files.
 */

export function parseToml(input) {
  const src = String(input || "").replace(/^\uFEFF/, "");
  const root = {};
  let currentTable = root;
  let i = 0;
  const len = src.length;

  function skipWs() {
    while (i < len && (src[i] === " " || src[i] === "\t")) i++;
  }

  function skipWsAndNewlines() {
    while (i < len) {
      const ch = src[i];
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        i++;
      } else if (ch === "#") {
        while (i < len && src[i] !== "\n") i++;
      } else {
        break;
      }
    }
  }

  function skipLineTail() {
    skipWs();
    if (i < len && src[i] === "#") {
      while (i < len && src[i] !== "\n") i++;
    }
    if (i < len && src[i] === "\r") i++;
    if (i < len && src[i] === "\n") i++;
  }

  function parseBasicString(multiline = false) {
    i += multiline ? 3 : 1;
    if (multiline && src[i] === "\r") i++;
    if (multiline && src[i] === "\n") i++;
    let out = "";
    while (i < len) {
      if (multiline && src.slice(i, i + 3) === '"""') {
        i += 3;
        return out;
      }
      if (!multiline && src[i] === '"') {
        i++;
        return out;
      }
      if (src[i] === "\\") {
        i++;
        const esc = src[i++];
        if (esc === '"') out += '"';
        else if (esc === "\\") out += "\\";
        else if (esc === "n") out += "\n";
        else if (esc === "r") out += "\r";
        else if (esc === "t") out += "\t";
        else if (esc === "b") out += "\b";
        else if (esc === "f") out += "\f";
        else if (esc === "u") {
          out += String.fromCodePoint(parseInt(src.slice(i, i + 4), 16));
          i += 4;
        } else if (esc === "U") {
          out += String.fromCodePoint(parseInt(src.slice(i, i + 8), 16));
          i += 8;
        } else if (multiline && (esc === "\n" || esc === "\r" || esc === " " || esc === "\t")) {
          while (i < len && " \t\r\n".includes(src[i])) i++;
        } else {
          out += esc || "";
        }
      } else {
        out += src[i++];
      }
    }
    throw new Error("Unterminated TOML basic string");
  }

  function parseLiteralString(multiline = false) {
    i += multiline ? 3 : 1;
    if (multiline && src[i] === "\r") i++;
    if (multiline && src[i] === "\n") i++;
    let out = "";
    while (i < len) {
      if (multiline && src.slice(i, i + 3) === "'''") {
        i += 3;
        return out;
      }
      if (!multiline && src[i] === "'") {
        i++;
        return out;
      }
      out += src[i++];
    }
    throw new Error("Unterminated TOML literal string");
  }

  function parseKeyPart() {
    skipWs();
    if (src[i] === '"') return parseBasicString(false);
    if (src[i] === "'") return parseLiteralString(false);
    let key = "";
    while (i < len && /[A-Za-z0-9_-]/.test(src[i])) {
      key += src[i++];
    }
    if (!key) throw new Error(`Invalid TOML key at index ${i}: ${src.slice(i, i + 20)}`);
    return key;
  }

  function parseDottedKey() {
    const parts = [parseKeyPart()];
    while (true) {
      skipWs();
      if (src[i] === ".") {
        i++;
        parts.push(parseKeyPart());
      } else {
        break;
      }
    }
    return parts;
  }

  function ensurePath(base, parts) {
    let cur = base;
    for (const part of parts) {
      if (cur[part] === undefined) {
        cur[part] = {};
      } else if (Array.isArray(cur[part])) {
        cur = cur[part][cur[part].length - 1];
        continue;
      }
      cur = cur[part];
    }
    return cur;
  }

  function ensureArrayTable(base, parts) {
    let cur = base;
    for (let idx = 0; idx < parts.length - 1; idx++) {
      const part = parts[idx];
      if (cur[part] === undefined) cur[part] = {};
      cur = Array.isArray(cur[part]) ? cur[part][cur[part].length - 1] : cur[part];
    }
    const last = parts[parts.length - 1];
    if (!Array.isArray(cur[last])) cur[last] = [];
    const obj = {};
    cur[last].push(obj);
    return obj;
  }

  function setDottedValue(base, parts, val) {
    let cur = base;
    for (let idx = 0; idx < parts.length - 1; idx++) {
      const part = parts[idx];
      if (cur[part] === undefined || typeof cur[part] !== "object") cur[part] = {};
      cur = cur[part];
    }
    cur[parts[parts.length - 1]] = val;
  }

  function parseArray() {
    i++; // [
    const arr = [];
    while (i < len) {
      skipWsAndNewlines();
      if (src[i] === "]") {
        i++;
        return arr;
      }
      arr.push(parseValue());
      skipWsAndNewlines();
      if (src[i] === ",") {
        i++;
      } else if (src[i] === "]") {
        i++;
        return arr;
      } else {
        throw new Error(`Expected ',' or ']' in TOML array at ${i}`);
      }
    }
    throw new Error("Unterminated TOML array");
  }

  function parseInlineTable() {
    i++; // {
    const obj = {};
    while (i < len) {
      skipWs();
      if (src[i] === "}") {
        i++;
        return obj;
      }
      const keyParts = parseDottedKey();
      skipWs();
      if (src[i] !== "=") throw new Error(`Expected '=' in inline table at ${i}`);
      i++;
      skipWs();
      const val = parseValue();
      setDottedValue(obj, keyParts, val);
      skipWs();
      if (src[i] === ",") {
        i++;
      } else if (src[i] === "}") {
        i++;
        return obj;
      } else {
        throw new Error(`Expected ',' or '}' in inline table at ${i}`);
      }
    }
    throw new Error("Unterminated TOML inline table");
  }

  function parseValue() {
    skipWs();
    if (src.slice(i, i + 3) === '"""') return parseBasicString(true);
    if (src[i] === '"') return parseBasicString(false);
    if (src.slice(i, i + 3) === "'''") return parseLiteralString(true);
    if (src[i] === "'") return parseLiteralString(false);
    if (src[i] === "[") return parseArray();
    if (src[i] === "{") return parseInlineTable();

    let token = "";
    while (i < len && !/[\s,\}\]#]/.test(src[i])) {
      token += src[i++];
    }
    if (token === "true") return true;
    if (token === "false") return false;
    const cleanNum = token.replace(/_/g, "");
    if (/^[+-]?(0x[0-9a-fA-F]+|0o[0-7]+|0b[01]+|\d+)$/.test(cleanNum)) {
      return Number(cleanNum);
    }
    if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(cleanNum)) {
      return Number(cleanNum);
    }
    return token;
  }

  while (i < len) {
    skipWsAndNewlines();
    if (i >= len) break;
    if (src[i] === "[") {
      const isArrayTable = src[i + 1] === "[";
      i += isArrayTable ? 2 : 1;
      const parts = parseDottedKey();
      skipWs();
      if (isArrayTable) {
        if (src.slice(i, i + 2) !== "]]") throw new Error(`Expected ']]' at ${i}`);
        i += 2;
        currentTable = ensureArrayTable(root, parts);
      } else {
        if (src[i] !== "]") throw new Error(`Expected ']' at ${i}`);
        i++;
        currentTable = ensurePath(root, parts);
      }
      skipLineTail();
    } else {
      const keyParts = parseDottedKey();
      skipWs();
      if (src[i] !== "=") throw new Error(`Expected '=' after key at ${i}: ${src.slice(i, i + 20)}`);
      i++;
      const val = parseValue();
      setDottedValue(currentTable, keyParts, val);
      skipLineTail();
    }
  }

  return root;
}

function formatTomlKey(k) {
  return /^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k);
}

function formatTomlValue(v) {
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map(formatTomlValue).join(", ")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v).map(([k, val]) => `${formatTomlKey(k)} = ${formatTomlValue(val)}`);
    return `{ ${entries.join(", ")} }`;
  }
  return '""';
}

export function stringifyTomlSection(sectionPath, obj) {
  const lines = [`[${sectionPath}]`];
  const nested = [];
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined || v === null) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      nested.push([k, v]);
    } else {
      lines.push(`${formatTomlKey(k)} = ${formatTomlValue(v)}`);
    }
  }
  for (const [k, v] of nested) {
    lines.push("");
    lines.push(stringifyTomlSection(`${sectionPath}.${formatTomlKey(k)}`, v));
  }
  return lines.join("\n");
}
