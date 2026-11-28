import test from "node:test";
import assert from "node:assert/strict";
import { parseToml, stringifyTomlSection } from "../src/core/toml.mjs";

test("parseToml handles Windows literal strings, quoted table keys, inline tables, and arrays", () => {
  const input = `
model = "gpt-test"

[mcp_servers.node_repl]
args = ["-y", "pkg"]
command = 'C:\\Users\\Demo\\bin\\node_repl.exe'
startup_timeout_sec = 120

[mcp_servers.node_repl.env]
NODE_REPL_TRUSTED_SERVICES = '{"browser":"C:/Users/Demo/service.mjs"}'
TIMEOUT = "1000"

[mcp_servers."my-remote"]
url = "https://example.com/mcp"
bearer_token_env_var = "MY_API_KEY"
env_http_headers = { "X-Custom" = "CUSTOM_HDR" }

[projects.'D:\\Work\\Test']
trust_level = "trusted"
`;
  const parsed = parseToml(input);
  assert.equal(parsed.model, "gpt-test");
  assert.equal(parsed.mcp_servers.node_repl.command, "C:\\Users\\Demo\\bin\\node_repl.exe");
  assert.deepEqual(parsed.mcp_servers.node_repl.args, ["-y", "pkg"]);
  assert.equal(parsed.mcp_servers.node_repl.startup_timeout_sec, 120);
  assert.equal(parsed.mcp_servers["my-remote"].bearer_token_env_var, "MY_API_KEY");
  assert.equal(parsed.mcp_servers["my-remote"].env_http_headers["X-Custom"], "CUSTOM_HDR");
  assert.equal(parsed.projects["D:\\Work\\Test"].trust_level, "trusted");
});

test("stringifyTomlSection round-trips simple server config", () => {
  const txt = stringifyTomlSection("mcp_servers.demo", {
    command: "npx",
    args: ["-y", "server"],
    env: { TOKEN: "abc" }
  });
  const parsed = parseToml(txt);
  assert.equal(parsed.mcp_servers.demo.command, "npx");
  assert.deepEqual(parsed.mcp_servers.demo.args, ["-y", "server"]);
  assert.equal(parsed.mcp_servers.demo.env.TOKEN, "abc");
});
