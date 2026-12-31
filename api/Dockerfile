# Build from the root of the repository: docker build -f api/Dockerfile .
FROM node:24-alpine AS web
WORKDIR /src
RUN npm install --global pnpm@10.28.0
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY index.html tsconfig.json vite.config.js ./
COPY project.inlang ./project.inlang
COPY messages ./messages
COPY src ./src
COPY api/internal/address/countries.json ./api/internal/address/
RUN pnpm exec vite build

# What Go compiled before. Empty, unless the build gets a folder for it, as in CI:
# --build-context go-cache=<folder>
FROM scratch AS go-cache

FROM golang:1.27-alpine AS api
WORKDIR /src
COPY api/go.mod api/go.sum ./
RUN go mod download
COPY api/ ./
RUN --mount=type=cache,target=/root/.cache/go-build,from=go-cache \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/ ./cmd/api ./cmd/migrate ./cmd/demo

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=api /out/ /app/
COPY --from=web /src/dist/ /app/web/
ENV WEB_DIR=/app/web
EXPOSE 8080
ENTRYPOINT ["/app/api"]
