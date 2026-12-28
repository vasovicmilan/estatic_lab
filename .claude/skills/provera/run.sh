#!/usr/bin/env bash
# Linter, provera tipova i svi testovi, podeljeni na delove koji idu istovremeno. Upotreba: run.sh [brzo|sve]
#   brzo = linter + tipovi + unit + integracioni (podrazumevano), sve = i E2E u pregledaču
set -u
cd "$(dirname "$0")/../../.."
mode="${1:-brzo}"
case "$mode" in brzo|sve) ;; *) echo "Upotreba: run.sh [brzo|sve]"; exit 2 ;; esac

out="$(mktemp -d -t estetik-provera-XXXXXX)"
export NODE_ENV=test DOTENV_CONFIG_PATH="$PWD/.env.test" DOTENV_CONFIG_QUIET=true
fail=0

node_tests() { # naziv, argumenti...
  local name="$1"; shift
  mkdir -p "$out/tmp-$name"
  TMPDIR="$out/tmp-$name" node --env-file=.env.test --test --test-concurrency=3 "$@" > "$out/$name.log" 2>&1
}
e2e_tests() {
  mkdir -p "$out/tmp-e2e$1"
  TMPDIR="$out/tmp-e2e$1" E2E_PORT="420$1" npx playwright test --shard="$1/3" --output="$out/e2e$1-results" > "$out/e2e$1.log" 2>&1
}
wait_all() { for pid in "$@"; do wait "$pid" || fail=1; done; }

pids=()
npm run --silent lint > "$out/linter.log" 2>&1 & pids+=($!)
npm run --silent typecheck > "$out/tipovi.log" 2>&1 & pids+=($!)
node_tests unit "test/unit/**/*.test.js" & pids+=($!)
for i in 1 2 3 4; do node_tests "integracioni$i" --test-shard="$i/4" "test/integration/**/*.test.js" & pids+=($!); done
wait_all "${pids[@]}"
for name in linter tipovi; do echo "$name: $(tail -60 "$out/$name.log")"; done
for name in unit integracioni1 integracioni2 integracioni3 integracioni4; do
  echo "$name: $(grep -E '^ℹ (tests|pass|fail|cancelled) ' "$out/$name.log" | sed 's/^ℹ //' | tr '\n' ' ')"
  sed -n '/failing tests/,$p' "$out/$name.log" | head -60
done

if [ "$mode" = sve ]; then
  pids=()
  for i in 1 2 3; do e2e_tests "$i" & pids+=($!); done
  wait_all "${pids[@]}"
  for i in 1 2 3; do echo "e2e$i: $(grep -E '^ +[0-9]+ (passed|failed|flaky|did not run)' "$out/e2e$i.log" | tr -s ' ' | tr '\n' ' ')"; grep -E '^ +✘' "$out/e2e$i.log"; done
fi

echo "Logovi: $out"
[ "$fail" = 0 ] && echo "SVE PROŠLO" || echo "PROVERA NIJE PROŠLA"
exit "$fail"
