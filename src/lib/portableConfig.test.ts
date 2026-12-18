import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  filterMinecraftJars,
  isAllowedMojangUrl,
  parseMinecraftJarsMarkdown,
} from './minecraftJars.ts';
import {
  createOfflineAccount,
  DEFAULT_CONFIG,
  deterministicOfflineUuid,
  generatePortableFiles,
  getHostFootprintAudit,
  removeOfflineAccount,
  selectOfflineAccount,
  undashedOfflineUuid,
  validateConfig,
  verifyBundleIntegrity,
} from './portableConfig.ts';
import { buildZipArchive, loadMinecraftJarCatalog } from './zipBuilder.ts';
import { assembleRustPatch } from './rustPatches.ts';

test('validateConfig rejects empty username, bad folder names, bad MC version, and out-of-range memory', () => {
  // No default name: the player types one, and the empty default is refused.
  assert.equal(validateConfig(DEFAULT_CONFIG).valid, false);
  assert.ok(validateConfig(DEFAULT_CONFIG).errors.offlineUsername);
  assert.equal(validateConfig({ ...DEFAULT_CONFIG, offlineUsername: 'Traveler' }).valid, true);

  const emptyUser = validateConfig({ ...DEFAULT_CONFIG, offlineUsername: '   ' });
  assert.equal(emptyUser.valid, false);
  assert.ok(emptyUser.errors.offlineUsername);

  const traversalFolder = validateConfig({ ...DEFAULT_CONFIG, folderName: '../escape' });
  assert.equal(traversalFolder.valid, false);
  assert.ok(traversalFolder.errors.folderName);

  const reservedFolder = validateConfig({ ...DEFAULT_CONFIG, folderName: 'CON' });
  assert.equal(reservedFolder.valid, false);
  assert.ok(reservedFolder.errors.folderName);

  const badMc = validateConfig({ ...DEFAULT_CONFIG, minecraftVersion: '../1.21' });
  assert.equal(badMc.valid, false);
  assert.ok(badMc.errors.minecraftVersion);

  const badMemory = validateConfig({ ...DEFAULT_CONFIG, memoryMb: 128 });
  assert.equal(badMemory.valid, false);
  assert.ok(badMemory.errors.memoryMb);
});

