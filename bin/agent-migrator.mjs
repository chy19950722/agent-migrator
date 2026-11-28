#!/usr/bin/env node
import { runCli } from "../src/cli.mjs";

runCli(process.argv.slice(2))
  .then(code => process.exit(code))
  .catch(err => {
    console.error(`[agent-migrator] ${err?.message || err}`);
    process.exit(1);
  });
