import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

// The build's islands (/build, the Harness Build animation) start loading with the page, not when their tags are reached:
// a modulepreload for each island's script and everything it imports, written into the prerendered page once the build is done (the UX review: "A
// blank first moment … prepare the code ahead of time for the live site").
function preloadIslands(pages = ["build/index.html"]) {
  return {
    name: "preload-islands",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        const outDir = fileURLToPath(dir);
        for (const page of pages) {
          const file = [path.join(outDir, page), path.join(outDir, "client", page)];
          let html = null, at = null;
          for (const f of file) { html = await readFile(f, "utf8").catch(() => null); if (html != null) { at = f; break; } }
          if (html == null) continue;
          const root = path.dirname(at), seen = new Set();
          const queue = [...html.matchAll(/(?:component-url|renderer-url)="(\/[^"]+\.js)"/g)].map((m) => m[1]);
          while (queue.length) {
            const url = queue.shift();
            if (seen.has(url)) continue;
            seen.add(url);
            const code = await readFile(path.join(root, url), "utf8").catch(() => "");
            for (const m of code.matchAll(/\bimport\s*(?:[^'"()]*?from\s*)?["'](\.\/[^"']+\.js)["']/g)) queue.push(path.posix.join(path.posix.dirname(url), m[1]));
          }
          const links = [...seen].map((u) => `<link rel="modulepreload" href="${u}">`).join("");
          if (links && !html.includes('rel="modulepreload"')) await writeFile(at, html.replace("</head>", links + "</head>"));
        }
      },
    },
  };
}

// Pages prerender to static HTML; only routes that opt out (Ask, TestFlight access, the console's visitor view) run on
// the Node server.
export default defineConfig({
  // One UI runtime: React, for the Harness Build animation at /build and its Ask palette, ported from the design as React
  // (specs/). The landing (/) and TestFlight access (/testflight) are plain Astro.
  integrations: [react({ include: ["**/components/harness-build/**"] }), preloadIslands()],
  adapter: node({ mode: "standalone" }),
  // The toolbar overlays the phone tab bar, which gets in the way of design review.
  devToolbar: { enabled: false },
});
