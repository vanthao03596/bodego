import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

/*
 * The draft of the home page editor, for an Artifact: the panel's parts around the website's own
 * parts in a frame. `BUILD=editor` and `BUILD=preview` make one page each, as plain scripts.
 */
const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const preview = process.env.BUILD === "preview";

/** The website's code without its server. */
const withoutServer = {
  name: "without-server",
  enforce: "pre",
  resolveId(source, from = "") {
    if (!from.includes("/storefront/src/")) return undefined;
    if (/\/shop\/\w+\.functions$/.test(source))
      return here("./preview/functions.ts");
    if (/\/use-shop$/.test(source)) return here("./preview/use-shop.ts");
    return undefined;
  },
};
/** The pictures lie beside the page, wherever that is. */
const picturesBeside = {
  name: "pictures-beside",
  enforce: "pre",
  transform(code, id) {
    if (!/\.tsx?$/.test(id) || !code.includes("/images/$")) return undefined;
    return code.replaceAll("/images/$", "images/$");
  },
};
/** A classic script runs in a frame without an origin, and a module doesn't. */
const classicScript = {
  name: "classic-script",
  enforce: "post",
  transformIndexHtml: (html) => {
    const script = /\s*<script type="module"[^>]*src="([^"]+)"><\/script>/.exec(
      html,
    );
    if (!script) return html;
    return html
      .replace(script[0], "")
      .replaceAll(" crossorigin", "")
      .replace("</body>", `  <script src="${script[1]}"></script>\n  </body>`);
  },
};

export default defineConfig({
  root: here("."),
  base: "./",
  plugins: [
    tailwindcss(),
    withoutServer,
    picturesBeside,
    react(),
    classicScript,
  ],
  resolve: {
    dedupe: [
      "react",
      "react-dom",
      "@tanstack/react-router",
      "@ui-sdk/core",
      "@ui-sdk/react",
    ],
  },
  build: {
    outDir: here(`../dist-draft/${preview ? "preview" : "editor"}`),
    emptyOutDir: true,
    assetsInlineLimit: 1_000_000,
    modulePreload: false,
    rollupOptions: {
      input: here(preview ? "./preview.html" : "./index.html"),
      output: {
        format: "iife",
        inlineDynamicImports: true,
        entryFileNames: preview ? "preview.js" : "editor.js",
        assetFileNames: preview ? "preview[extname]" : "editor[extname]",
      },
    },
  },
});
