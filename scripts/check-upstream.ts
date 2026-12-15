// Checks the portable launcher patch against a Horizon checkout: the nightly
// upstream-drift workflow runs it, and so can you after cloning:
//   git clone --depth 1 --filter=blob:none --sparse https://github.com/horizon-rust/horizon.git upstream
//   git -C upstream sparse-checkout set launcher crates/horizon-mod-package
//   bun scripts/check-upstream.ts upstream
//
// Applicability is fast, so the daily workflow runs it on every push of main.
// A patch that applies cleanly can still land on a tree that does not compile: Horizon main
// df1ce991 applies without conflict and then fails to build, which the applicability-only check
// would have reported as healthy forever. Pass --compile to prove the patched tree builds; it
// needs the Rust toolchain and a full Horizon source checkout, so it stays opt-in.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assembleRustPatch } from '../src/lib/rustPatches.ts';

const repo = process.argv[2] ?? 'upstream';
const compile = process.argv.includes('--compile');
const patchFile = path.resolve('portable.patch');
// Everything the patch touches lives in launcher/ (its own workspace: it is excluded from the root
// workspace) and crates/horizon-mod-package/, a workspace member. Checking both covers every file.
const manifests: readonly [string, string] = ['launcher/Cargo.toml', 'crates/horizon-mod-package/Cargo.toml'];

fs.writeFileSync(
  patchFile,
  assembleRustPatch({
    removeOwnerGate: true,
    autoPrepareOnInstall: true,
    disableKeychain: true,
    blockRegistryAndShortcuts: true,
    fallbackOfflineUsername: 'Traveler',
  }),
);

function run(command: string, args: readonly string[]): { code: number; output: string } {
  const git = ['-C', repo];
  const result = spawnSync(command, [...git, ...args], { encoding: 'utf8' });
  return { code: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

// A cargo invocation that never ran (bad flag, missing manifest) is a harness failure, not a
// verdict: counting it as a compile failure would report a false drift or a false pass.
const CARGO_USAGE_ERROR = /^error: (the argument|unexpected argument|no such option|manifest-path)/;

function cargoCheck(): { code: number; output: string } {
  // Only one --manifest-path is allowed per cargo invocation, and the launcher is its own
  // workspace, so check each manifest in turn and report what failed.
  const outputs: string[] = [];
  for (const manifest of manifests) {
    if (!fs.existsSync(`${repo}/${manifest}`)) {
      outputs.push(`--- ${manifest} ---\nmanifest not found (is the checkout sparse?)`);
      continue;
    }
    // --offline keeps this cheap once dependencies are cached; without it cargo spends minutes
        // re-resolving. Fetch first when the cache is cold: cargo fetch --manifest-path <path>
        const result = spawnSync(
          'cargo',
          ['check', '--offline', '--manifest-path', `${repo}/${manifest}`],
          { encoding: 'utf8', cwd: repo },
        );
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    if ((result.status ?? 1) === 0) {
      continue;
    }
    if (CARGO_USAGE_ERROR.test(output.trim()) || output.includes('error: could not find `Cargo.toml`')) {
      outputs.push(`--- ${manifest} ---\ncargo could not be invoked:\n${output.trim()}`);
      continue;
    }
    outputs.push(`--- ${manifest} ---\n${output.trim()}`);
  }
  return outputs.length > 0 ? { code: 1, output: outputs.join('\n\n') } : { code: 0, output: '' };
}

const applies = run('git', ['apply', '--check', patchFile]);

if (applies.code !== 0) {
  console.error(`The portable patch does NOT apply to ${repo}:`);
  console.error(applies.output.trim());
  process.exit(1);
}

if (!compile) {
  console.log(
    `The portable patch applies to ${repo}. (Applicability only; pass --compile to build the patched tree.)`,
  );
  process.exit(0);
}

let patchApplied = false;

function revertPatch(): void {
  if (!patchApplied) {
    return;
  }
  patchApplied = false;
  const reverted = run('git', ['apply', '--reverse', patchFile]);
  if (reverted.code !== 0) {
    // A CI checkout is disposable, so this is reported rather than fatal; the caller has already
    // decided the run's outcome by then.
    console.error(`Warning: could not undo the patch in ${repo} (${reverted.output.trim()}).`);
  }
}

// A failure in the patched tree only justifies a patch update when the same tree builds without the
// patch, otherwise upstream already does not compile and a new patch is not the fix.
function unpatchedBuilds(): boolean {
  revertPatch();
  const { code, output } = cargoCheck();
  if (code !== 0) {
    console.error('The unpatched upstream tree does not compile either:');
    console.error(output.trim());
  }
  return code === 0;
}

console.log(`The portable patch applies to ${repo}; checking that the patched tree compiles...`);
const applied = run('git', ['apply', patchFile]);
if (applied.code !== 0) {
  console.error(`The portable patch could not be applied to ${repo}:`);
  console.error(applied.output.trim());
  process.exit(1);
}
patchApplied = true;

const patched = cargoCheck();
revertPatch();

if (patched.code === 0) {
  console.log(`The portable patch applies to ${repo} and the patched tree compiles.`);
  process.exit(0);
}

console.error(`The portable patch applies to ${repo} but the patched tree does NOT compile:`);
console.error(patched.output.trim());

if (unpatchedBuilds()) {
  console.error('The same tree builds without the patch, so the patch itself broke upstream.');
  console.error('Regenerate the patch and move UPSTREAM_PIN in src/lib/portableConfig.ts.');
  process.exit(1);
}

console.error('Upstream already fails without the patch; the bundle falls back to UPSTREAM_PIN until then.');
process.exit(1);