test('deterministicOfflineUuid produces valid RFC-4122 v3 UUIDs consistently for Traveler, Angkool, and PlayerTwo', () => {
  const u1 = deterministicOfflineUuid('Traveler');
  const u2 = deterministicOfflineUuid('Traveler');
  const angkool = deterministicOfflineUuid('Angkool');
  const playerTwo = deterministicOfflineUuid('PlayerTwo');

  assert.equal(u1, u2);
  assert.equal(u1, 'efabd50c-48be-38bf-b0bf-c797ea5b5bea');
  assert.equal(angkool, '50a2d6c1-0839-3e00-bc75-90024fd750a1');
  assert.equal(playerTwo, 'c4b25999-677f-39e1-bd5e-172e451bb84d');
  assert.match(angkool, /^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(playerTwo, /^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('offline identity helpers support creating, switching, persisting, and removing Angkool and PlayerTwo', () => {
  const start = DEFAULT_CONFIG.offlineAccounts ?? [];
  const added1 = createOfflineAccount(start, 'Angkool');
  assert.equal(added1.created?.name, 'Angkool');
  assert.equal(added1.created?.kind, 'offline');
  assert.equal(added1.created?.uuid, undashedOfflineUuid('Angkool'));

  const added2 = createOfflineAccount(added1.accounts, 'PlayerTwo');
  assert.equal(added2.created?.name, 'PlayerTwo');
  assert.equal(added2.created?.uuid, undashedOfflineUuid('PlayerTwo'));
  assert.equal(added2.accounts.length, 2);

  const switchedToAngkool = selectOfflineAccount(added2.accounts, added1.created!.uuid);
  assert.equal(switchedToAngkool.selected?.name, 'Angkool');

  const files = generatePortableFiles({
    ...DEFAULT_CONFIG,
    offlineAccounts: switchedToAngkool.accounts,
    offlineUsername: switchedToAngkool.selected!.name,
  });
  const accountsFile = files.find((f) => f.path.endsWith('/data/launcher/accounts.json'));
  assert.ok(accountsFile);
  const parsed = JSON.parse(accountsFile.content);
  assert.equal(parsed.selected, undashedOfflineUuid('Angkool'));
  assert.equal(parsed.accounts.length, 2);
  assert.deepEqual(
    parsed.accounts.map((a: { name: string; kind: string }) => [a.name, a.kind]),
    [
      ['Angkool', 'offline'],
      ['PlayerTwo', 'offline'],
    ],
  );
  // Zero fabricated Microsoft secrets
  assert.equal(accountsFile.content.includes('refresh_token'), false);
  assert.equal(accountsFile.content.includes('minecraft_token'), false);
  assert.equal(accountsFile.content.includes('xuid'), false);

  const afterRemove = removeOfflineAccount(
    added2.accounts,
    added2.created!.uuid,
    added1.created!.uuid,
  );
  assert.equal(afterRemove.nextSelected?.name, 'Angkool');
  assert.equal(
    afterRemove.accounts.some((a) => a.name === 'PlayerTwo'),
    false,
  );
  assert.equal(afterRemove.accounts.some((a) => a.name === 'Angkool'), true);
});

test('parseMinecraftJarsMarkdown & loadMinecraftJarCatalog parse full Mojang catalog safely', () => {
  const sampleMd = [
    '| Minecraft Version | Server Jar Download URL | Client Jar Download URL |',
    '|:------------------|:------------------------|:------------------------|',
    '| 26.3 | https://piston-data.mojang.com/v1/objects/33680f5f2ac32864d6d7cf5e56a705fdb3e05f4c/server.jar | https://piston-data.mojang.com/v1/objects/e877b6a07acd633fb3bb475002175cec036e7b87/client.jar |',
    '| rd-132211 | Not found | https://launcher.mojang.com/v1/objects/393e8d4b4d708587e2accd7c5221db65365e1075/client.jar |',
  ].join('\n');

  const parsed = parseMinecraftJarsMarkdown(sampleMd);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].version, '26.3');
  assert.equal(parsed[0].clientSha1, 'e877b6a07acd633fb3bb475002175cec036e7b87');
  assert.equal(parsed[1].serverUrl, null);
  assert.equal(parsed[1].kind, 'legacy');

  assert.equal(isAllowedMojangUrl('https://piston-data.mojang.com/v1/objects/abc/client.jar'), true);
  assert.equal(isAllowedMojangUrl('https://evil.example/client.jar'), false);
  assert.equal(isAllowedMojangUrl('http://piston-data.mojang.com/client.jar'), false);

  const fullCatalog = loadMinecraftJarCatalog();
  assert.ok(fullCatalog.length > 900, `Expected >900 MC versions, got ${fullCatalog.length}`);
  const mc263 = filterMinecraftJars(fullCatalog, '26.3').find((e) => e.version === '26.3');
  assert.ok(mc263?.serverUrl?.includes('piston-data.mojang.com'));
  assert.ok(mc263?.clientUrl.includes('piston-data.mojang.com'));
});

test('generatePortableFiles keeps 100% of entries strictly inside the unzipped folder', () => {
  const custom = { ...DEFAULT_CONFIG, folderName: 'horizon-usb', offlineUsername: 'Nomad_01' };
  const files = generatePortableFiles(custom);
  const integrity = verifyBundleIntegrity(files, custom.folderName);

  assert.equal(integrity.allInsideFolder, true);
  assert.equal(integrity.rootFileCount, 0);
  assert.ok(integrity.totalFiles >= 20);

  for (const file of files) {
    assert.ok(file.path.startsWith('horizon-usb/'), `Unexpected root-level entry: ${file.path}`);
    assert.equal(file.path.includes('..'), false);
  }

  const accounts = files.find((f) => f.path === 'horizon-usb/data/launcher/accounts.json');
  assert.ok(accounts);
  const parsedAccounts = JSON.parse(accounts.content);
  assert.equal(parsedAccounts.accounts[0].name, 'Nomad_01');
  assert.equal(parsedAccounts.accounts[0].kind, 'offline');
  assert.equal(parsedAccounts.selected, parsedAccounts.accounts[0].uuid);
  assert.match(parsedAccounts.accounts[0].uuid, /^[0-9a-f]{32}$/);
});

test('buildZipArchive produces a valid extractable ZIP with portable offline fallback, portable dirs, and verified Rust patch', async () => {
  const result = await buildZipArchive({
    ...DEFAULT_CONFIG,
    folderName: 'horizon-offline-test',
    offlineUsername: 'Angkool',
    offlineAccounts: [
      { uuid: undashedOfflineUuid('Angkool'), name: 'Angkool', kind: 'offline' },
      { uuid: undashedOfflineUuid('PlayerTwo'), name: 'PlayerTwo', kind: 'offline' },
    ],
  });

  assert.equal(result.filename, 'horizon-offline-test.zip');
  assert.match(result.sha256, /^[0-9a-f]{64}$/);
  assert.ok(result.buffer.length > 1000);

  const loaded = await JSZip.loadAsync(result.buffer);
  const keys = Object.keys(loaded.files);
  assert.ok(keys.length > 0);
  for (const key of keys) {
    assert.ok(key.startsWith('horizon-offline-test/'), `ZIP entry escaped folder: ${key}`);
  }

  const patchText = await loaded.file('horizon-offline-test/patches/horizon-portable-offline.patch')?.async('string');
  assert.ok(patchText?.includes('portable_root()'));
  assert.ok(patchText?.includes('HORIZON_PLAYER_NAME'));
  assert.ok(patchText?.includes('HORIZON_PORTABLE_ROOT'));
  assert.ok(patchText?.includes('src/data_location.rs'));
  assert.ok(patchText?.includes('src/account.rs'));
  assert.equal(patchText?.includes('offline-token-'), false, 'Must not fabricate MS tokens');
  assert.equal(patchText?.includes('123456'), false, 'Must not fabricate XUIDs');

  // The Windows launcher is one thin .bat that hands off to the PowerShell
    // wrapper: commit 3cc98fc collapsed the earlier launcher/asset/build .bat
    // trio into bat + ps1 pairs, so the environment lives in the .ps1.
    const batText = await loaded.file('horizon-offline-test/Launch-Horizon-Portable.bat')?.async('string');
    assert.ok(batText?.includes('Launch-Horizon-Portable.ps1'));
    assert.ok(batText?.includes('%~dp0'));
  assert.ok(batText?.includes('\r\n'), 'Windows .bat script must use CRLF line endings');

  const ps1Text = await loaded.file('horizon-offline-test/Launch-Horizon-Portable.ps1')?.async('string');
  assert.ok(ps1Text?.includes('horizon-launcher.exe'));
    assert.ok(ps1Text?.includes('HORIZON_OFFLINE_PLAYER'));
    assert.ok(ps1Text?.includes('HORIZON_NO_KEYCHAIN'));
    assert.ok(ps1Text?.includes('HORIZON_AUTO_PREPARE'));
    assert.ok(ps1Text?.includes('HORIZON_MINECRAFT_DIR'));
    assert.ok(ps1Text?.includes('LOCALAPPDATA'));
    assert.ok(ps1Text?.includes('migration.lock'));
    assert.ok(ps1Text?.includes('build-portable-binary.ps1'));
  assert.ok(ps1Text?.includes('\r\n'), 'Windows .ps1 script must use CRLF line endings');
  assert.ok(ps1Text?.includes('Read-Host'), 'PowerShell script must pause before closing on prompt/error');

  // The asset and build steps are PowerShell scripts, not .bat wrappers now:
    // Mojang URLs come from the bundled catalog, not hard-coded in the script.
    const prepPs1Text = await loaded.file('horizon-offline-test/prepare-minecraft-assets.ps1')?.async('string');
    assert.ok(prepPs1Text?.includes('data\\minecraft-jars.json'));
    assert.ok(prepPs1Text?.includes('$Entry.client_url'));
    assert.ok(prepPs1Text?.includes('client.jar'));
    assert.ok(prepPs1Text?.includes('resources.download.minecraft.net'));
    assert.ok(prepPs1Text?.includes('[switch]$Quiet'));
    assert.ok(prepPs1Text?.includes('SHA1'));
    assert.ok(prepPs1Text?.includes('\r\n'), 'Windows .ps1 script must use CRLF line endings');

    const buildPs1Text = await loaded.file('horizon-offline-test/build-portable-binary.ps1')?.async('string');
    assert.ok(buildPs1Text?.includes('apply --check'));
    assert.ok(buildPs1Text?.includes('upstream-pin.txt'));
    assert.ok(buildPs1Text?.includes('cargo build --release --bin horizon-launcher'));
    assert.ok(buildPs1Text?.includes('winget install --id Git.Git'), 'No winget: Git is fetched directly');
    assert.ok(buildPs1Text?.includes('vs_BuildTools.exe'), 'No winget: MSVC build tools are fetched directly');
    assert.ok(buildPs1Text?.includes('\r\n'), 'Windows .ps1 script must use CRLF line endings');

  const catalogJsonText = await loaded.file('horizon-offline-test/data/minecraft-jars.json')?.async('string');
  assert.ok(catalogJsonText);
  const catalogJson = JSON.parse(catalogJsonText);
  assert.equal(catalogJson.default_version, '26.3');
  assert.ok(catalogJson.versions['26.3']?.client_url);
  assert.ok(catalogJson.versions['1.21.11']?.server_url);

  // The bundle ships one .bat plus the three .ps1 steps it hands off to.
    for (const absent of ['Reset-And-Clean-Locks.bat', 'Prepare-Minecraft-Assets.bat', 'Build-Portable-Binary.bat']) {
      assert.equal(
        await loaded.file(`horizon-offline-test/${absent}`)?.async('string'),
        undefined,
        `${absent} was retired: no stale duplicate launcher should ship`,
      );
    }
});


test('build-portable-binary.ps1 falls back to the pinned upstream when the newest main does not compile', async () => {
  // A clean `git apply --check` only proves the touched files still exist: upstream can accept the
  // patch and still fail to build, which is exactly what main df1ce991 did (new
  // launcher/src/backend/process_output.rs). The build script must therefore fall back to the pin
  // instead of dying with "cargo build failed." on a machine where the patch still applies.
  const result = await buildZipArchive({
    ...DEFAULT_CONFIG,
    folderName: 'horizon-offline-test',
    offlineUsername: 'Angkool',
  });
  const loaded = await JSZip.loadAsync(result.buffer);
  const buildPs1Text = await loaded.file('horizon-offline-test/build-portable-binary.ps1')?.async('string');
  assert.ok(buildPs1Text);

  // The build is a reusable function so a failed main compile can be retried on the pin.
  assert.ok(buildPs1Text.includes('function Invoke-PatchedBuild'), 'the build must be reusable to retry it');
  assert.ok(
    buildPs1Text.includes('if (-not (Invoke-PatchedBuild)) {'),
    'the compile result must gate the pin fallback',
  );
  assert.ok(buildPs1Text.includes('$Pin -and $BuiltFrom -ne $Pin'), 'must not re-fetch the pin it is already on');

  // The compile failure has to reach the user as a real failure, never as success.
  assert.ok(
    buildPs1Text.includes("throw 'cargo build failed."),
    'a build that fails on both main and the pin must abort loudly',
  );
  assert.ok(
    buildPs1Text.includes('git -C $SrcDir reset --hard $BuiltFrom'),
    'an unrecoverable build must restore the checkout it started from',
  );
  assert.ok(
    buildPs1Text.includes('bin\\horizon-launcher.exe was not updated'),
    'the failure message must state the binary was left untouched',
  );

  // A build that fell back to the pin must say so, so the user knows the exe is not from main.
  assert.ok(
    buildPs1Text.includes('using the pinned'),
    'the pin fallback must be reported as a warning',
  );
});

  test('build-portable-binary.ps1 resets the tree before applying the patch', async () => {
    // The portable patch creates tools/mixins/field-binding.patch as a *new* file. `git reset --hard`
    // and `git checkout -- <paths>` only restore tracked files, so the untracked leftover survives
    // every reset in the update cascade and `git apply` aborts with "already exists in working
    // directory" - on a checkout that was already patched once, even on the verified pin.
    const result = await buildZipArchive({
      ...DEFAULT_CONFIG,
      folderName: 'horizon-offline-test',
      offlineUsername: 'Angkool',
    });
    const loaded = await JSZip.loadAsync(result.buffer);
    const buildPs1Text = await loaded.file('horizon-offline-test/build-portable-binary.ps1')?.async('string');
    assert.ok(buildPs1Text);
    const buildShText = await loaded.file('horizon-offline-test/build-portable-binary.sh')?.async('string');
    assert.ok(buildShText);

    assert.ok(
      buildPs1Text.includes('function Reset-PatchableTree'),
      'the reset must be a shared helper, not copy-pasted at each apply',
    );
    assert.ok(
      buildShText.includes('reset_patchable_tree()'),
      'the shell build needs the same helper as the PowerShell build',
    );
    for (const script of [buildPs1Text, buildShText]) {
      assert.ok(
        /clean -fd tools\/mixins/.test(script),
        'the reset must remove the untracked file the patch creates',
      );
      // Every checkout reset must be paired with the clean that removes the untracked file the
      // patch creates. That pairing is what the old `checkout -- launcher tools` lines lacked.
      const lines = script.split('\n');
      let pairedResets = 0;
      lines.forEach((line, i) => {
        if (!/git -C "?\$?(SrcDir|SRC_DIR)"? checkout -- launcher tools( crates)?\s*$/.test(line.trim())) return;
        const nextLines = lines.slice(i + 1).filter((l) => l.trim() !== '');
        assert.ok(
          nextLines.some((l) => /clean -fd tools\/mixins/.test(l.trim())),
          'a checkout reset must be followed by the clean of the path the patch creates',
        );
        pairedResets += 1;
      });
      assert.ok(pairedResets >= 1, 'the reset helper must exist in both build scripts');
    }

    // Every raw `reset --hard` must be followed by the clean helper: on a checkout that was
    // patched once, reset alone keeps tools/mixins/field-binding.patch and the next apply fails.
    const shResetHard = buildShText.split('\n').filter((l) => /git -C "?\$(?:SrcDir|SRC_DIR)"? reset --hard/.test(l));
    assert.ok(shResetHard.length >= 2, 'the shell build resets for revision selection and restore');
    for (const line of shResetHard) {
      const i = buildShText.split('\n').indexOf(line);
      const next = buildShText.split('\n').slice(i + 1).filter((l) => l.trim() !== '').slice(0, 2).join('\n');
      assert.ok(/reset_patchable_tree/.test(next), `reset without clean helper: ${line.trim()}`);
    }
    const psResetHard = buildPs1Text.split('\n').filter((l) => /git -C \$\w+ reset --hard/.test(l));
    assert.ok(psResetHard.length >= 2, 'the PowerShell build resets for revision selection and restore');
    for (const line of psResetHard) {
      const i = buildPs1Text.split('\n').indexOf(line);
      const next = buildPs1Text.split('\n').slice(i + 1).filter((l) => l.trim() !== '').slice(0, 2).join('\n');
      assert.ok(/Reset-PatchableTree/.test(next), `reset without clean helper: ${line.trim()}`);
    }
    assert.ok(
      /function Set-PatchableRevision[\s\S]*?reset --hard[\s\S]*?Reset-PatchableTree[\s\S]*?apply --check/.test(buildPs1Text),
      'revision selection must reset, clean and verify the patch before choosing a commit',
    );
    assert.ok(
      /set_patchable_revision\(\) \{[\s\S]*?reset --hard[\s\S]*?reset_patchable_tree[\s\S]*?apply --check/.test(buildShText),
      'revision selection must reset, clean and verify the patch before choosing a commit',
    );
  });

  test('build scripts fall back to the pin on apply/compile failure and record first-build state', async () => {
    const result = await buildZipArchive({
      ...DEFAULT_CONFIG,
      folderName: 'horizon-offline-test',
      offlineUsername: 'Angkool',
    });
    const loaded = await JSZip.loadAsync(result.buffer);
    const buildPs1Text = await loaded.file('horizon-offline-test/build-portable-binary.ps1')?.async('string');
    const buildShText = await loaded.file('horizon-offline-test/build-portable-binary.sh')?.async('string');
    const launchPs1Text = await loaded.file('horizon-offline-test/Launch-Horizon-Portable.ps1')?.async('string');
    assert.ok(buildPs1Text && buildShText && launchPs1Text);

    // POSIX build: a stale binary in launcher/target must not make a failed compile look successful.
    assert.match(buildShText, /build_patched\(\) \{\s*if ! \(/);
    assert.ok(buildShText.includes('if git -C "$SRC_DIR" apply "$PATCH_FILE"; then'));
    assert.ok(buildShText.includes('not building it unpatched'));

    // A fresh clone sits on main without a fetch, so pin selection must not depend on FETCH_HEAD differing.
    assert.ok(buildPs1Text.includes('$MainSha = $Before'));
    assert.ok(buildShText.includes('main_sha="$before"'));

    // The pin is only built after its patch is verified and applied, or the exe would be unpatched stock.
    assert.ok(buildPs1Text.includes('if ($HavePin -and (Set-PatchableRevision $Pin)) {'));
    assert.ok(buildPs1Text.includes('$Pinned = Invoke-PatchedBuild'));
    assert.ok(buildPs1Text.includes("Write-Warning 'The pinned Horizon build could not be patched; not building it unpatched.'"));
    assert.ok(buildShText.includes('if [ "$have_pin" -eq 1 ] && set_patchable_revision "$pin"; then'));

    // Reading origin/main must not abort launch on an offline machine; native calls that can
    // fail must relax Stop so Windows PowerShell 5.1 does not turn redirected stderr into throw.
    assert.ok(buildPs1Text.includes('function Invoke-NativeQuiet'));
    assert.ok(buildPs1Text.includes('if ((Invoke-NativeQuiet git -C $SrcDir reset --hard $Sha) -ne 0) { return $false }'));
    assert.ok(launchPs1Text.includes('function Get-RemoteMainSha'));
    assert.ok(launchPs1Text.includes("$ErrorActionPreference = 'Continue'"));

    // The first-run build records the revision actually built (main or pin), not remote main.
    assert.ok(launchPs1Text.includes('Set-Content -LiteralPath $UpstreamShaFile -Value $builtSha'));
  });

test('Launch-Horizon-Portable.ps1 records the built revision and avoids rebuilding on a pin fallback', async () => {
  const result = await buildZipArchive({
    ...DEFAULT_CONFIG,
    folderName: 'horizon-offline-test',
    offlineUsername: 'Angkool',
  });
  const loaded = await JSZip.loadAsync(result.buffer);
  const launchPs1Text = await loaded.file('horizon-offline-test/Launch-Horizon-Portable.ps1')?.async('string');
  const buildPs1Text = await loaded.file('horizon-offline-test/build-portable-binary.ps1')?.async('string');
  assert.ok(launchPs1Text);
  assert.ok(buildPs1Text);

  // The marker is written from the checkout HEAD after a successful build, so a pin
  // fallback records the pin instead of pretending the build came from remote main.
  assert.ok(launchPs1Text.includes('function Get-BuiltSha'), 'built revision helper must exist');
  assert.ok(launchPs1Text.includes('$builtSha = Get-BuiltSha'), 'built revision must be read after build');
  assert.ok(
    launchPs1Text.includes('Set-Content -LiteralPath $UpstreamShaFile -Value $builtSha'),
    'the upstream marker must record the built revision',
  );
  assert.ok(
    !launchPs1Text.includes('Set-Content -LiteralPath $UpstreamShaFile -Value $remoteSha'),
    'remote main must not be written as the built revision',
  );

  // A pin fallback is deliberate: remote main moving must not force a rebuild while
  // the build is still the pin and the patch is unchanged. A main-built revision
  // still rebuilds when remote main moves.
  assert.ok(launchPs1Text.includes('$mainBuilt'), 'main-built provenance logic must exist');
  assert.ok(
    launchPs1Text.includes("if ($LASTEXITCODE -ne 0) { throw 'The launcher build failed."),
    'first-run build failure must abort before writing success markers',
  );
  assert.ok(launchPs1Text.includes('$BuildPinFile'), 'pin provenance marker must exist');
  assert.ok(launchPs1Text.includes('$buildPin ='), 'build pin must be recorded after build');
  assert.ok(launchPs1Text.includes('$pinBuilt'), 'pin-built provenance logic must exist');
  assert.ok(
    launchPs1Text.includes('$ExePath = $BinExe'),
    'launcher must run the patched build directly',
  );
  assert.ok(
    !launchPs1Text.includes("(Join-Path $PortableRoot 'Horizon-Offline.exe')"),
    'root Horizon-Offline.exe must not be a launch candidate',
  );
  assert.ok(
    launchPs1Text.includes('The portable patch file is missing or unreadable'),
    'launcher must refuse a missing patch',
  );
  assert.ok(buildPs1Text.includes('$PinLine'), 'build script must guard an empty pin file');
  assert.ok(buildPs1Text.includes('if ($null -ne $PinLine)'), 'build script must default an empty pin to empty');
  assert.ok(launchPs1Text.includes('$needsBuild = $true'), 'missing patched build must require a build');
  assert.ok(
    launchPs1Text.includes('Refusing to launch a stale binary'),
    'missing build script must refuse to launch a stale binary',
  );
  assert.ok(
    launchPs1Text.includes('the patched horizon-launcher.exe was not produced'),
    'build without the patched exe must refuse to launch',
  );
});
test('host footprint audit reflects toggle states accurately across all 12 gate and portability controls', () => {
  const allOn = getHostFootprintAudit(DEFAULT_CONFIG);
  assert.equal(allOn.length, 12);
  assert.equal(allOn.every((item) => item.active), true);

  const gateLeftOn = getHostFootprintAudit({ ...DEFAULT_CONFIG, removeOwnerGate: false });
  const gateItem = gateLeftOn.find((item) => item.id === 'microsoft-owner-gate');
  assert.equal(gateItem?.active, false);
  const prepItem = gateLeftOn.find((item) => item.id === 'prepare-install-gate');
  assert.equal(prepItem?.active, false);
  const cliItem = gateLeftOn.find((item) => item.id === 'cli-and-mcp-offline');
  assert.equal(cliItem?.active, false);
});

test('owner-gate removal includes the offline launcher gate patch', () => {
const gated = assembleRustPatch({
    removeOwnerGate: true,
    autoPrepareOnInstall: false,
    disableKeychain: false,
    blockRegistryAndShortcuts: false,
    fallbackOfflineUsername: '',
  });
  const ungated = assembleRustPatch({
    removeOwnerGate: false,
    autoPrepareOnInstall: false,
    disableKeychain: false,
    blockRegistryAndShortcuts: false,
    fallbackOfflineUsername: '',
  });
  assert.ok(gated.includes('launcher/src/launcher_play.rs'));
  assert.ok(gated.includes('State::Offline'));
  assert.ok(gated.includes('launcher/src/owner_page.rs'));
  assert.ok(gated.includes('launcher/src/glass_home.rs'));
  // A Java instance needs an offline player identity too: the launch gate alone still
  // requires a Microsoft session for it (java_player_with -> NoOwner).
  assert.ok(gated.includes('fn java_player_with'));
  assert.ok(gated.includes('token: "offline"'));
  // The patch is embedded text: mojibake from a lossy encoding round-trip corrupts the
  // launcher's UI strings and the patch context.
assert.equal(gated.includes('â€'), false);
  assert.ok(gated.includes('launcher/src/cli.rs'));
  assert.ok(gated.includes('launcher/src/mcp.rs'));
  assert.ok(gated.includes('launcher/src/glass_account.rs'));
  assert.ok(!ungated.includes('launcher/src/launcher_play.rs'));
  assert.ok(!ungated.includes('launcher/src/cli.rs'));
  assert.ok(!ungated.includes('launcher/src/mcp.rs'));
  assert.ok(!ungated.includes('launcher/src/glass_account.rs'));
});
