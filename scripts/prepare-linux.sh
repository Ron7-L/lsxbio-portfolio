#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
case "$(uname -s)/$(uname -m)" in
  Linux/x86_64) node_arch=x64; tunnel_arch=amd64
    node_sha=cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8
    tunnel_sha=56f13335143ec0e22772963290683a84a04114a35ec64cbc794a4d39ff9bb8cf ;;
  Linux/aarch64|Linux/arm64) node_arch=arm64; tunnel_arch=arm64
    node_sha=2babb9eb5264860d540849f4b064a6fbdebcdc323657d9d382ce23d313fd5e09
    tunnel_sha=04a7b7f08bce85d56b26ffe1fdbfbb21a074495a363d16f0783c40e25b5c5281 ;;
  *) echo 'This installer supports GNU/Linux on x86_64 and ARM64.' >&2; exit 1 ;;
esac

if [ ! -d .runtime ]; then
  staging=$(mktemp -d ./.runtime-build.XXXXXX)
  trap 'rm -rf -- "$staging"' EXIT
  trap 'exit 1' HUP INT TERM
  mkdir "$staging/runtime"
  curl -fSL --retry 3 -o "$staging/node.tar.xz" "https://nodejs.org/dist/v22.23.5/node-v22.23.5-linux-$node_arch.tar.xz"
  curl -fSL --retry 3 -o "$staging/cloudflared" "https://github.com/cloudflare/cloudflared/releases/download/2026.11.2/cloudflared-linux-$tunnel_arch"
  (cd "$staging" && printf '%s  %s\n' "$node_sha" node.tar.xz "$tunnel_sha" cloudflared | sha256sum -c -)
  tar -xJf "$staging/node.tar.xz" --strip-components=1 -C "$staging/runtime"
  install -m 755 "$staging/cloudflared" "$staging/runtime/bin/cloudflared"
  "$staging/runtime/bin/node" --version
  "$staging/runtime/bin/cloudflared" --version
  mv -T "$staging/runtime" .runtime
fi
PATH="$PWD/.runtime/bin:$PATH"
export PATH
.runtime/bin/npm ci --omit=dev --include=optional
node --input-type=module -e "import sharp from 'sharp'; import {DatabaseSync} from 'node:sqlite'; new DatabaseSync(':memory:').close(); await sharp({create:{width:8,height:8,channels:3,background:'white'}}).jpeg().toBuffer()"
