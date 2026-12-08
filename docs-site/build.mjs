#!/usr/bin/env node
/**
 * Build the read-only documentation site from repository Markdown.
 *
 * Output: <repo>/_site (gitignored). Designed for GitHub Pages, including
 * project pages served from a subpath, so every internal URL is relative.
 *
 * No HTML from the source is trusted: `html: false` plus comment stripping.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import MarkdownIt from "markdown-it";
import anchor from "markdown-it-anchor";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const OUT = join(ROOT, "_site");

const SOURCE_REPO = process.env.SOURCE_REPO || "";
const SITE_URL = (process.env.SITE_URL || "https://acharyanandusaji.github.io/RareFinds-docs/").replace(/\/?$/, "/");

const pages = [
  { src: "README.md", out: "index.html", label: "Overview", group: "Start" },
  { src: "CHANGELOG.md", out: "changelog.html", label: "Changelog", group: "Start" },
  { src: "ARCHITECTURE.md", out: "architecture.html", label: "Architecture", group: "Contracts" },
  { src: "FEATURES.md", out: "features.html", label: "Features", group: "Contracts" },
  { src: "docs/DECISIONS.md", out: "decisions.html", label: "Decisions", group: "Contracts" },
  { src: "docs/EVENTS.md", out: "events.html", label: "Events", group: "Contracts" },
  { src: "docs/PERMISSIONS.md", out: "permissions.html", label: "Permissions", group: "Contracts" },
  { src: "docs/PROVIDERS.md", out: "providers.html", label: "Providers", group: "Contracts" },
];

const linkMap = new Map(pages.map((page) => [page.src, page.out]));
const warnings = [];

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function rewriteHref(href, fromSrc) {
  if (!href) return href;
  if (/^(https?:|mailto:|tel:|data:|\/)/i.test(href)) return href;
  const hashIndex = href.indexOf("#");
  const pathPart = hashIndex === -1 ? href : href.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : href.slice(hashIndex);
  if (!pathPart) return href;

  const fromDir = posix.dirname(fromSrc);
  let resolved = posix.normalize(posix.join(fromDir === "." ? "" : fromDir, pathPart));
  if (resolved.startsWith("./")) resolved = resolved.slice(2);

  const mapped = linkMap.get(resolved);
  if (mapped) return mapped + hash;
  if (resolved.endsWith(".md")) {
    warnings.push(`${fromSrc}: unresolved Markdown link "${href}"`);
  }
  return href;
}

function createMarkdown() {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: false,
    breaks: false,
  }).use(anchor, {
    slugify: (value) =>
      value
        .toLowerCase()
        .trim()
        .replace(/<[^>]+>/g, "")
        .replace(/[^\p{L}\p{N}\s-]/gu, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-"),
    tabIndex: false,
  });

  // Mermaid fences become render targets, not highlighted code.
  const defaultFence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (token.info.trim().toLowerCase() === "mermaid") {
      return `<div class="mermaid">${escapeHtml(token.content)}</div>\n`;
    }
    return defaultFence(tokens, idx, options, env, self);
  };

  // Horizontal scroll for wide tables without breaking the prose width.
  md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n';
  md.renderer.rules.table_close = () => "</table></div>\n";

  // Rewrite repository-relative Markdown links to built .html pages.
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const href = token.attrGet("href");
    if (href) token.attrSet("href", rewriteHref(href, env.src));
    return self.renderToken(tokens, idx, options);
  };

  return md;
}

const md = createMarkdown();

function renderPage(page) {
  const raw = readFileSync(join(ROOT, page.src), "utf8");
  // Strip checker markers and any other HTML comments; they are build metadata.
  const source = raw.replace(/<!--[\s\S]*?-->/g, "");
  const env = { src: page.src };
  const tokens = md.parse(source, env);

  let title = page.label;
  const toc = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.type !== "heading_open") continue;
    const inline = tokens[i + 1];
    const text = inline?.content?.replace(/[*_`[\]]/g, "").trim() ?? "";
    if (!text) continue;
    if (token.tag === "h1" && title === page.label) title = text;
    if (token.tag === "h2" || token.tag === "h3") {
      toc.push({ level: token.tag, text, id: token.attrGet("id") ?? "" });
    }
  }

  const body = md.renderer.render(tokens, md.options, env);

  const nav = ["Start", "Contracts"]
    .map((group) => {
      const items = pages
        .filter((candidate) => candidate.group === group)
        .map((candidate) => {
          const current = candidate.src === page.src;
          return `<li><a href="${candidate.out}"${current ? ' aria-current="page"' : ""}>${escapeHtml(candidate.label)}</a></li>`;
        })
        .join("\n          ");
      return `<div class="nav-group"><p class="nav-title">${group}</p><ul>${items}</ul></div>`;
    })
    .join("\n        ");

  const tocHtml =
    toc.length > 0
      ? `<p class="toc-title">On this page</p><ul>${toc
          .map(
            (item) =>
              `<li class="toc-${item.level}"><a href="#${escapeHtml(item.id)}">${escapeHtml(item.text)}</a></li>`,
          )
          .join("")}</ul>`
      : `<p class="toc-title">On this page</p><p class="toc-empty">No sections.</p>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} · RareFinds Docs</title>
  <meta name="description" content="RareFinds Phase 0 engineering documentation: architecture, schema contract, decisions, events, permissions, and providers.">
  <meta name="color-scheme" content="light dark">
  <meta property="og:title" content="${escapeHtml(title)} · RareFinds Docs">
  <meta property="og:description" content="RareFinds Phase 0 engineering documentation.">
  <meta property="og:type" content="website">
  <link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="assets/styles.css">
</head>
<body>
  <a class="skip-link" href="#content">Skip to content</a>
  <header class="topbar">
    <button class="menu-button" type="button" aria-expanded="false" aria-controls="sidebar" aria-label="Toggle documentation navigation">
      <span></span><span></span><span></span>
    </button>
    <a class="brand" href="index.html">
      <span class="brand-mark" aria-hidden="true">RF</span>
      <span class="brand-name">RareFinds</span>
      <span class="brand-tag">docs</span>
    </a>
    <div class="top-actions">
      <span class="phase-chip">Phase 0</span>
      ${SOURCE_REPO ? `<a class="github-link" href="https://github.com/${SOURCE_REPO}">Source</a>` : ""}
    </div>
  </header>

  <div class="backdrop" hidden></div>

  <div class="shell">
    <aside class="sidebar" id="sidebar">
      <nav aria-label="Documentation">
        ${nav}
      </nav>
      <p class="sidebar-note">Read-only engineering docs. No storefront, API, or payments are running.</p>
    </aside>

    <main id="content">
      <div class="notice" role="note">
        <strong>Phase 0 — documentation only.</strong>
        The platform is not deployed here. GitHub Pages serves static HTML; the storefront, API, Postgres, and workers will run on the VPS described in the architecture.
      </div>
      <article class="prose">
${body}
      </article>
      <footer class="page-footer">
        <p>RareFinds · Phase 0 · Generated from the private source repository on ${new Date().toISOString().slice(0, 10)}.</p>
        <p>${SOURCE_REPO ? `<a href="https://github.com/${SOURCE_REPO}">View the source repository</a> · ` : ""}<a href="${SITE_URL}">Documentation home</a></p>
      </footer>
    </main>

    <nav class="page-toc" aria-label="On this page">
      ${tocHtml}
    </nav>
  </div>

  <script src="assets/app.js" defer></script>
  <script type="module">
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    try {
      const { default: mermaid } = await import("https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs");
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: dark.matches ? "dark" : "default",
        fontFamily: "ui-sans-serif, system-ui, sans-serif",
      });
      for (const node of document.querySelectorAll(".mermaid")) {
        try {
          await mermaid.run({ nodes: [node] });
        } catch (error) {
          node.setAttribute("data-mermaid-error", String(error?.message || error));
          console.warn("Mermaid diagram failed; source text kept.", error);
        }
      }
    } catch (error) {
      console.warn("Mermaid failed to load; diagrams remain as source text.", error);
    }
  </script>
</body>
</html>
`;
}

function notFoundPage() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Page not found · RareFinds Docs</title>
  <link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="assets/styles.css">
</head>
<body>
  <main class="not-found">
    <p class="brand-mark" aria-hidden="true">RF</p>
    <h1>Page not found</h1>
    <p>The documentation page you asked for does not exist.</p>
    <p><a class="button" href="index.html">Back to the documentation</a></p>
  </main>
</body>
</html>
`;
}

const styles = readFileSync(join(HERE, "styles.css"), "utf8");
const appJs = readFileSync(join(HERE, "app.js"), "utf8");
const favicon = readFileSync(join(HERE, "favicon.svg"), "utf8");

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "assets"), { recursive: true });
writeFileSync(join(OUT, "assets", "styles.css"), styles);
writeFileSync(join(OUT, "assets", "app.js"), appJs);
writeFileSync(join(OUT, "assets", "favicon.svg"), favicon);
writeFileSync(join(OUT, ".nojekyll"), "");
writeFileSync(join(OUT, "404.html"), notFoundPage());
writeFileSync(join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}sitemap.xml\n`);
writeFileSync(
  join(OUT, "README.md"),
  `# RareFinds documentation

Read-only HTML documentation for the RareFinds commerce platform (Phase 0).

- Published site: ${SITE_URL}
- This repository is **generated** from a private source repository. Do not edit
  these files by hand; changes are overwritten on the next publish.
- The site is static. It is not the storefront and has no API, database, or
  payment processing.

The source architecture, schema contract, decisions, event catalog, permission
matrix, and provider interfaces are maintained privately until the platform is
ready to publish.
`,
);

const built = [];
for (const page of pages) {
  const html = renderPage(page);
  writeFileSync(join(OUT, page.out), html);
  built.push({ source: page.src, output: page.out, bytes: Buffer.byteLength(html) });
}

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages
  .map((page) => `  <url><loc>${SITE_URL}${page.out}</loc></url>`)
  .join("\n")}
</urlset>
`;
writeFileSync(join(OUT, "sitemap.xml"), sitemap);

// Verify every relative href/src in the generated HTML resolves to a file.
const broken = [];
for (const page of pages) {
  const html = readFileSync(join(OUT, page.out), "utf8");
  for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const target = match[1];
    if (/^(https?:|mailto:|tel:|data:|#|\/\/)/i.test(target)) continue;
    const clean = target.split("#")[0].split("?")[0];
    if (!clean) continue;
    if (!existsSync(join(OUT, clean))) {
      broken.push(`${page.out}: ${target}`);
    }
  }
}

console.log("RareFinds docs site build");
for (const item of built) {
  console.log(`  ${item.source} -> ${item.output} (${item.bytes} bytes)`);
}
for (const warning of warnings) console.log(`  warning: ${warning}`);
for (const item of broken) console.log(`  broken link: ${item}`);
console.log(`\nOutput: ${OUT}`);
if (broken.length > 0) {
  console.error(`FAIL: ${broken.length} broken internal link(s).`);
  process.exitCode = 1;
} else {
  console.log("PASS: all generated internal links resolve.");
}
