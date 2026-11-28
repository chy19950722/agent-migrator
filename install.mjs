#!/usr/bin/env node
import { runCli } from "./src/cli.mjs";

const args = process.argv.slice(2);
const finalArgs = args.length > 0 ? args : ["install", "--target", "auto"];

runCli(finalArgs)
  .then(code => process.exit(code))
  .catch(err => {
    console.error(`[agent-migrator] ${err?.message || err}`);
    process.exit(1);
  });
