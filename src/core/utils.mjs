import fs from "fs";
import path from "path";
import os from "os";
import crypto from "crypto";

export function getHomeDir(override) {
  return override || process.env.AGENT_MIGRATOR_HOME || os.homedir();
}

export function getAppDataDirs(homeDir = getHomeDir()) {
  if (process.platform === "win32") {
    return {
      roaming: process.env.APPDATA || path.join(homeDir, "AppData", "Roaming"),
      local: process.env.LOCALAPPDATA || path.join(homeDir, "AppData", "Local")
    };
  }
  if (process.platform === "darwin") {
    const appSup = path.join(homeDir, "Library", "Application Support");
    return { roaming: appSup, local: appSup };
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(homeDir, ".config");
  return { roaming: xdg, local: path.join(homeDir, ".local", "share") };
}

export function exists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

export function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

export function readTextSafe(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}

export function readJsonSafe(p) {
  try {
    const raw = fs.readFileSync(p, "utf8");
    return JSON.parse(stripJsonComments(raw));
  } catch {
    return null;
  }
}

export function stripJsonComments(str) {
  let out = "";
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    const next = str[i + 1];
    if (inStr) {
      out += c;
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
      continue;
    }
    if (c === "/" && next === "/") {
      while (i < str.length && str[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (c === "/" && next === "*") {
      i += 2;
      while (i < str.length && !(str[i] === "*" && str[i + 1] === "/")) i++;
      i++;
      continue;
    }
    out += c;
  }
  // Remove trailing commas outside strings before } or ]
  return out.replace(/,\s*([}\]])/g, "$1");
}

export function writeTextAtomic(filePath, content) {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, filePath);
}

export function writeJsonPretty(filePath, data) {
  writeTextAtomic(filePath, JSON.stringify(data, null, 2) + "\n");
}

export function sha256Text(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

export function sha256File(filePath) {
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
  } catch {
    return null;
  }
}

export function lsEntries(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

export function walkFiles(dir, filterFn = null, maxDepth = 6, depth = 0) {
  const results = [];
  if (depth > maxDepth || !exists(dir)) return results;
  for (const entry of lsEntries(dir)) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      results.push(...walkFiles(full, filterFn, maxDepth, depth + 1));
    } else if (entry.isFile()) {
      if (!filterFn || filterFn(entry.name, full)) {
        try {
          const st = fs.statSync(full);
          results.push({ path: full, name: entry.name, size: st.size, mtimeMs: st.mtimeMs });
        } catch {}
      }
    }
  }
  return results;
}

export function copyDirRecursive(srcDir, dstDir, { exclude = [] } = {}) {
  ensureDir(dstDir);
  const excludeSet = new Set(exclude);
  for (const entry of lsEntries(srcDir)) {
    if (excludeSet.has(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    let stat;
    try {
      stat = fs.statSync(srcPath);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      copyDirRecursive(srcPath, dstPath, { exclude });
    } else if (stat.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

export function slugifyKebab(raw, fallback = "item") {
  const cleaned = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "");
  return cleaned || fallback;
}

export function resolveAbsPath(rawPath, { homeDir = getHomeDir(), workspaceDir = null, pluginRoot = null } = {}) {
  if (!rawPath || typeof rawPath !== "string") return rawPath;
  let p = rawPath.trim();
  if (pluginRoot) {
    p = p.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, pluginRoot);
  }
  if (workspaceDir) {
    p = p.replace(/\$\{workspaceFolder\}/g, workspaceDir);
  }
  p = p.replace(/\$\{HOME\}/g, homeDir).replace(/\$HOME\b/g, homeDir);
  if (p === "~") p = homeDir;
  else if (p.startsWith("~/") || p.startsWith("~\\")) {
    p = path.join(homeDir, p.slice(2));
  }
  if (!path.isAbsolute(p) && workspaceDir) {
    p = path.resolve(workspaceDir, p);
  }
  return p;
}

export function isSecretKey(key) {
  return /token|key|secret|password|passwd|auth|cookie|credential|bearer|private/i.test(String(key || ""));
}

export function redactEnvOrHeaders(obj, redactAll = true) {
  if (!obj || typeof obj !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (redactAll || isSecretKey(k)) {
      out[k] = typeof v === "string" && /^\$\{[A-Za-z0-9_]+\}$/.test(v) ? v : "<REDACTED>";
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}
