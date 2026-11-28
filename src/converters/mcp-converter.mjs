import { isSecretKey, resolveAbsPath, slugifyKebab } from "../core/utils.mjs";

function extractVarsFromString(str, outVars) {
  if (typeof str !== "string") return str;
  let result = str;

  // ${env:VAR} -> ${VAR}
  result = result.replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, v) => {
    addVar(outVars, v);
    return `\${${v}}`;
  });

  // ${VAR:-default} -> ${VAR}
  result = result.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*):-([^}]*)\}/g, (_, v, defVal) => {
    addVar(outVars, v, `Default in source config: ${defVal}`);
    return `\${${v}}`;
  });

  // ${VAR}
  result = result.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, v) => {
    addVar(outVars, v);
    return `\${${v}}`;
  });

  // Bare $VAR (avoid replacing inside already normalized ${VAR})
  result = result.replace(/(^|[^$])\$([A-Za-z_][A-Za-z0-9_]*)\b/g, (m, pre, v) => {
    addVar(outVars, v);
    return `${pre}\${${v}}`;
  });

  return result;
}

function addVar(map, name, extraDesc = "") {
  if (!map.has(name)) {
    const title = name
      .split("_")
      .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");
    map.set(name, {
      name,
      title,
      description: extraDesc ? `${title} (${extraDesc})` : `Environment/credential value for ${name}`
    });
  } else if (extraDesc && !map.get(name).description.includes(extraDesc)) {
    map.get(name).description += `; ${extraDesc}`;
  }
}

function isPassThroughEnv(key, val) {
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  return (
    trimmed === `\${${key}}` ||
    trimmed === `$${key}` ||
    trimmed === `\${env:${key}}`
  );
}

export function convertMcpServers(
  servers,
  { existingAntigravity = [], homeDir, workspaceDir = null, bridgeSse = false } = {}
) {
  const mcpServers = {};
  const usedNames = new Set(existingAntigravity);
  const warnings = [];
  const skipped = [];
  const allRequiredVariables = [];

  for (const item of servers) {
    const raw = item.raw || {};
    const varsMap = new Map();

    if (item.isLegacySse && !bridgeSse) {
      skipped.push({
        name: item.name,
        source: item.source,
        reason: `Legacy SSE transport (${item.redacted.url || "sse"}) is unsupported directly; re-run with --bridge-sse to wrap with npx -y mcp-remote`
      });
      continue;
    }

    let outName = slugifyKebab(item.name, "mcp-server");
    if (usedNames.has(outName)) {
      const prefix = slugifyKebab(item.source.split("-")[0], "ext");
      outName = `${prefix}-${outName}`;
      let idx = 2;
      while (usedNames.has(outName)) {
        outName = `${prefix}-${slugifyKebab(item.name)}-${idx++}`;
      }
      warnings.push(`Renamed colliding MCP server "${item.name}" (${item.source}) to "${outName}"`);
    }
    usedNames.add(outName);

    const entry = {};

    if (item.isLegacySse && bridgeSse) {
      const targetUrl = extractVarsFromString(item.redacted.url, varsMap);
      entry.command = "npx";
      entry.args = ["-y", "mcp-remote", targetUrl];
      warnings.push(`Bridged legacy SSE server "${outName}" via npx -y mcp-remote`);
    } else if (raw.command) {
      entry.command = extractVarsFromString(String(raw.command), varsMap);
      if (Array.isArray(raw.args)) {
        entry.args = raw.args.map(a => extractVarsFromString(String(a), varsMap));
      }
      if (raw.cwd) {
        entry.cwd = resolveAbsPath(String(raw.cwd), { homeDir, workspaceDir });
      }
      if (raw.env && typeof raw.env === "object") {
        const cleanEnv = {};
        for (const [k, v] of Object.entries(raw.env)) {
          if (isPassThroughEnv(k, v)) continue;
          cleanEnv[k] = typeof v === "string" ? extractVarsFromString(v, varsMap) : String(v);
        }
        if (Object.keys(cleanEnv).length > 0) entry.env = cleanEnv;
      }
    } else {
      const url = raw.url || raw.httpUrl || raw.serverUrl;
      if (!url) {
        skipped.push({ name: item.name, source: item.source, reason: "Missing command or url" });
        continue;
      }
      entry.url = extractVarsFromString(String(url), varsMap);
      const headers = {};
      const srcHeaders = raw.headers || raw.http_headers || {};
      for (const [hk, hv] of Object.entries(srcHeaders)) {
        headers[hk] = extractVarsFromString(String(hv), varsMap);
      }
      if (raw.env_http_headers && typeof raw.env_http_headers === "object") {
        for (const [hk, envVar] of Object.entries(raw.env_http_headers)) {
          addVar(varsMap, String(envVar));
          headers[hk] = `\${${envVar}}`;
        }
      }
      if (raw.bearer_token_env_var) {
        const bv = String(raw.bearer_token_env_var);
        addVar(varsMap, bv);
        headers.Authorization = `Bearer \${${bv}}`;
      }
      if (Object.keys(headers).length > 0) entry.headers = headers;
    }

    if (typeof raw.disabled === "boolean") entry.disabled = raw.disabled;
    if (varsMap.size > 0) {
      entry.variables = [...varsMap.values()];
      allRequiredVariables.push({ server: outName, variables: entry.variables.map(v => v.name) });
    }

    mcpServers[outName] = entry;
  }

  return { mcpServers, warnings, skipped, requiredVariables: allRequiredVariables };
}
