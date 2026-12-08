#!/usr/bin/env node
/**
 * Publish the built documentation to the public docs-only repository.
 *
 * The source repository stays private. Only the generated static HTML in
 * `_site/` is copied to the public repository, which GitHub Pages serves.
 *
 * Usage:
 *   node docs-site/publish.mjs
 *   DOCS_REPO=owner/name node docs-site/publish.mjs
 *
 * Requires an authenticated `git` remote (gh credential helper is enough).
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const DOCS_REPO = process.env.DOCS_REPO || "acharyanandusaji/RareFinds-docs";
const [OWNER, NAME] = DOCS_REPO.split("/");
const SITE_URL =
  process.env.SITE_URL || `https://${OWNER}.github.io/${NAME}/`;

if (!OWNER || !NAME) {
  console.error("DOCS_REPO must look like owner/name");
  process.exit(1);
}

const run = (command, args, options = {}) =>
  execFileSync(command, args, { stdio: "inherit", ...options });

console.log(`Building docs for ${SITE_URL}`);
run(process.execPath, [join(HERE, "build.mjs")], {
  env: { ...process.env, SITE_URL },
});

const work = mkdtempSync(join(tmpdir(), "rarefinds-docs-"));
try {
  console.log(`Cloning ${DOCS_REPO}`);
  run("git", ["clone", "--depth", "1", `https://github.com/${DOCS_REPO}.git`, work]);

  for (const entry of readdirSync(work)) {
    if (entry === ".git") continue;
    rmSync(join(work, entry), { recursive: true, force: true });
  }
  cpSync(join(ROOT, "_site"), work, { recursive: true });

  const status = execFileSync("git", ["status", "--porcelain"], {
    cwd: work,
    encoding: "utf8",
  });
  if (!status.trim()) {
    console.log("No documentation changes to publish.");
    process.exit(0);
  }

  const date = new Date().toISOString().slice(0, 10);
  run("git", ["add", "-A"], { cwd: work });
  run(
    "git",
    ["commit", "-m", `docs: publish ${date}`, "-m", "Generated from the private RareFinds repository."],
    { cwd: work },
  );
  run("git", ["push", "origin", "HEAD:main"], { cwd: work });
  console.log(`Published: ${SITE_URL}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
