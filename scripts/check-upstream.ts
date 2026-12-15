// Checks the portable launcher patch against a Horizon checkout: the nightly
// upstream-drift workflow runs it, and so can you after cloning:
//   git clone --depth 1 --filter=blob:none --sparse https://github.com/horizon-rust/horizon.git upstream
//   git -C upstream sparse-checkout set launcher crates/horizon-mod-package
//   bun scripts/check-upstream.ts upstream
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assembleRustPatch } from '../src/lib/rustPatches.ts';

const repo = process.argv[2] ?? 'upstream';
const patchFile = path.resolve('portable.patch');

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

try {
  execFileSync('git', ['-C', repo, 'apply', '--check', patchFile], { stdio: 'pipe' });
  console.log(`The portable patch applies to ${repo}.`);
} catch (error) {
  const failure = error as { stdout?: Buffer; stderr?: Buffer };
  console.error('The portable patch does NOT apply:');
  console.error(`${failure.stdout ?? ''}${failure.stderr ?? ''}`);
  process.exit(1);
}
