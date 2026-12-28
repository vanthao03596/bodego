#!/bin/sh
# Runs a tool that is written in Go without compiling it: dev/tool.sh sqlc generate
#
# Compiling these two takes 12 minutes of CPU time and 1.6 GB on every new
# computer. This downloads the file that the project itself publishes, once, and
# checks it against the checksum below. Where there is no such file, or it can't
# be downloaded, the tool is compiled as before.
#
# For a new version, change it here with its four checksums:
#   curl -sSL <the address below> | sha256sum
set -eu

tool=$1
shift
system=$(uname -s | tr '[:upper:]' '[:lower:]')
case $(uname -m) in
x86_64 | amd64) machine=amd64 ;;
arm64 | aarch64) machine=arm64 ;;
*) machine=other ;;
esac

case $tool in
golangci-lint)
	version=2.16.0
	source=github.com/golangci/golangci-lint/v2/cmd/golangci-lint
	name=golangci-lint-$version-$system-$machine
	url=https://github.com/golangci/golangci-lint/releases/download/v$version/$name.tar.gz
	inside=$name/golangci-lint
	case $system-$machine in
	linux-amd64) sum=9bb2f6f4a1d527a30f4dbf185efcb6435e86578f3bef62eb0a476467ca15e758 ;;
	linux-arm64) sum=528fd13315d32c624407cbd1f8e0193cbb469c3911ff5c998fbc5a40091e1066 ;;
	darwin-amd64) sum=7710ab59de86192b35ec8426689c2f872a76ee4bd9bb32d1b5250a46bcdbe073 ;;
	darwin-arm64) sum=8f3104e0d219eab74e020263cc3b7a19f5b8868bbf4778ccce2eaaa86bfe5bcf ;;
	*) sum= ;;
	esac
	;;
sqlc)
	version=1.32.0
	source=github.com/sqlc-dev/sqlc/cmd/sqlc
	url=https://github.com/sqlc-dev/sqlc/releases/download/v$version/sqlc_${version}_${system}_$machine.tar.gz
	inside=sqlc
	case $system-$machine in
	linux-amd64) sum=5e7d5d0b13627b92b57f742a7ffeec3bcbf55ffbd99d7df3b70db4a38546fd91 ;;
	linux-arm64) sum=ee7d51e5c61fe5dc8a55d86b783c5bc4a9a9f6537c0222380221fb9c51825c5b ;;
	darwin-amd64) sum=55161761d83de672a0ab072073c0957747dcc17ed69d6e9f696ab2c42a93d597 ;;
	darwin-arm64) sum=24aaddc2fc89f51d041d124b2a11941b88b66ddec31360d616b2b8112c1f2f88 ;;
	*) sum= ;;
	esac
	;;
*)
	echo "tool.sh: unknown tool: $tool" >&2
	exit 2
	;;
esac

# Outside the repository, so that all its worktrees share it.
dir=${XDG_CACHE_HOME:-$HOME/.cache}/bodego
file=$dir/$tool-$version

sha256() {
	if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1
}

# In a subshell, so that it always cleans up after itself.
download() (
	mkdir -p "$dir" && draft=$(mktemp -d "$dir/draft.XXXXXX") || exit 1
	trap 'rm -rf "$draft"' EXIT
	curl --fail --silent --show-error --location --retry 2 --output "$draft/archive" "$url" || exit 1
	if [ "$(sha256 "$draft/archive")" != "$sum" ]; then
		echo "tool.sh: $url doesn't have the expected checksum" >&2
		exit 3
	fi
	# Moved in one step: another run may be doing the same.
	tar -xzf "$draft/archive" -C "$draft" "$inside" && mv "$draft/$inside" "$file"
)

if [ ! -x "$file" ] && [ -n "$sum" ]; then
	download || [ $? != 3 ] || exit 1 # A wrong file has to be looked at, not hidden by compiling.
fi
if [ -x "$file" ]; then
	exec "$file" "$@"
fi
echo "tool.sh: no ready-made $tool for $system-$machine, compiling it" >&2
exec go run "$source@v$version" "$@"
