import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { buildMigratedPlugin } from "../src/builders/plugin-builder.mjs";
import { installPlugin, uninstallPlugin } from "../src/builders/harness-installer.mjs";
import { REPO_ROOT } from "../src/cli.mjs";

test("end-to-end migration builds universal plugin bundle and installs/uninstalls cleanly", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ag-e2e-"));
  try {
    // Seed existing Antigravity, Claude, and Codex setups
    fs.mkdirSync(path.join(home, ".gemini", "config", "skills", "ag-standalone"), { recursive: true });
    fs.writeFileSync(path.join(home, ".gemini", "config", "skills", "ag-standalone", "SKILL.md"), "---\nname: ag-standalone\ndescription: Native AG\n---\nAG\n");

    fs.mkdirSync(path.join(home, ".gemini", "config", "plugins", "existing-pack", "skills", "dup-skill"), { recursive: true });
    fs.writeFileSync(path.join(home, ".gemini", "config", "plugins", "existing-pack", "skills", "dup-skill", "SKILL.md"), "---\nname: dup-skill\ndescription: Same\n---\nBody\n");

    fs.mkdirSync(path.join(home, ".claude", "skills", "dup-skill"), { recursive: true });
    fs.writeFileSync(path.join(home, ".claude", "skills", "dup-skill", "SKILL.md"), "---\nname: dup-skill\ndescription: Same\n---\nBody\n");

    fs.mkdirSync(path.join(home, ".claude", "skills", "unique-skill"), { recursive: true });
    fs.writeFileSync(path.join(home, ".claude", "skills", "unique-skill", "SKILL.md"), "---\nname: unique-skill\ndescription: Unique\n---\nHello\n");

    fs.mkdirSync(path.join(home, ".codex"), { recursive: true });
    fs.writeFileSync(path.join(home, ".codex", "AGENTS.md"), "# Global Rule\nWrite tests.\n");

    // 1. Migrate into a universal plugin
    const migrated = await buildMigratedPlugin({
      homeDir: home,
      pluginName: "my-portable-bundle",
      format: "universal"
    });
    assert.equal(migrated.counts.skills, 1);
    assert.equal(migrated.counts.rules, 1);
    assert.ok(fs.existsSync(path.join(migrated.targetDir, "plugin.json")));
    assert.ok(fs.existsSync(path.join(migrated.targetDir, ".claude-plugin", "plugin.json")));
    assert.ok(fs.existsSync(path.join(migrated.targetDir, ".codex-plugin", "plugin.json")));
    assert.ok(fs.existsSync(path.join(migrated.targetDir, ".cursor-plugin", "plugin.json")));
    assert.ok(fs.existsSync(path.join(migrated.targetDir, "gemini-extension.json")));
    assert.ok(fs.existsSync(path.join(migrated.targetDir, "AGENTS.md")));

    // 2. One-click install & uninstall of agent-migrator across all harnesses in temp home
    const installed = installPlugin({ sourceRoot: REPO_ROOT, homeDir: home, target: "auto" });
    assert.ok(installed.targets.includes("antigravity"));
    assert.ok(installed.targets.includes("claude"));
    assert.ok(installed.targets.includes("codex"));
    assert.ok(fs.existsSync(path.join(home, ".gemini", "config", "plugins", "agent-migrator", "plugin.json")));
    assert.ok(fs.existsSync(path.join(home, ".claude", "skills", "migrate-everything", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(home, ".codex", "skills", "archive-conversations", "SKILL.md")));

    const removed = uninstallPlugin({ sourceRoot: REPO_ROOT, homeDir: home });
    assert.ok(removed.removed.length >= 3);
    assert.equal(fs.existsSync(path.join(home, ".gemini", "config", "plugins", "agent-migrator")), false);
    assert.equal(fs.existsSync(path.join(home, ".claude", "skills", "unique-skill")), true);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
