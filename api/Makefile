SQLC     := go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.32.0
LINT     := go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.16.0
VULN     := go run golang.org/x/vuln/cmd/govulncheck@v1.11.0
WITH_ENV := set -a; . ./.env; set +a;

export TEST_DATABASE_URL ?= postgres://app:app@localhost:5432/app?sslmode=disable

.PHONY: help up down migrate demo run test lint vuln generate image

help: ## List the commands
	@grep -E '^[a-z]+:.*##' $(MAKEFILE_LIST) | sed -E 's/:.*## /\t/' | expand -t12

up: ## Start the local database and login provider
	docker compose up -d --wait

down: ## Stop them (add -v by hand to also delete the data)
	docker compose down

.env:
	cp .env.example .env

migrate: up .env ## Update the local database schema
	@$(WITH_ENV) go run ./cmd/migrate

demo: migrate ## Fill the empty local database with an example shop
	@$(WITH_ENV) go run ./cmd/demo

run: migrate ## Run the API on http://localhost:8080
	@$(WITH_ENV) go run ./cmd/api

test: up ## Run all tests against the local database
	go test -race ./...

lint: ## Run the linters
	$(LINT) run

vuln: ## Look for known vulnerabilities
	$(VULN) ./...

generate: ## Regenerate internal/dbgen after changing db/
	$(SQLC) generate

image: ## Build the production image
	docker build $(BUILD_FLAGS) -t shop-admin -f Dockerfile ..
