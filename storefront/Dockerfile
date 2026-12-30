# Build from the root of the repository: docker build -f storefront/Dockerfile .
FROM node:24-alpine AS build
WORKDIR /src/storefront
RUN npm install --global pnpm@10.28.0
COPY storefront/package.json storefront/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY storefront/ ./
# The provinces and wards, how the colors are mixed, and the preview: the admin panel uses them too.
COPY src/features/customers/vietnam-units.json /src/src/features/customers/
COPY src/features/website/look.ts src/features/website/preview.ts /src/src/features/website/
RUN pnpm exec vite build

FROM node:24-alpine
WORKDIR /app
COPY --from=build /src/storefront/.output/ ./
ENV NODE_ENV=production PORT=3001
USER node
EXPOSE 3001
CMD ["node", "server/index.mjs"]
