#!/bin/sh
# Makes dist-draft/site: the two pages, their pictures, and nothing else.
set -e
cd "$(dirname "$0")/.."
BUILD=preview pnpm exec vite build -c draft/vite.config.js --logLevel error
BUILD=editor pnpm exec vite build -c draft/vite.config.js --logLevel error
rm -rf dist-draft/site && mkdir -p dist-draft/site
cp dist-draft/preview/* dist-draft/editor/* dist-draft/site/ 2>/dev/null || cp -r dist-draft/preview/. dist-draft/editor/. dist-draft/site/
cp -r draft/images dist-draft/site/
