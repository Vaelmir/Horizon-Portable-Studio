// Checks the portable launcher patch against a Horizon checkout: the upstream-drift
// workflow runs it, and so can you after cloning:
//   git clone --depth 1 https://github.com/horizon-rust/horizon.git upstream
//   bun scripts/check-upstream.ts upstream
//
// By default this is fast: it only checks that the patch applies. Pass --compile to prove the
// patched tree builds too; that needs the Rust toolchain and a complete Horizon checkout, so
// the weekly workflow runs it on Windows, the platform the portable launcher is built for.
//
// Exit codes: 0 healthy, 1 upstream drift (patch does not apply or no longer compiles),
// 2 harness problem (bad/incomplete checkout, cargo could not be invoked).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assembleRustPatch } from '../src/lib/rustPatches.ts';

const args = process.argv.slice(2);
const compile = args.includes('--compile');
const repoArg = args.find((arg) => !arg.startsWith('--')) ?? 'upstream';
// Resolve once: cargo runs with cwd = repo, so a relative manifest path would otherwise be
// resolved against the repo twice (upstream/upstream/launcher/Cargo.toml).
const repo = path.resolve(repoArg);
const patchFile = path.resolve('portable.patch');
// The patch touches launcher/ (its own workspace) and crates/horizon-mod-package/ (a member
// of the root workspace). Checking both manifests covers every file the patch edits.
const manifests = ['launcher/Cargo.toml', 'crates/horizon-mod-package/Cargo.toml'] as const;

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

function runGit(gitArgs: readonly string[]): { code: number; output: string } {
  const result = spawnSync('git', ['-C', repo, ...gitArgs], { encoding: 'utf8' });
  return {
    code: result.error ? 2 : (result.status ?? 1),
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  };
}

// A cargo invocation that never reached compilation (incomplete checkout, cold cache with
// --offline, bad flag) is a harness failure, not upstream drift: it must fail the job visibly
// instead of opening an issue that says the patch broke.
const CARGO_HARNESS_ERROR = /^(?:error: (?:the argument|unexpected argument|no such option|manifest-path|manifest path|failed to load manifest|failed to parse manifest|failed to read manifest|failed to update|failed to query|failed to download|failed to get|failed to select a version|no matching package named|could not find `Cargo.toml`))/m;

type CargoCheckResult =
  | { kind: 'ok' }
  | { kind: 'drift'; output: string }
  | { kind: 'harness'; output: string };

function cargoCheck(): CargoCheckResult {
  const failures: string[] = [];
  const harness: string[] = [];
  for (const manifest of manifests) {
    const manifestPath = path.join(repo, manifest);
    if (!fs.existsSync(manifestPath)) {
      harness.push(`--- ${manifest} ---\nmanifest not found (is the checkout complete?)`);
      continue;
    }
    const result = spawnSync('cargo', ['check', '--manifest-path', manifestPath], {
      encoding: 'utf8',
      cwd: repo,
      maxBuffer: 32 * 1024 * 1024,
    });
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    if (result.error) {
      harness.push(`--- ${manifest} ---\ncargo could not be started: ${result.error.message}`);
      continue;
    }
    if ((result.status ?? 1) === 0) {
      continue;
    }
    if (CARGO_HARNESS_ERROR.test(output.trim())) {
      harness.push(`--- ${manifest} ---\ncargo could not be invoked:\n${output.trim()}`);
    } else {
      failures.push(`--- ${manifest} ---\n${output.trim()}`);
    }
  }
  if (harness.length > 0) {
    return { kind: 'harness', output: [...harness, ...failures].join('\n\n') };
  }
  if (failures.length > 0) {
    return { kind: 'drift', output: failures.join('\n\n') };
  }
  return { kind: 'ok' };
}

const inside = runGit(['rev-parse', '--is-inside-work-tree']);
if (inside.code !== 0) {
  console.error(`Not a Git checkout: ${repo}`);
  console.error(inside.output.trim());
  process.exit(2);
}

const applies = runGit(['apply', '--check', patchFile]);
if (applies.code === 2) {
  console.error('git could not be run:');
  console.error(applies.output.trim());
  process.exit(2);
}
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

function revertPatch(): boolean {
  if (!patchApplied) {
    return true;
  }
  const reverted = runGit(['apply', '--reverse', patchFile]);
  if (reverted.code !== 0) {
    console.error(`Could not undo the patch in ${repo}:`);
    console.error(reverted.output.trim());
    return false;
  }
  patchApplied = false;
  return true;
}

console.log(`The portable patch applies to ${repo}; checking that the patched tree compiles...`);
const applied = runGit(['apply', patchFile]);
if (applied.code !== 0) {
  console.error(`The portable patch could not be applied to ${repo}:`);
  console.error(applied.output.trim());
  process.exit(2);
}
patchApplied = true;

const patched = cargoCheck();
if (patched.kind === 'ok') {
  if (!revertPatch()) {
    process.exit(2);
  }
  console.log(`The portable patch applies to ${repo} and the patched tree compiles.`);
  process.exit(0);
}

if (patched.kind === 'harness') {
  revertPatch();
  console.error('Could not check whether the patched tree compiles (harness problem, not drift):');
  console.error(patched.output.trim());
  process.exit(2);
}

// A failure in the patched tree only justifies a patch update when the same tree builds without
// the patch; otherwise upstream already does not compile and a new patch is not the fix.
if (!revertPatch()) {
  process.exit(2);
}
console.error(`The portable patch applies to ${repo} but the patched tree does NOT compile:`);
console.error(patched.output.trim());

const unpatched = cargoCheck();
if (unpatched.kind === 'harness') {
  console.error('Could not check the unpatched tree (harness problem, not drift):');
  console.error(unpatched.output.trim());
  process.exit(2);
}
if (unpatched.kind === 'ok') {
  console.error('The same tree builds without the patch, so the patch itself broke upstream.');
  console.error('Regenerate the patch and move UPSTREAM_PIN in src/lib/portableConfig.ts.');
  process.exit(1);
}
console.error('Upstream already fails without the patch; the bundle falls back to UPSTREAM_PIN until then.');
process.exit(1);
