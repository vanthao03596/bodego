# Build from the root of the repository: docker build -f storefront/Dockerfile .
FROM node:24-alpine AS build
WORKDIR /src/storefront
RUN npm install --global pnpm@10.28.0
COPY storefront/package.json storefront/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY storefront/ ./
# It takes some files from the admin panel, such as the provinces and how the colors are mixed.
COPY src/ /src/src/
RUN pnpm exec vite build

FROM node:24-alpine
WORKDIR /app
COPY --from=build /src/storefront/.output/ ./
ENV NODE_ENV=production PORT=3001
USER node
EXPOSE 3001
CMD ["node", "server/index.mjs"]
