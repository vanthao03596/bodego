SQLC     := dev/tool.sh sqlc
LINT     := dev/tool.sh golangci-lint
VULN     := go run golang.org/x/vuln/cmd/govulncheck@v1.11.0
WITH_ENV := set -a; . ./.env; set +a;

export TEST_DATABASE_URL ?= postgres://app:app@localhost:5433/app?sslmode=disable

.PHONY: help up down migrate demo run testdb test race lint vuln generate image

help: ## List the commands
	@grep -E '^[a-z]+:.*##' $(MAKEFILE_LIST) | sed -E 's/:.*## /\t/' | expand -t12

up: ## Start the local database and login provider
	docker compose up -d --wait

down: ## Stop them (add -v by hand to also delete the data)
	docker compose --profile test down

.env:
	cp .env.example .env

migrate: up .env ## Update the local database schema
	@$(WITH_ENV) go run ./cmd/migrate

demo: migrate ## Fill the empty local database with an example shop
	@$(WITH_ENV) go run ./cmd/demo

run: migrate ## Run the API on http://localhost:8080
	@$(WITH_ENV) go run ./cmd/api

testdb: ## Start the database for tests
	docker compose up -d --wait testdb

test: testdb ## Run all tests, each with its own database
	go test ./...

race: testdb ## Run them with the race detector, as GitHub does for every pull request
	go test -race ./...

lint: ## Run the linters
	$(LINT) run

vuln: ## Look for known vulnerabilities
	$(VULN) ./...

generate: ## Regenerate internal/dbgen and internal/text/msg, after changing db/ or messages/
	$(SQLC) generate
	go generate ./internal/text

image: ## Build the production image
	docker build $(BUILD_FLAGS) -t shop-admin -f Dockerfile ..
