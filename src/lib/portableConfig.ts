import {
  buildMinecraftJarsManifestJson,
  POPULAR_MINECRAFT_JARS,
  type MinecraftJarEntry,
} from './minecraftJars.ts';
import { assembleRustPatch } from './rustPatches.ts';

export type TargetPlatform = 'all' | 'windows-x64' | 'linux-x64' | 'macos-universal';
export type GraphicsApi = 'auto' | 'dx12' | 'opengl' | 'vulkan';
export type AccountKind = 'offline' | 'microsoft';

export interface OfflineAccountEntry {
  uuid: string;
  name: string;
  kind: 'offline';
}

export interface PortableConfig {
  folderName: string;
  offlineUsername: string;
  offlineAccounts?: OfflineAccountEntry[];
  targetPlatform: TargetPlatform;
  removeOwnerGate: boolean;
  disableMicrosoftOAuth: boolean;
  disableKeychain: boolean;
  disableSelfUpdate: boolean;
  disableTelemetry: boolean;
  blockRegistryAndShortcuts: boolean;
  sandboxHostEnv: boolean;
  includeUpstreamBinary: boolean;
  autoPrepareOnInstall: boolean;
  minecraftVersion: string;
  bundleMinecraftJars: boolean;
  memoryMb: number;
  graphicsApi: GraphicsApi;
}

export interface PortableFileEntry {
  path: string;
  content: string;
  executable?: boolean;
  category: 'launcher' | 'config' | 'patch' | 'builder' | 'sandbox';
  description: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Partial<Record<keyof PortableConfig, string>>;
}

export interface FootprintAuditItem {
  id: string;
  upstreamSource: string;
  upstreamBehavior: string;
  hostRisk: string;
  portableMitigation: string;
  active: boolean;
  category: 'host-path' | 'microsoft-gate' | 'network-registry';
}

export const DEFAULT_CONFIG: PortableConfig = {
  folderName: 'horizon-launcher-portable',
  offlineUsername: '',
  offlineAccounts: [],
  targetPlatform: 'all',
  removeOwnerGate: true,
  disableMicrosoftOAuth: true,
  disableKeychain: true,
  disableSelfUpdate: true,
  disableTelemetry: true,
  blockRegistryAndShortcuts: true,
  sandboxHostEnv: true,
  includeUpstreamBinary: false,
  autoPrepareOnInstall: true,
  minecraftVersion: '26.3',
  bundleMinecraftJars: false,
  memoryMb: 4096,
  graphicsApi: 'auto',
};

const RESERVED_WINDOWS_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

function toCrlf(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

export function validateConfig(config: PortableConfig): ValidationResult {
  const errors: Partial<Record<keyof PortableConfig, string>> = {};
  const folder = config.folderName.trim();

  if (!folder) {
    errors.folderName = 'Enter a folder name for the unzipped bundle.';
  } else if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,47}$/.test(folder)) {
    errors.folderName = 'Use 2-48 characters: letters, numbers, dots, dashes, or underscores.';
  } else if (folder.includes('..') || RESERVED_WINDOWS_NAMES.has(folder.toUpperCase())) {
    errors.folderName = 'Folder name cannot contain ".." or reserved system names.';
  }

  const username = config.offlineUsername.trim();
  if (!username) {
    errors.offlineUsername = 'Enter an offline player name.';
  } else if (!/^[a-zA-Z0-9_]{1,16}$/.test(username)) {
    errors.offlineUsername = 'Use 1-16 characters: letters, numbers, or underscores only.';
  }

  const mcVersion = config.minecraftVersion.trim();
  if (!mcVersion) {
    errors.minecraftVersion = 'Select a Minecraft version for asset preparation.';
  } else if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/.test(mcVersion) || mcVersion.includes('..')) {
    errors.minecraftVersion = 'Invalid Minecraft version identifier.';
  }

  if (!Number.isFinite(config.memoryMb) || config.memoryMb < 512 || config.memoryMb > 65536) {
    errors.memoryMb = 'Memory allocation must be between 512 MB and 65,536 MB.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Pure JavaScript MD5 for standard Minecraft UUID v3 ("OfflinePlayer:<name>")
 * so client previews and server ZIP builds compute identical deterministic UUIDs.
 */
function md5Bytes(input: string): Uint8Array {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const padLen = ((bytes.length + 8) >> 6) * 64 + 64;
  const buf = new Uint8Array(padLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(padLen - 8, bitLen >>> 0, true);
  view.setUint32(padLen - 4, Math.floor(bitLen / 0x100000000), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000);
  }

  for (let offset = 0; offset < padLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      const tmp = D;
      D = C;
      C = B;
      const x = (A + F + K[i] + M[g]) >>> 0;
      const rot = (x << s[i]) | (x >>> (32 - s[i]));
      B = (B + rot) >>> 0;
      A = tmp;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return out;
}

export function deterministicOfflineUuid(username: string): string {
  const hash = md5Bytes(`OfflinePlayer:${username.trim()}`);
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function undashedOfflineUuid(username: string): string {
  return deterministicOfflineUuid(username).replace(/-/g, '');
}

export function validateOfflineUsername(username: string): string | null {
  const trimmed = username.trim();
  if (!trimmed) {
    return 'Enter an offline player name.';
  }
  if (!/^[a-zA-Z0-9_]{1,16}$/.test(trimmed)) {
    return 'Use 1-16 characters: letters, numbers, or underscores only.';
  }
  return null;
}

export function createOfflineAccount(
  accounts: OfflineAccountEntry[],
  username: string,
): { accounts: OfflineAccountEntry[]; created: OfflineAccountEntry | null; error?: string } {
  const err = validateOfflineUsername(username);
  if (err) {
    return { accounts, created: null, error: err };
  }
  const cleanName = username.trim();
  const uuid = undashedOfflineUuid(cleanName);
  const existing = accounts.find(
    (a) => a.uuid === uuid || a.name.toLowerCase() === cleanName.toLowerCase(),
  );
  if (existing) {
    const updated: OfflineAccountEntry = { uuid, name: cleanName, kind: 'offline' };
    return {
      accounts: accounts.map((a) => (a.uuid === existing.uuid ? updated : a)),
      created: updated,
    };
  }
  const created: OfflineAccountEntry = { uuid, name: cleanName, kind: 'offline' };
  return {
    accounts: [...accounts, created],
    created,
  };
}

export function selectOfflineAccount(
  accounts: OfflineAccountEntry[],
  uuidOrName: string,
): { accounts: OfflineAccountEntry[]; selected: OfflineAccountEntry | null } {
  const match = accounts.find(
    (a) => a.uuid === uuidOrName || a.name.toLowerCase() === uuidOrName.trim().toLowerCase(),
  );
  return {
    accounts,
    selected: match ?? accounts[0] ?? null,
  };
}

export function removeOfflineAccount(
  accounts: OfflineAccountEntry[],
  uuid: string,
  currentSelectedUuid?: string,
): { accounts: OfflineAccountEntry[]; nextSelected: OfflineAccountEntry | null } {
  const remaining = accounts.filter((a) => a.uuid !== uuid);
  if (remaining.length === 0) {
    const fallback: OfflineAccountEntry = {
      uuid: undashedOfflineUuid('Traveler'),
      name: 'Traveler',
      kind: 'offline',
    };
    return { accounts: [fallback], nextSelected: fallback };
  }
  const preserved =
    currentSelectedUuid && uuid !== currentSelectedUuid
      ? remaining.find((a) => a.uuid === currentSelectedUuid)
      : undefined;
  return {
    accounts: remaining,
    nextSelected: preserved ?? remaining[0],
  };
}

export function normalizeOfflineAccounts(
  config: Pick<PortableConfig, 'offlineUsername' | 'offlineAccounts'>,
): { accounts: OfflineAccountEntry[]; selected: OfflineAccountEntry } {
  const activeNameRaw = config.offlineUsername.trim();
  const safeName = /^[a-zA-Z0-9_]{1,16}$/.test(activeNameRaw) ? activeNameRaw : '';

  const deduped: OfflineAccountEntry[] = [];
  const seen = new Set<string>();
  for (const item of config.offlineAccounts ?? []) {
    if (!item || typeof item.name !== 'string') continue;
    const clean = item.name.trim();
    if (!/^[a-zA-Z0-9_]{1,16}$/.test(clean)) continue;
    const uuid = undashedOfflineUuid(clean);
    if (seen.has(uuid)) continue;
    seen.add(uuid);
    deduped.push({ uuid, name: clean, kind: 'offline' });
  }

  // No name typed yet: nothing to select, and no default account is invented.
  if (!safeName) {
    return {
      accounts: deduped,
      selected: deduped[0] ?? { uuid: '', name: '', kind: 'offline' },
    };
  }

  const activeEntry: OfflineAccountEntry = {
    uuid: undashedOfflineUuid(safeName),
    name: safeName,
    kind: 'offline',
  };

  if (deduped.length === 0) {
    return { accounts: [activeEntry], selected: activeEntry };
  }

  const existingActive = deduped.find((a) => a.uuid === activeEntry.uuid);
  if (existingActive) {
    return { accounts: deduped, selected: existingActive };
  }

  return { accounts: [...deduped, activeEntry], selected: activeEntry };
}

export function getHostFootprintAudit(config: PortableConfig): FootprintAuditItem[] {
  return [
    {
      id: 'root-leases',
      upstreamSource: 'src/data_location/root_leases.rs (Registry::open)',
      upstreamBehavior:
        'Calls dirs::data_local_dir() / SHGetKnownFolderPath to write claim locks in %LOCALAPPDATA%\\horizon-launcher-root-leases or ~/.local/state/horizon-launcher-root-leases, ignoring env vars.',
      hostRisk: 'Leaves lock directories on host OS even when env overrides are set.',
      portableMitigation:
        'The runtime wrapper redirects LOCALAPPDATA and XDG_STATE_HOME into <folder>/sandbox, so claim locks land on the drive; HORIZON_LAUNCHER_HOME/HORIZON_HOME keep the data roots inside the folder.',
      active: config.sandboxHostEnv,
      category: 'host-path',
    },
    {
      id: 'location-pointer',
      upstreamSource: 'src/data_location.rs (bootstrap_path & portable_root)',
      upstreamBehavior: 'Reads/writes location.json and migration.lock under dirs::config_dir()/horizon-launcher-location.',
      hostRisk: 'Creates %APPDATA%\\horizon-launcher-location on host Windows or ~/.config/horizon-launcher-location on Linux.',
      portableMitigation:
        'Launch scripts write absolute USB paths to ./data/location.json on startup and bind HORIZON_LAUNCHER_LOCATION_FILE, which upstream reads before the user profile; the verified Rust patch adds portable_root() for the offline fallback.',
      active: true,
      category: 'host-path',
    },
    {
      id: 'data-and-game-homes',
      upstreamSource: 'src/backend/location.rs & src/backend/game_dirs.rs',
      upstreamBehavior: 'Defaults launcher data & game saves to dirs::data_dir()/horizon/{launcher,game}.',
      hostRisk: 'Scatters saves, versions, logs, libraries, Java runtimes, and crash reports into host user profile.',
      portableMitigation:
        'Binds HORIZON_LAUNCHER_HOME=./data/launcher and HORIZON_HOME=./data/game inside the unzipped folder with full saves, logs, versions, java, and cache dirs.',
      active: true,
      category: 'host-path',
    },
    {
      id: 'offline-identity-model',
      upstreamSource: 'src/account.rs (Microsoft sign-in & saved accounts)',
      upstreamBehavior:
        'Account model supports only Microsoft accounts with XUIDs and keychain secrets; no local account type exists.',
      hostRisk: 'Forces Microsoft OAuth just to pick a player identity or launch singleplayer/LAN worlds.',
      portableMitigation:
        'In a portable folder with no Microsoft owner, Play uses the game\'s supported account-free single-player (--developer-single-player) instead of requiring OAuth; Microsoft sign-in stays for online play.',
      active: config.removeOwnerGate,
      category: 'microsoft-gate',
    },
    {
      id: 'microsoft-owner-gate',
      upstreamSource: 'src/account.rs (owner gate), src/blocks_play.rs & src/owner_page.rs',
      upstreamBehavior:
        'Blocks Play, Install, Launch button enablement, and opens Owner/Sign-In overlay when no signed-in Microsoft owner exists.',
      hostRisk: 'Prevents launching offline or on air-gapped USB drives even with an active local profile.',
      portableMitigation:
        'The verified Rust patch lets developer_offline::enabled() return true in a portable folder when no Microsoft owner exists; handle_game_session then starts the game account-free after the game\'s own capability check.',
      active: config.removeOwnerGate,
      category: 'microsoft-gate',
    },
    {
      id: 'session-and-keychain',
      upstreamSource: 'src/account/session.rs, src/account.rs (secret store) & src/glass_account.rs',
      upstreamBehavior:
        'Reads OS Keychain/secret store on every status check and marks accounts SignInRequired or attempts token refresh before launch.',
      hostRisk: 'Locks out local identities behind keyring prompts and breaks portable drives across PCs.',
      portableMitigation:
        'Sets HORIZON_NO_KEYCHAIN=1 (upstream then uses a memory store), so a portable drive never touches the host keychain or its prompts.',
      active: config.disableKeychain || config.removeOwnerGate,
      category: 'microsoft-gate',
    },
    {
      id: 'msa-oauth-and-settings',
      upstreamSource: 'src/account.rs & src/blocks_settings.rs',
      upstreamBehavior:
        'Assumes every account uses Microsoft browser OAuth, gates Sign-Out/Account settings behind MS labels, and triggers MS onboarding on setup.',
      hostRisk: 'Exposes misleading "Signed out" badges and blocks first-run setup when offline.',
      portableMitigation:
        'Labels local play honestly as offline and suppresses Microsoft OAuth when HORIZON_MSA_CLIENT_ID is empty; Microsoft sign-in stays available for online play.',
      active: config.disableMicrosoftOAuth || config.removeOwnerGate,
      category: 'microsoft-gate',
    },
    {
      id: 'mods-and-skins-honesty',
      upstreamSource: 'src/mods/actions.rs, mods_page/install/requests.rs & skins_page/*',
      upstreamBehavior:
        'Mods install checks account_ready() for MS sign-in; Skins & Capes block offline view or prompt MS sign-in unconditionally.',
      hostRisk: 'Prevents installing compatible mods or confuses local players on Skins & Capes without explaining online-only Microsoft requirements.',
      portableMitigation:
        'Allows mod installs with offline identities, while skins & Microsoft/Mojang cape uploads explicitly indicate Microsoft account required without blocking singleplayer/LAN play.',
      active: config.removeOwnerGate,
      category: 'microsoft-gate',
    },
    {
      id: 'cli-and-mcp-offline',
      upstreamSource: 'src/cli.rs (accounts), src/mcp.rs & src/launch.rs',
      upstreamBehavior:
        'CLI and MCP account tools only expose Microsoft device-code sign-in and reject offline launch/play.',
      hostRisk: 'Automation, headless tests, and CLI launches fail without an interactive Microsoft browser login.',
      portableMitigation:
        'CLI Play goes through the same developer_offline::enabled() check, so a portable folder with no owner starts account-free single-player; Microsoft sign-in stays available for online play.',
      active: config.removeOwnerGate,
      category: 'microsoft-gate',
    },
    {
      id: 'prepare-install-gate',
      upstreamSource: 'src/launcher_play.rs & src/backend.rs (assets)',
      upstreamBehavior:
        'Install stops after unpacking without preparing resources; download_for_owner() blocks Mojang asset & server jar fetches unless a signed-in Microsoft owner exists.',
      hostRisk: 'Fails Prepare on Install/Play in offline or Microsoft-free portable folders.',
      portableMitigation:
        'The studio pre-stages client.jar, server.jar and version JSON inside ./data/launcher/ so preparation needs no owner download; the portable offline fallback also skips the sign-in prompt before Play.',
      active: config.autoPrepareOnInstall && config.removeOwnerGate,
      category: 'microsoft-gate',
    },
    {
      id: 'registry-updates-telemetry',
      upstreamSource: 'src/installer.rs, src/backend.rs (updates) & src/telemetry.rs',
      upstreamBehavior:
        'Writes HKCU\\Software\\Horizon\\Launcher registry keys, desktop entries, GitHub release polls, and telemetry pings.',
      hostRisk: 'Modifies host Windows registry and stalls in strictly offline environments.',
      portableMitigation:
        'Sets HORIZON_LAUNCHER_NO_SELF_UPDATE=1, HORIZON_TELEMETRY_URL=off, desktop_entry: false and ping_off: true; the portable folder never runs the Windows installer, so no registry keys or shortcuts are written.',
      active: config.disableSelfUpdate || config.disableTelemetry || config.blockRegistryAndShortcuts,
      category: 'network-registry',
    },
    {
      id: 'renderer-backend-fallback',
      upstreamSource: 'data/game/horizon-graphics.txt (wgpu Graphics API selection)',
      upstreamBehavior:
        'Selects GPU graphics backend dynamically at runtime; Vulkan backend can crash on incompatible or older host GPUs during portable USB roaming.',
      hostRisk: 'Launcher or game fails on startup when moving USB drives between GPUs with broken Vulkan ICD drivers.',
      portableMitigation:
        'Writes explicit horizon-graphics.txt backend preference inside ./data/game/ and documents DirectX 12 / OpenGL fallback for systems where Vulkan fails on launch.',
      active: true,
      category: 'host-path',
    },
  ];
}

function buildRustPatch(config: PortableConfig): string {
  const { selected } = normalizeOfflineAccounts(config);
  return assembleRustPatch({
    removeOwnerGate: config.removeOwnerGate,
    autoPrepareOnInstall: config.autoPrepareOnInstall,
    disableKeychain: config.disableKeychain,
    blockRegistryAndShortcuts: config.blockRegistryAndShortcuts,
    fallbackOfflineUsername: selected.name,
  });
}

function buildWindowsBatch(config: PortableConfig): string {
  const safeMc = config.minecraftVersion.trim() || DEFAULT_CONFIG.minecraftVersion;
  const { selected } = normalizeOfflineAccounts(config);
  return toCrlf(`@echo off
setlocal EnableExtensions

rem Resolve the unzipped folder path without trailing backslash
set "PORTABLE_ROOT=%~dp0"
if "%PORTABLE_ROOT:~-1%"=="\\" set "PORTABLE_ROOT=%PORTABLE_ROOT:~0,-1%"

rem Ensure strictly local directories inside the unzipped folder
if not exist "%PORTABLE_ROOT%\\bin" mkdir "%PORTABLE_ROOT%\\bin"
if not exist "%PORTABLE_ROOT%\\data\\launcher\\profiles" mkdir "%PORTABLE_ROOT%\\data\\launcher\\profiles"
if not exist "%PORTABLE_ROOT%\\data\\launcher\\minecraft\\versions" mkdir "%PORTABLE_ROOT%\\data\\launcher\\minecraft\\versions"
if not exist "%PORTABLE_ROOT%\\data\\launcher\\minecraft\\assets" mkdir "%PORTABLE_ROOT%\\data\\launcher\\minecraft\\assets"
if not exist "%PORTABLE_ROOT%\\data\\launcher\\minecraft\\libraries" mkdir "%PORTABLE_ROOT%\\data\\launcher\\minecraft\\libraries"
if not exist "%PORTABLE_ROOT%\\data\\launcher\\java" mkdir "%PORTABLE_ROOT%\\data\\launcher\\java"
if not exist "%PORTABLE_ROOT%\\data\\launcher\\server-jars" mkdir "%PORTABLE_ROOT%\\data\\launcher\\server-jars"
if not exist "%PORTABLE_ROOT%\\data\\launcher\\logs" mkdir "%PORTABLE_ROOT%\\data\\launcher\\logs"
if not exist "%PORTABLE_ROOT%\\data\\launcher\\crash-reports" mkdir "%PORTABLE_ROOT%\\data\\launcher\\crash-reports"
if not exist "%PORTABLE_ROOT%\\data\\launcher\\cache" mkdir "%PORTABLE_ROOT%\\data\\launcher\\cache"
if not exist "%PORTABLE_ROOT%\\data\\minecraft\\versions" mkdir "%PORTABLE_ROOT%\\data\\minecraft\\versions"
if not exist "%PORTABLE_ROOT%\\data\\game\\saves" mkdir "%PORTABLE_ROOT%\\data\\game\\saves"
if not exist "%PORTABLE_ROOT%\\data\\game\\logs" mkdir "%PORTABLE_ROOT%\\data\\game\\logs"
if not exist "%PORTABLE_ROOT%\\data\\game\\crash-reports" mkdir "%PORTABLE_ROOT%\\data\\game\\crash-reports"
if not exist "%PORTABLE_ROOT%\\data\\build" mkdir "%PORTABLE_ROOT%\\data\\build"
if not exist "%PORTABLE_ROOT%\\data\\cache" mkdir "%PORTABLE_ROOT%\\data\\cache"
if not exist "%PORTABLE_ROOT%\\data\\root-leases" mkdir "%PORTABLE_ROOT%\\data\\root-leases"
${config.sandboxHostEnv ? `if not exist "%PORTABLE_ROOT%\\sandbox\\appdata" mkdir "%PORTABLE_ROOT%\\sandbox\\appdata"
if not exist "%PORTABLE_ROOT%\\sandbox\\localappdata" mkdir "%PORTABLE_ROOT%\\sandbox\\localappdata"
if not exist "%PORTABLE_ROOT%\\sandbox\\temp" mkdir "%PORTABLE_ROOT%\\sandbox\\temp"` : ''}

rem Terminate any hanging or zombie Horizon processes from previous crashes
for %%p in (Horizon-Offline.exe horizon-launcher.exe) do (
  tasklist /FI "IMAGENAME eq %%p" 2>NUL | find /I /N "%%p" >NUL
  if "%ERRORLEVEL%"=="0" (
    echo [Notice] A %%p process is already running in background.
    echo Closing previous background process to release locks...
    taskkill /F /IM %%p /T >NUL 2>&1
    timeout /T 1 /NOBREAK >NUL
  )
)

rem Release stale lock files if no launcher process is running
del /F /Q "%PORTABLE_ROOT%\\data\\migration.lock" >NUL 2>&1
del /F /Q "%PORTABLE_ROOT%\\data\\location.lock" >NUL 2>&1
del /F /Q "%PORTABLE_ROOT%\\data\\root-leases\\gate.lock" >NUL 2>&1

rem Update data\\location.json for the current drive letter so USB drives work on any PC
set "JSON_ROOT=%PORTABLE_ROOT:\\=\\\\%"
(
echo {
echo   "version": 1,
echo   "roots": {
echo     "launcher": "%JSON_ROOT%\\\\data\\\\launcher",
echo     "game": "%JSON_ROOT%\\\\data\\\\game",
echo     "build": "%JSON_ROOT%\\\\data\\\\build"
echo   }
echo }
) > "%PORTABLE_ROOT%\\data\\location.json"

rem Bind all Horizon Launcher roots inside this unzipped folder
set "HORIZON_PORTABLE_ROOT=%PORTABLE_ROOT%"
set "HORIZON_LAUNCHER_HOME=%PORTABLE_ROOT%\\data\\launcher"
set "HORIZON_HOME=%PORTABLE_ROOT%\\data\\game"
set "HORIZON_LAUNCHER_LOCATION_FILE=%PORTABLE_ROOT%\\data\\location.json"
rem Remember the real Minecraft folder before APPDATA is sandboxed, so Horizon can
rem link the game's libraries and assets from it instead of an almost-empty folder.
if not defined HORIZON_HOST_MINECRAFT if exist "%APPDATA%\\.minecraft" set "HORIZON_HOST_MINECRAFT=%APPDATA%\\.minecraft"
set "HORIZON_OFFLINE_PLAYER=${selected.name}"
rem The game reads its offline identity from this file: keep it on the selected profile.
if not "%HORIZON_OFFLINE_PLAYER%"=="" (
  if not exist "%PORTABLE_ROOT%\\data\\game" mkdir "%PORTABLE_ROOT%\\data\\game"
  (echo name:%HORIZON_OFFLINE_PLAYER%)> "%PORTABLE_ROOT%\\data\\game\\horizon-player.txt"
)

${config.sandboxHostEnv ? `rem Confine app data inside ./sandbox (keeps USERPROFILE intact for Windows Shell & DirectX)
set "APPDATA=%PORTABLE_ROOT%\\sandbox\\appdata"
set "LOCALAPPDATA=%PORTABLE_ROOT%\\sandbox\\localappdata"
set "TEMP=%PORTABLE_ROOT%\\sandbox\\temp"
set "TMP=%PORTABLE_ROOT%\\sandbox\\temp"` : ''}

rem Horizon reads its game files from the real install when one was found.
if defined HORIZON_HOST_MINECRAFT (
  set "HORIZON_MINECRAFT_DIR=%HORIZON_HOST_MINECRAFT%"
) else (
  set "HORIZON_MINECRAFT_DIR=%PORTABLE_ROOT%\\data\\minecraft"
)

rem Offline & Microsoft Gate Removal Environment Flags
${config.disableKeychain ? 'set "HORIZON_NO_KEYCHAIN=1"' : 'rem Keychain enabled'}
${config.disableSelfUpdate ? 'set "HORIZON_LAUNCHER_NO_SELF_UPDATE=1"' : 'rem Self-update enabled'}
${config.disableTelemetry ? 'set "HORIZON_TELEMETRY_URL=off"' : 'rem Telemetry enabled'}
${config.disableMicrosoftOAuth ? 'set "HORIZON_MSA_CLIENT_ID="' : 'rem MSA Client ID retained'}
${config.removeOwnerGate ? 'set "HORIZON_OFFLINE_BYPASS=1"' : 'rem Owner gate retained'}
${config.autoPrepareOnInstall ? 'set "HORIZON_AUTO_PREPARE=1"' : 'rem Auto-prepare on Install disabled'}

${config.autoPrepareOnInstall ? `rem Pre-stage Minecraft client.jar, server.jar, and manifest if missing
if not exist "%PORTABLE_ROOT%\\data\\launcher\\minecraft\\versions\\${safeMc}\\${safeMc}.jar" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%PORTABLE_ROOT%\\prepare-minecraft-assets.ps1" -Quiet
)` : ''}

set "LAUNCHER_EXE="
if exist "%PORTABLE_ROOT%\\Horizon-Offline.exe" set "LAUNCHER_EXE=%PORTABLE_ROOT%\\Horizon-Offline.exe"
if not defined LAUNCHER_EXE if exist "%PORTABLE_ROOT%\\bin\\Horizon-Offline.exe" set "LAUNCHER_EXE=%PORTABLE_ROOT%\\bin\\Horizon-Offline.exe"
if not defined LAUNCHER_EXE if exist "%PORTABLE_ROOT%\\bin\\horizon-launcher.exe" set "LAUNCHER_EXE=%PORTABLE_ROOT%\\bin\\horizon-launcher.exe"
if not defined LAUNCHER_EXE if exist "%PORTABLE_ROOT%\\horizon-launcher.exe" set "LAUNCHER_EXE=%PORTABLE_ROOT%\\horizon-launcher.exe"

if exist "%LAUNCHER_EXE%" goto :run_launcher

echo.
echo ====================================================================
echo  Horizon Portable - Executable Not Yet in bin\\horizon-launcher.exe
echo ====================================================================
echo.
echo Choose how to populate bin\\horizon-launcher.exe:
echo   [1] Build patched offline binary from source (auto-prepare + no MS gates)
echo   [2] Download official Horizon Launcher installer into sandbox\\
echo   [Q] Quit
echo.
choice /C 12Q /N /M "Select option [1, 2, Q]: "
if errorlevel 3 exit /b 0
if errorlevel 2 goto :fetch_official
if errorlevel 1 goto :build_patched

:build_patched
call "%PORTABLE_ROOT%\\Build-Portable-Binary.bat"
set "LAUNCHER_EXE=%PORTABLE_ROOT%\\bin\\horizon-launcher.exe"
if exist "%LAUNCHER_EXE%" goto :run_launcher
echo.
echo Build did not produce "%LAUNCHER_EXE%".
pause
exit /b 1

:fetch_official
echo.
echo Downloading official Horizon Launcher installer into sandbox...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; $page=(Invoke-WebRequest -Uri 'https://playhorizon.dev/download' -UseBasicParsing).Content; $m=[regex]::Match($page,'https://dl\\.playhorizon\\.dev/\\S*horizon-launcher-setup\\.exe'); $url=if($m.Success){$m.Value.TrimEnd('\\')}else{'https://dl.playhorizon.dev/launcher%400.2.109-mirror.5/horizon-launcher-setup.exe'}; $out=Join-Path '%PORTABLE_ROOT%' 'sandbox\\horizon-launcher-setup.exe'; Invoke-WebRequest -Uri $url -OutFile $out"
if errorlevel 1 (
  echo Failed to download the Horizon Launcher installer.
  pause
  exit /b 1
)
echo.
echo The official Windows download is an installer, so it cannot be dropped into bin\\ as-is.
echo Run "%PORTABLE_ROOT%\\sandbox\\horizon-launcher-setup.exe" once, then copy horizon-launcher.exe
echo into "%PORTABLE_ROOT%\\bin\\", or choose option [1] to build the portable binary from source.
pause
exit /b 1

:run_launcher
echo Starting Horizon Portable from "%PORTABLE_ROOT%"...
set "LOG_FILE=%PORTABLE_ROOT%\\data\\launcher\\logs\\horizon.log"
pushd "%PORTABLE_ROOT%"
"%LAUNCHER_EXE%" %*
set "EXIT_CODE=%ERRORLEVEL%"
popd
if not "%EXIT_CODE%"=="0" (
  echo.
  echo ====================================================================
  echo  Horizon Launcher exited with code %EXIT_CODE%.
  echo ====================================================================
  if exist "%LOG_FILE%" (
    echo.
    echo Recent launcher log output:
    powershell -NoProfile -Command "Get-Content -Path '%LOG_FILE%' -Tail 30" 2>NUL
  )
  echo.
  echo Tip: If the launcher stopped opening, run "Reset-And-Clean-Locks.bat".
  pause
)
endlocal
`);
}

function buildWindowsPs1(config: PortableConfig): string {
  const safeMc = config.minecraftVersion.trim() || DEFAULT_CONFIG.minecraftVersion;
  const { selected } = normalizeOfflineAccounts(config);
  return toCrlf(`$ErrorActionPreference = 'Stop'
$PortableRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

try {
  $Dirs = @(
    (Join-Path $PortableRoot 'bin'),
    (Join-Path $PortableRoot 'data\\launcher\\profiles'),
    (Join-Path $PortableRoot 'data\\launcher\\minecraft\\versions'),
    (Join-Path $PortableRoot 'data\\launcher\\minecraft\\assets'),
    (Join-Path $PortableRoot 'data\\launcher\\minecraft\\libraries'),
    (Join-Path $PortableRoot 'data\\launcher\\java'),
    (Join-Path $PortableRoot 'data\\launcher\\server-jars'),
    (Join-Path $PortableRoot 'data\\launcher\\logs'),
    (Join-Path $PortableRoot 'data\\launcher\\crash-reports'),
    (Join-Path $PortableRoot 'data\\launcher\\cache'),
    (Join-Path $PortableRoot 'data\\minecraft\\versions'),
    (Join-Path $PortableRoot 'data\\game\\saves'),
    (Join-Path $PortableRoot 'data\\game\\logs'),
    (Join-Path $PortableRoot 'data\\game\\crash-reports'),
    (Join-Path $PortableRoot 'data\\build'),
    (Join-Path $PortableRoot 'data\\cache'),
    (Join-Path $PortableRoot 'data\\root-leases')
  )
${config.sandboxHostEnv ? `  $Dirs += @(
    (Join-Path $PortableRoot 'sandbox\\appdata'),
    (Join-Path $PortableRoot 'sandbox\\localappdata'),
    (Join-Path $PortableRoot 'sandbox\\temp')
  )` : ''}
  foreach ($d in $Dirs) {
    if (-not (Test-Path -LiteralPath $d)) {
      New-Item -ItemType Directory -Path $d -Force | Out-Null
    }
  }

  # Terminate any hanging or zombie background processes from previous sessions
  Get-Process -Name "Horizon-Offline", "horizon-launcher" -ErrorAction SilentlyContinue | ForEach-Object {
    Write-Host "[Notice] Closing stuck background process (PID $($_.Id))..." -ForegroundColor Yellow
    Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
  }

  # Clear stale lock files
  Remove-Item -Path (Join-Path $PortableRoot "data\\migration.lock") -Force -ErrorAction SilentlyContinue
  Remove-Item -Path (Join-Path $PortableRoot "data\\location.lock") -Force -ErrorAction SilentlyContinue
  Remove-Item -Path (Join-Path $PortableRoot "data\\root-leases\\gate.lock") -Force -ErrorAction SilentlyContinue

  # Keep data/location.json updated for the active USB drive letter
  $LocationObj = @{
    version = 1
    roots = @{
      launcher = (Join-Path $PortableRoot 'data\\launcher')
      game     = (Join-Path $PortableRoot 'data\\game')
      build    = (Join-Path $PortableRoot 'data\\build')
    }
  }
  $LocationObj | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $PortableRoot 'data\\location.json') -Encoding UTF8

  $env:HORIZON_PORTABLE_ROOT = $PortableRoot
  $env:HORIZON_LAUNCHER_HOME = Join-Path $PortableRoot 'data\\launcher'
  $env:HORIZON_HOME = Join-Path $PortableRoot 'data\\game'
  $env:HORIZON_LAUNCHER_LOCATION_FILE = Join-Path $PortableRoot 'data\\location.json'
  # The real Minecraft folder, kept before APPDATA is sandboxed: Horizon links libraries
  # and assets from it instead of looking in an almost-empty portable folder.
  $HostMinecraft = if ($env:HORIZON_HOST_MINECRAFT) {
    $env:HORIZON_HOST_MINECRAFT
  } elseif (Test-Path -LiteralPath (Join-Path $env:APPDATA '.minecraft')) {
    Join-Path $env:APPDATA '.minecraft'
  } else {
    $null
  }
  $env:HORIZON_OFFLINE_PLAYER = '${selected.name}'
  # The game reads its offline identity from this file: keep it on the selected profile.
  if ($env:HORIZON_OFFLINE_PLAYER) {
    $PlayerNameFile = Join-Path $PortableRoot 'data\\game\\horizon-player.txt'
    New-Item -ItemType Directory -Path (Split-Path -Parent $PlayerNameFile) -Force | Out-Null
    [System.IO.File]::WriteAllText($PlayerNameFile, 'name:' + $env:HORIZON_OFFLINE_PLAYER + [Environment]::NewLine)
  }
${config.sandboxHostEnv ? `  $env:APPDATA = Join-Path $PortableRoot 'sandbox\\appdata'
  $env:LOCALAPPDATA = Join-Path $PortableRoot 'sandbox\\localappdata'
  $env:TEMP = Join-Path $PortableRoot 'sandbox\\temp'
  $env:TMP = Join-Path $PortableRoot 'sandbox\\temp'` : ''}
  $env:HORIZON_MINECRAFT_DIR = if ($HostMinecraft) { $HostMinecraft } else { Join-Path $PortableRoot 'data\\minecraft' }
${config.disableKeychain ? "  $env:HORIZON_NO_KEYCHAIN = '1'" : ''}
${config.disableSelfUpdate ? "  $env:HORIZON_LAUNCHER_NO_SELF_UPDATE = '1'" : ''}
${config.disableTelemetry ? "  $env:HORIZON_TELEMETRY_URL = 'off'" : ''}
${config.disableMicrosoftOAuth ? "  $env:HORIZON_MSA_CLIENT_ID = ''" : ''}
${config.removeOwnerGate ? "  $env:HORIZON_OFFLINE_BYPASS = '1'" : ''}
${config.autoPrepareOnInstall ? `  $env:HORIZON_AUTO_PREPARE = '1'
  $DefaultClientJar = Join-Path $PortableRoot 'data\\launcher\\minecraft\\versions\\${safeMc}\\${safeMc}.jar'
  if (-not (Test-Path -LiteralPath $DefaultClientJar)) {
    & (Join-Path $PortableRoot 'prepare-minecraft-assets.ps1') -Quiet
  }` : ''}

  $BinDir = Join-Path $PortableRoot 'bin'
  $BinExe = Join-Path $BinDir 'horizon-launcher.exe'
  $Candidates = @(
    (Join-Path $PortableRoot 'Horizon-Offline.exe'),
    (Join-Path $PortableRoot 'bin\\Horizon-Offline.exe'),
    (Join-Path $PortableRoot 'bin\\horizon-launcher.exe'),
    (Join-Path $PortableRoot 'horizon-launcher.exe')
  )
  $ExePath = $Candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

  if (-not $ExePath) {
    Write-Host ''
    Write-Host 'Horizon Portable - bin\\horizon-launcher.exe not found yet.' -ForegroundColor Yellow
    Write-Host '  [1] Build patched offline binary from source (auto-prepare + no MS gates)'
    Write-Host '  [2] Download official Horizon Launcher installer into sandbox\\'
    Write-Host '  [Q] Quit'
    $choice = Read-Host 'Select option [1, 2, Q]'
    if ($choice -eq '1') {
      & (Join-Path $PortableRoot 'build-portable-binary.ps1')
    } elseif ($choice -eq '2') {
      $Setup = Join-Path $PortableRoot 'sandbox\\horizon-launcher-setup.exe'
      $Page = (Invoke-WebRequest -Uri 'https://playhorizon.dev/download' -UseBasicParsing).Content
      $Match = [regex]::Match($Page, 'https://dl\\.playhorizon\\.dev/\\S*horizon-launcher-setup\\.exe')
      $Url = if ($Match.Success) { $Match.Value.TrimEnd('\\') } else { 'https://dl.playhorizon.dev/launcher%400.2.109-mirror.5/horizon-launcher-setup.exe' }
      Invoke-WebRequest -Uri $Url -OutFile $Setup
      Write-Host "The official Windows download is an installer. Run '$Setup' once, then copy horizon-launcher.exe into '$BinDir'." -ForegroundColor Yellow
      Read-Host 'Press Enter to close'
      exit 0
    } else {
      exit 0
    }
    $ExePath = if (Test-Path -LiteralPath $BinExe) { $BinExe } else { $null }
    if (-not $ExePath) {
      throw "Executable was not created at '$BinExe'."
    }
  }

  Push-Location $PortableRoot
  try {
    & $ExePath @args
    if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
      Write-Host "Horizon Launcher exited with code $LASTEXITCODE." -ForegroundColor Red
      $LogFile = Join-Path $PortableRoot "data\\launcher\\logs\\horizon.log"
      if (Test-Path -LiteralPath $LogFile) {
        Write-Host "Recent launcher log output:" -ForegroundColor Yellow
        Get-Content -Path $LogFile -Tail 25
      }
      Write-Host "Tip: Double-click Reset-And-Clean-Locks.bat if locks or background processes are stuck." -ForegroundColor Cyan
      Read-Host 'Press Enter to close'
    }
  } finally {
    Pop-Location
  }
} catch {
  Write-Host $_ -ForegroundColor Red
  Read-Host 'Press Enter to close'
  exit 1
}
`);
}

function buildBuildBatch(): string {
  return toCrlf(`@echo off
setlocal
set "PORTABLE_ROOT=%~dp0"
if "%PORTABLE_ROOT:~-1%"=="\\" set "PORTABLE_ROOT=%PORTABLE_ROOT:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -File "%PORTABLE_ROOT%\\build-portable-binary.ps1"
if errorlevel 1 (
  echo.
  echo Build failed. Review the error above.
  pause
  exit /b 1
)
endlocal
`);
}

function buildCompilePs1(): string {
  return toCrlf(`$ErrorActionPreference = 'Stop'
$PortableRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$SrcDir = Join-Path $PortableRoot 'sandbox\\src-checkout'
$PatchFile = Join-Path $PortableRoot 'patches\\horizon-portable-offline.patch'
$BinDir = Join-Path $PortableRoot 'bin'
$OutExe = Join-Path $BinDir 'horizon-launcher.exe'

try {
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Host ''
    Write-Host 'Git was not found on this machine: the launcher source cannot be fetched without it.' -ForegroundColor Yellow
    $choice = Read-Host 'Download and install Git now? [y/N]'
    if ($choice -match '^(y|yes)$') {
      if (Get-Command winget -ErrorAction SilentlyContinue) {
        winget install --id Git.Git --accept-source-agreements --accept-package-agreements
        if ($LASTEXITCODE -ne 0) { throw 'The Git install did not finish. Install it from https://git-scm.com and re-run Build-Portable-Binary.bat.' }
      } else {
        Write-Host 'Downloading Git for Windows...' -ForegroundColor Cyan
        $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/git-for-windows/git/releases/latest' -Headers @{ 'User-Agent' = 'horizon-portable-studio' }
        $asset = $release.assets | Where-Object { $_.name -match '^Git-[\\d.]+-64-bit\\.exe$' } | Select-Object -First 1
        if (-not $asset) { throw 'Could not find the Git for Windows installer. Install it from https://git-scm.com and re-run Build-Portable-Binary.bat.' }
        $gitSetup = Join-Path $env:TEMP 'git-for-windows.exe'
        Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $gitSetup
        Write-Host 'Installing Git (this takes a minute)...' -ForegroundColor Cyan
        Start-Process -FilePath $gitSetup -ArgumentList '/VERYSILENT', '/NORESTART' -Wait
      }
      $env:Path = "$env:ProgramFiles\\Git\\cmd;$env:Path"
      if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        throw 'Git was installed, but is not on PATH in this window. Close it, open a new one and re-run Build-Portable-Binary.bat.'
      }
    } else {
      throw 'Git is required to fetch the launcher source. Install it from https://git-scm.com and re-run Build-Portable-Binary.bat.'
    }
  }
  if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    Write-Host ''
    Write-Host 'Rust was not found on this machine: the patched launcher cannot be compiled without it.' -ForegroundColor Yellow
    Write-Host 'Install Rust from https://rustup.rs (on Windows, rustup also needs the MSVC C++ build tools).'
    $choice = Read-Host 'Download and start the Rust installer now? [y/N]'
    if ($choice -match '^(y|yes)$') {
      $rustup = Join-Path $env:TEMP 'rustup-init.exe'
      Write-Host 'Downloading rustup...' -ForegroundColor Cyan
      Invoke-WebRequest -Uri 'https://win.rustup.rs/x86_64' -OutFile $rustup
      Write-Host 'Starting the Rust installer. Follow its prompts, then come back here.' -ForegroundColor Cyan
      Start-Process -FilePath $rustup -Wait
      $env:Path = "$env:USERPROFILE\\.cargo\\bin;$env:Path"
      if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
        throw 'Rust was installed, but cargo is not on PATH in this window. Close it, open a new one and re-run Build-Portable-Binary.bat.'
      }
    } else {
      throw 'Rust is required to build the patched launcher. Install it from https://rustup.rs and re-run Build-Portable-Binary.bat.'
    }
  }

  # Rust on Windows also needs the MSVC C++ linker that the Visual Studio build tools install.
  $rustcHost = (& rustc -vV 2>$null) | Select-String '^host:'
  if ("$rustcHost" -match 'windows-msvc') {
    $vswhere = Join-Path "\${env:ProgramFiles(x86)}" 'Microsoft Visual Studio\\Installer\\vswhere.exe'
    $msvc = if (Test-Path -LiteralPath $vswhere) {
      & $vswhere -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -latest -property installationPath
    } else {
      ''
    }
    if (-not $msvc) {
      Write-Host ''
      Write-Host 'The MSVC C++ build tools were not found: Rust needs the link.exe they install.' -ForegroundColor Yellow
      Write-Host 'Install "Build Tools for Visual Studio" with the Desktop development with C++ workload:'
      Write-Host '  https://visualstudio.microsoft.com/visual-cpp-build-tools/'
      $choice = Read-Host 'Download and install them now? [y/N]'
      if ($choice -match '^(y|yes)$') {
        if (Get-Command winget -ErrorAction SilentlyContinue) {
          winget install --id Microsoft.VisualStudio.2022.BuildTools --accept-source-agreements --accept-package-agreements --override "--wait --quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
          if ($LASTEXITCODE -ne 0) {
            throw 'The build tools install did not finish. Install them from the link above and re-run Build-Portable-Binary.bat.'
          }
        } else {
          Write-Host 'Downloading the Visual Studio Build Tools bootstrapper...' -ForegroundColor Cyan
          $vsSetup = Join-Path $env:TEMP 'vs_buildtools.exe'
          Invoke-WebRequest -Uri 'https://aka.ms/vs/17/release/vs_BuildTools.exe' -OutFile $vsSetup
          Write-Host 'Installing the C++ build tools (several GB, this can take a while)...' -ForegroundColor Cyan
          Start-Process -FilePath $vsSetup -ArgumentList '--wait', '--quiet', '--norestart', '--add', 'Microsoft.VisualStudio.Workload.VCTools', '--includeRecommended' -Wait
        }
        Write-Host 'Build tools installed. If the build still cannot find link.exe, close this window, open a new one and re-run.' -ForegroundColor Cyan
      } else {
        throw 'The MSVC C++ build tools are required to link the launcher. Install them and re-run Build-Portable-Binary.bat.'
      }
    }
  }

  $SandboxDir = Join-Path $PortableRoot 'sandbox'
  if (-not (Test-Path -LiteralPath $SandboxDir)) {
    New-Item -ItemType Directory -Path $SandboxDir -Force | Out-Null
  }

  if (-not (Test-Path -LiteralPath (Join-Path $SrcDir '.git'))) {
    Write-Host 'Cloning horizon-rust/horizon into sandbox\\src-checkout...' -ForegroundColor Cyan
    git clone --depth 1 https://github.com/horizon-rust/horizon.git $SrcDir
  } else {
    Write-Host 'Fetching the latest horizon-rust/horizon main...' -ForegroundColor Cyan
    git -C $SrcDir fetch --depth 1 origin main
    if ($LASTEXITCODE -ne 0) { throw 'git fetch failed.' }
    git -C $SrcDir reset --hard FETCH_HEAD
    if ($LASTEXITCODE -ne 0) { throw 'git reset failed.' }
  }

  $LauncherDir = Join-Path $SrcDir 'launcher'
  Write-Host 'Applying portable & Microsoft-gate removal patch...' -ForegroundColor Cyan
  git -C $SrcDir checkout -- launcher tools
  git -C $SrcDir apply --check $PatchFile
  if ($LASTEXITCODE -ne 0) { throw 'The portable patch does not apply to this Horizon revision. Regenerate the ZIP from Horizon Portable Studio.' }
  git -C $SrcDir apply $PatchFile
  if ($LASTEXITCODE -ne 0) { throw 'Applying the portable patch failed.' }
  Push-Location $LauncherDir
  try {
    $env:HORIZON_MSA_CLIENT_ID = ''
    Write-Host 'Compiling release binary (this may take several minutes on first build)...' -ForegroundColor Cyan
    # An explicit target dir: a cargo config above the checkout (the portable folder's
    # short target dir) would otherwise put the exe somewhere else.
    $TargetDir = Join-Path $LauncherDir 'target'
    # Static C runtime, as Horizon's own Windows builds use: the exe then starts on a fresh
    # Windows without the Microsoft Visual C++ redistributable.
    $env:RUSTFLAGS = (@($env:RUSTFLAGS, '-C target-feature=+crt-static') | Where-Object { $_ }) -join ' '
    cargo build --release --bin horizon-launcher --target-dir $TargetDir
    if ($LASTEXITCODE -ne 0) { throw 'cargo build failed.' }
    New-Item -ItemType Directory -Path $BinDir -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $TargetDir 'release\\horizon-launcher.exe') -Destination $OutExe -Force
    Write-Host "Success! Patched portable binary written to $OutExe" -ForegroundColor Green
  } finally {
    Pop-Location
  }
} catch {
  Write-Host ''
  Write-Host "Error: $_" -ForegroundColor Red
  Read-Host 'Press Enter to close'
  exit 1
}
`);
}

function buildPrepareAssetsBat(): string {
  return toCrlf(`@echo off
setlocal
set "PORTABLE_ROOT=%~dp0"
if "%PORTABLE_ROOT:~-1%"=="\\" set "PORTABLE_ROOT=%PORTABLE_ROOT:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -File "%PORTABLE_ROOT%\\prepare-minecraft-assets.ps1" %*
if errorlevel 1 (
  echo.
  echo Asset preparation reported an issue. Review the message above.
  pause
  exit /b 1
)
endlocal
`);
}

function buildPrepareAssetsPs1(config: PortableConfig): string {
  const safeMc = config.minecraftVersion.trim() || DEFAULT_CONFIG.minecraftVersion;
  return toCrlf(`param(
  [string]$Version = '',
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PortableRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$CatalogPath = Join-Path $PortableRoot 'data\\minecraft-jars.json'

try {
  if (-not (Test-Path -LiteralPath $CatalogPath)) {
    throw "Missing asset catalog at '$CatalogPath'."
  }
  $Catalog = Get-Content -LiteralPath $CatalogPath -Raw -Encoding UTF8 | ConvertFrom-Json

  $Targets = New-Object System.Collections.Generic.List[string]
  if ($Version) {
    $Targets.Add($Version)
  } else {
    $VersionsDir = Join-Path $PortableRoot 'data\\launcher\\versions'
    if (Test-Path -LiteralPath $VersionsDir) {
      Get-ChildItem -LiteralPath $VersionsDir -Directory | ForEach-Object {
        $LockFile = Join-Path $_.FullName 'research-lock.json'
        if (Test-Path -LiteralPath $LockFile) {
          try {
            $Lock = Get-Content -LiteralPath $LockFile -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($Lock.minecraft.version -and -not $Targets.Contains([string]$Lock.minecraft.version)) {
              $Targets.Add([string]$Lock.minecraft.version)
            }
          } catch {}
        }
      }
    }
    $DefaultVer = if ($Catalog.default_version) { [string]$Catalog.default_version } else { '${safeMc}' }
    if (-not $Targets.Contains($DefaultVer)) {
      $Targets.Add($DefaultVer)
    }
  }

  $ManifestIndex = $null
  foreach ($McVer in $Targets) {
    $Entry = $Catalog.versions.$McVer
    if (-not $Entry) {
      if (-not $Quiet) { Write-Host "Version $McVer not found in data\\minecraft-jars.json, skipping." -ForegroundColor Yellow }
      continue
    }

    $OwnVerDir = Join-Path $PortableRoot "data\\launcher\\minecraft\\versions\\$McVer"
    $PortVerDir = Join-Path $PortableRoot "data\\minecraft\\versions\\$McVer"
    $ServerDir = Join-Path $PortableRoot 'data\\launcher\\server-jars'
    New-Item -ItemType Directory -Path $OwnVerDir, $PortVerDir, $ServerDir -Force | Out-Null

    $OwnClient = Join-Path $OwnVerDir "$McVer.jar"
    $PortClient = Join-Path $PortVerDir "$McVer.jar"
    if (-not (Test-Path -LiteralPath $OwnClient) -or (Get-Item -LiteralPath $OwnClient).Length -lt 1024) {
      if (-not $Quiet) { Write-Host "Fetching Minecraft $McVer client.jar into portable store..." -ForegroundColor Cyan }
      Invoke-WebRequest -Uri $Entry.client_url -OutFile $OwnClient
    }
    if (-not (Test-Path -LiteralPath $PortClient)) {
      Copy-Item -LiteralPath $OwnClient -Destination $PortClient -Force
    }

    if ($Entry.server_url) {
      $ServerJar = Join-Path $ServerDir "$McVer.jar"
      if (-not (Test-Path -LiteralPath $ServerJar) -or (Get-Item -LiteralPath $ServerJar).Length -lt 1024) {
        if (-not $Quiet) { Write-Host "Fetching Minecraft $McVer server.jar into portable store..." -ForegroundColor Cyan }
        Invoke-WebRequest -Uri $Entry.server_url -OutFile $ServerJar
      }
    }

    $OwnJson = Join-Path $OwnVerDir "$McVer.json"
    $PortJson = Join-Path $PortVerDir "$McVer.json"
    if (-not (Test-Path -LiteralPath $OwnJson)) {
      if (-not $ManifestIndex -and $Catalog.version_manifest_v2) {
        $ManifestIndex = Invoke-RestMethod -Uri $Catalog.version_manifest_v2
      }
      if ($ManifestIndex) {
        $VerMeta = $ManifestIndex.versions | Where-Object { $_.id -eq $McVer } | Select-Object -First 1
        if ($VerMeta -and $VerMeta.url) {
          if (-not $Quiet) { Write-Host "Fetching Minecraft $McVer version JSON..." -ForegroundColor Cyan }
          Invoke-WebRequest -Uri $VerMeta.url -OutFile $OwnJson
          Copy-Item -LiteralPath $OwnJson -Destination $PortJson -Force
        }
      }
    }

    # Every library the version JSON names, so the launcher never has to download the game.
    if (Test-Path -LiteralPath $OwnJson) {
      $VersionJson = Get-Content -LiteralPath $OwnJson -Raw -Encoding UTF8 | ConvertFrom-Json
      $LibraryDirs = @(
        (Join-Path $PortableRoot 'data\\launcher\\minecraft\\libraries'),
        (Join-Path $PortableRoot 'data\\minecraft\\libraries')
      )
      foreach ($LibraryDir in $LibraryDirs) {
        New-Item -ItemType Directory -Path $LibraryDir -Force | Out-Null
      }
      $Fetched = 0
      foreach ($Library in $VersionJson.libraries) {
        $Artifact = $Library.downloads.artifact
        if (-not $Artifact -or -not $Artifact.url -or -not $Artifact.path) { continue }
        $RelPath = $Artifact.path -replace '/', '\\'
        $Missing = $false
        foreach ($LibraryDir in $LibraryDirs) {
          if (-not (Test-Path -LiteralPath (Join-Path $LibraryDir $RelPath))) { $Missing = $true }
        }
        if (-not $Missing) { continue }
        $Temp = Join-Path $env:TEMP ("horizon-lib-" + [System.IO.Path]::GetFileName($RelPath))
        try {
          Invoke-WebRequest -Uri $Artifact.url -OutFile $Temp
          if ($Artifact.sha1) {
            $Hash = (Get-FileHash -LiteralPath $Temp -Algorithm SHA1).Hash.ToLowerInvariant()
            if ($Hash -ne ([string]$Artifact.sha1).ToLowerInvariant()) {
              throw "SHA-1 mismatch for $($Artifact.path)"
            }
          }
          foreach ($LibraryDir in $LibraryDirs) {
            $Dest = Join-Path $LibraryDir $RelPath
            New-Item -ItemType Directory -Path (Split-Path -Parent $Dest) -Force | Out-Null
            Copy-Item -LiteralPath $Temp -Destination $Dest -Force
          }
          $Fetched++
        } catch {
          if (-not $Quiet) { Write-Host "Library skipped: $($Artifact.path): $_" -ForegroundColor Yellow }
        } finally {
          Remove-Item -LiteralPath $Temp -Force -ErrorAction SilentlyContinue
        }
      }
      if (-not $Quiet) { Write-Host "Minecraft $McVer libraries ready ($Fetched fetched)." -ForegroundColor Green }

      # The asset index and its objects: textures, language files and sounds the game reads.
      $AssetIndex = $VersionJson.assetIndex
      if ($AssetIndex -and $AssetIndex.url -and $AssetIndex.id) {
        $AssetRoot = Join-Path $PortableRoot 'data\\minecraft\\assets'
        $IndexDir = Join-Path $AssetRoot 'indexes'
        New-Item -ItemType Directory -Path $IndexDir -Force | Out-Null
        $IndexFile = Join-Path $IndexDir "$($AssetIndex.id).json"
        if (-not (Test-Path -LiteralPath $IndexFile)) {
          if (-not $Quiet) { Write-Host "Fetching Minecraft $McVer asset index..." -ForegroundColor Cyan }
          Invoke-WebRequest -Uri $AssetIndex.url -OutFile $IndexFile
        }
        $OwnIndexDir = Join-Path $PortableRoot 'data\\launcher\\minecraft\\assets\\indexes'
        New-Item -ItemType Directory -Path $OwnIndexDir -Force | Out-Null
        Copy-Item -LiteralPath $IndexFile -Destination (Join-Path $OwnIndexDir "$($AssetIndex.id).json") -Force

        $Index = Get-Content -LiteralPath $IndexFile -Raw -Encoding UTF8 | ConvertFrom-Json
        $ObjectsDir = Join-Path $AssetRoot 'objects'
        $Queue = [System.Collections.Generic.Queue[object]]::new()
        foreach ($Object in $Index.objects.PSObject.Properties) {
          $Hash = $Object.Value.hash
          $Dest = Join-Path (Join-Path $ObjectsDir $Hash.Substring(0, 2)) $Hash
          if (-not (Test-Path -LiteralPath $Dest)) {
            $Queue.Enqueue([pscustomobject]@{ Hash = $Hash; Dest = $Dest })
          }
        }
        $Pending = $Queue.Count
        if ($Pending -gt 0 -and -not $Quiet) { Write-Host "Fetching $Pending Minecraft asset files..." -ForegroundColor Cyan }
        Add-Type -AssemblyName System.Net.Http
        $Client = New-Object System.Net.Http.HttpClient
        $Done = 0
        $Skipped = 0
        while ($Queue.Count -gt 0) {
          $Batch = @()
          while ($Batch.Count -lt 16 -and $Queue.Count -gt 0) { $Batch += $Queue.Dequeue() }
          $Tasks = foreach ($Item in $Batch) {
            $Url = "https://resources.download.minecraft.net/$($Item.Hash.Substring(0, 2))/$($Item.Hash)"
            [pscustomobject]@{ Item = $Item; Task = $Client.GetByteArrayAsync($Url) }
          }
          foreach ($Entry in $Tasks) {
            try {
              $Bytes = $Entry.Task.GetAwaiter().GetResult()
              New-Item -ItemType Directory -Path (Split-Path -Parent $Entry.Item.Dest) -Force | Out-Null
              [System.IO.File]::WriteAllBytes($Entry.Item.Dest, $Bytes)
              $Done++
            } catch {
              # The CDN no longer serves some objects the index lists: keep the rest.
              $Skipped++
              if (-not $Quiet) { Write-Host "Asset skipped: $($Entry.Item.Hash): $_" -ForegroundColor Yellow }
            }
          }
          if (-not $Quiet -and $Done % 256 -lt 16) { Write-Host "Assets: $Done of $Pending..." -ForegroundColor Cyan }
        }
        if (-not $Quiet) { Write-Host "Minecraft $McVer assets ready ($Done files, $Skipped skipped)." -ForegroundColor Green }
      }
    }
  }

  if (-not $Quiet) {
    Write-Host 'Portable Minecraft assets are ready.' -ForegroundColor Green
    Read-Host 'Press Enter to close'
  }
} catch {
  if ($Quiet) {
    Write-Warning "Offline or unreachable while pre-staging assets: $_"
  } else {
    Write-Host "Error preparing Minecraft assets: $_" -ForegroundColor Red
    Read-Host 'Press Enter to close'
    exit 1
  }
}
`);
}

function buildPrepareAssetsSh(config: PortableConfig): string {
  const safeMc = config.minecraftVersion.trim() || DEFAULT_CONFIG.minecraftVersion;
  return `#!/usr/bin/env sh
set -eu

PORTABLE_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
CATALOG="$PORTABLE_ROOT/data/minecraft-jars.json"
QUIET="\${1:-}"

[ -f "$CATALOG" ] || { echo "Missing $CATALOG" >&2; exit 1; }

fetch_url() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$2" "$1"
  else
    return 1
  fi
}

if command -v python3 >/dev/null 2>&1; then
  python3 - "$PORTABLE_ROOT" "${safeMc}" "$QUIET" <<'PY' || true
import json, os, sys, urllib.request, glob, shutil, concurrent.futures

root, default_ver, quiet = sys.argv[1], sys.argv[2], sys.argv[3]
with open(os.path.join(root, "data", "minecraft-jars.json"), "r", encoding="utf-8") as f:
    catalog = json.load(f)

targets = []
for lock_path in glob.glob(os.path.join(root, "data", "launcher", "versions", "*", "research-lock.json")):
    try:
        with open(lock_path, "r", encoding="utf-8") as lf:
            v = json.load(lf).get("minecraft", {}).get("version")
            if v and v not in targets:
                targets.append(v)
    except Exception:
        pass
if default_ver not in targets:
    targets.append(default_ver)

manifest_index = None
for ver in targets:
    entry = catalog.get("versions", {}).get(ver)
    if not entry:
        continue
    own_dir = os.path.join(root, "data", "launcher", "minecraft", "versions", ver)
    port_dir = os.path.join(root, "data", "minecraft", "versions", ver)
    srv_dir = os.path.join(root, "data", "launcher", "server-jars")
    os.makedirs(own_dir, exist_ok=True)
    os.makedirs(port_dir, exist_ok=True)
    os.makedirs(srv_dir, exist_ok=True)

    own_client = os.path.join(own_dir, f"{ver}.jar")
    port_client = os.path.join(port_dir, f"{ver}.jar")
    if not os.path.isfile(own_client) or os.path.getsize(own_client) < 1024:
        if quiet != "--quiet":
            print(f"Fetching Minecraft {ver} client.jar...")
        urllib.request.urlretrieve(entry["client_url"], own_client)
    if not os.path.isfile(port_client):
        with open(own_client, "rb") as s, open(port_client, "wb") as d:
            d.write(s.read())

    if entry.get("server_url"):
        srv_jar = os.path.join(srv_dir, f"{ver}.jar")
        if not os.path.isfile(srv_jar) or os.path.getsize(srv_jar) < 1024:
            if quiet != "--quiet":
                print(f"Fetching Minecraft {ver} server.jar...")
            urllib.request.urlretrieve(entry["server_url"], srv_jar)

    own_json = os.path.join(own_dir, f"{ver}.json")
    port_json = os.path.join(port_dir, f"{ver}.json")
    if not os.path.isfile(own_json):
        if manifest_index is None:
            with urllib.request.urlopen(catalog["version_manifest_v2"], timeout=15) as r:
                manifest_index = json.loads(r.read().decode("utf-8"))
        for item in manifest_index.get("versions", []):
            if item.get("id") == ver and item.get("url"):
                if quiet != "--quiet":
                    print(f"Fetching Minecraft {ver} version JSON...")
                urllib.request.urlretrieve(item["url"], own_json)
                with open(own_json, "rb") as s, open(port_json, "wb") as d:
                    d.write(s.read())
                break

    # Every library the version JSON names, so the launcher never has to download the game.
    if os.path.isfile(own_json):
        with open(own_json, "r", encoding="utf-8") as jf:
            version_json = json.load(jf)
        lib_dirs = [
            os.path.join(root, "data", "launcher", "minecraft", "libraries"),
            os.path.join(root, "data", "minecraft", "libraries"),
        ]
        for d in lib_dirs:
            os.makedirs(d, exist_ok=True)
        fetched = 0
        for lib in version_json.get("libraries", []):
            artifact = (lib.get("downloads") or {}).get("artifact") or {}
            url, rel = artifact.get("url"), artifact.get("path")
            if not url or not rel:
                continue
            if all(os.path.isfile(os.path.join(d, rel)) for d in lib_dirs):
                continue
            try:
                primary = os.path.join(lib_dirs[0], rel)
                if not os.path.isfile(primary):
                    os.makedirs(os.path.dirname(primary), exist_ok=True)
                    urllib.request.urlretrieve(url, primary)
                for d in lib_dirs[1:]:
                    dest = os.path.join(d, rel)
                    if not os.path.isfile(dest):
                        os.makedirs(os.path.dirname(dest), exist_ok=True)
                        shutil.copyfile(primary, dest)
                fetched += 1
            except Exception as e:
                print(f"Library skipped: {rel}: {e}", file=sys.stderr)
        if quiet != "--quiet":
            print(f"Minecraft {ver} libraries ready ({fetched} fetched).")

        # The asset index and its objects: textures, language files and sounds the game reads.
        asset_index = version_json.get("assetIndex") or {}
        if asset_index.get("url") and asset_index.get("id"):
            root_assets = os.path.join(root, "data", "minecraft", "assets")
            index_path = os.path.join(root_assets, "indexes", f"{asset_index['id']}.json")
            os.makedirs(os.path.dirname(index_path), exist_ok=True)
            if not os.path.isfile(index_path):
                if quiet != "--quiet":
                    print(f"Fetching Minecraft {ver} asset index...")
                urllib.request.urlretrieve(asset_index["url"], index_path)
            own_index = os.path.join(root, "data", "launcher", "minecraft", "assets", "indexes")
            os.makedirs(own_index, exist_ok=True)
            shutil.copyfile(index_path, os.path.join(own_index, f"{asset_index['id']}.json"))
            with open(index_path, "r", encoding="utf-8") as idx:
                index_json = json.load(idx)
            objects_dir = os.path.join(root_assets, "objects")
            todo = []
            for obj in index_json.get("objects", {}).values():
                h = obj.get("hash")
                if not h:
                    continue
                dest = os.path.join(objects_dir, h[:2], h)
                if not os.path.isfile(dest):
                    todo.append((h, dest))
            def fetch_asset(item):
                h, dest = item
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                urllib.request.urlretrieve(f"https://resources.download.minecraft.net/{h[:2]}/{h}", dest)
            if todo:
                if quiet != "--quiet":
                    print(f"Fetching {len(todo)} Minecraft asset files...")
                with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                    list(pool.map(fetch_asset, todo))
PY
else
  # Minimal POSIX fallback without python3 using default version URLs from catalog
  CLIENT_URL="$(grep -A4 "\\"${safeMc}\\":" "$CATALOG" | grep '"client_url"' | head -n1 | sed 's/.*"client_url":[[:space:]]*"\\([^"]*\\)".*/\\1/' || true)"
  if [ -n "$CLIENT_URL" ]; then
    mkdir -p "$PORTABLE_ROOT/data/launcher/minecraft/versions/${safeMc}" "$PORTABLE_ROOT/data/minecraft/versions/${safeMc}"
    [ -f "$PORTABLE_ROOT/data/launcher/minecraft/versions/${safeMc}/${safeMc}.jar" ] || fetch_url "$CLIENT_URL" "$PORTABLE_ROOT/data/launcher/minecraft/versions/${safeMc}/${safeMc}.jar" || true
  fi
fi
`;
}

function buildPosixShell(config: PortableConfig): string {
  const safeMc = config.minecraftVersion.trim() || DEFAULT_CONFIG.minecraftVersion;
  const { selected } = normalizeOfflineAccounts(config);
  return `#!/usr/bin/env sh
set -eu

PORTABLE_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"

mkdir -p \\
  "$PORTABLE_ROOT/bin" \\
  "$PORTABLE_ROOT/data/launcher/profiles" \\
  "$PORTABLE_ROOT/data/launcher/minecraft/versions" \\
  "$PORTABLE_ROOT/data/launcher/minecraft/assets" \\
  "$PORTABLE_ROOT/data/launcher/minecraft/libraries" \\
  "$PORTABLE_ROOT/data/launcher/java" \\
  "$PORTABLE_ROOT/data/launcher/server-jars" \\
  "$PORTABLE_ROOT/data/launcher/logs" \\
  "$PORTABLE_ROOT/data/launcher/crash-reports" \\
  "$PORTABLE_ROOT/data/launcher/cache" \\
  "$PORTABLE_ROOT/data/minecraft/versions" \\
  "$PORTABLE_ROOT/data/game/saves" \\
  "$PORTABLE_ROOT/data/game/logs" \\
  "$PORTABLE_ROOT/data/game/crash-reports" \\
  "$PORTABLE_ROOT/data/build" \\
  "$PORTABLE_ROOT/data/cache" \\
  "$PORTABLE_ROOT/data/root-leases"
${config.sandboxHostEnv ? `mkdir -p \\
  "$PORTABLE_ROOT/sandbox/home" \\
  "$PORTABLE_ROOT/sandbox/xdg-data" \\
  "$PORTABLE_ROOT/sandbox/xdg-config" \\
  "$PORTABLE_ROOT/sandbox/xdg-state" \\
  "$PORTABLE_ROOT/sandbox/xdg-cache" \\
  "$PORTABLE_ROOT/sandbox/tmp"` : ''}

cat > "$PORTABLE_ROOT/data/location.json" <<EOF
{
  "version": 1,
  "roots": {
    "launcher": "$PORTABLE_ROOT/data/launcher",
    "game": "$PORTABLE_ROOT/data/game",
    "build": "$PORTABLE_ROOT/data/build"
  }
}
EOF

export HORIZON_PORTABLE_ROOT="$PORTABLE_ROOT"
export HORIZON_LAUNCHER_HOME="$PORTABLE_ROOT/data/launcher"
export HORIZON_HOME="$PORTABLE_ROOT/data/game"
export HORIZON_LAUNCHER_LOCATION_FILE="$PORTABLE_ROOT/data/location.json"
# The real Minecraft folder, kept before HOME is sandboxed: Horizon links libraries
# and assets from it instead of looking in an almost-empty portable folder.
HOST_MINECRAFT="\${HORIZON_HOST_MINECRAFT:-$HOME/.minecraft}"
export HORIZON_OFFLINE_PLAYER="${selected.name}"
# The game reads its offline identity from this file: keep it on the selected profile.
if [ -n "$HORIZON_OFFLINE_PLAYER" ]; then
  mkdir -p "$PORTABLE_ROOT/data/game"
  printf 'name:%s\\n' "$HORIZON_OFFLINE_PLAYER" > "$PORTABLE_ROOT/data/game/horizon-player.txt"
fi

${config.sandboxHostEnv ? `export HOME="$PORTABLE_ROOT/sandbox/home"
export XDG_DATA_HOME="$PORTABLE_ROOT/sandbox/xdg-data"
export XDG_CONFIG_HOME="$PORTABLE_ROOT/sandbox/xdg-config"
export XDG_STATE_HOME="$PORTABLE_ROOT/sandbox/xdg-state"
export XDG_CACHE_HOME="$PORTABLE_ROOT/sandbox/xdg-cache"
export TMPDIR="$PORTABLE_ROOT/sandbox/tmp"` : ''}

if [ -d "$HOST_MINECRAFT" ]; then
  export HORIZON_MINECRAFT_DIR="$HOST_MINECRAFT"
else
  export HORIZON_MINECRAFT_DIR="$PORTABLE_ROOT/data/minecraft"
fi

${config.disableKeychain ? 'export HORIZON_NO_KEYCHAIN=1' : '# Keychain left enabled'}
${config.disableSelfUpdate ? 'export HORIZON_LAUNCHER_NO_SELF_UPDATE=1' : '# Self-update left enabled'}
${config.disableTelemetry ? 'export HORIZON_TELEMETRY_URL=off' : '# Telemetry left enabled'}
${config.disableMicrosoftOAuth ? 'export HORIZON_MSA_CLIENT_ID=""' : '# MSA Client ID left enabled'}
${config.removeOwnerGate ? 'export HORIZON_OFFLINE_BYPASS=1' : '# Owner gate left enabled'}
${config.autoPrepareOnInstall ? `export HORIZON_AUTO_PREPARE=1
if [ ! -f "$PORTABLE_ROOT/data/launcher/minecraft/versions/${safeMc}/${safeMc}.jar" ] && [ -x "$PORTABLE_ROOT/prepare-minecraft-assets.sh" ]; then
  "$PORTABLE_ROOT/prepare-minecraft-assets.sh" --quiet || true
fi` : '# Auto-prepare on Install left disabled'}

# Clean any stale locks from previous crashed processes
rm -f "$PORTABLE_ROOT/data/migration.lock" "$PORTABLE_ROOT/data/location.lock" "$PORTABLE_ROOT/data/root-leases/gate.lock" 2>/dev/null || true

LAUNCHER_BIN="$PORTABLE_ROOT/bin/horizon-launcher"
if [ ! -x "$LAUNCHER_BIN" ] && [ -x "$PORTABLE_ROOT/horizon-launcher" ]; then
  LAUNCHER_BIN="$PORTABLE_ROOT/horizon-launcher"
fi

if [ ! -x "$LAUNCHER_BIN" ]; then
  printf '%s\\n' "Horizon binary not found at $PORTABLE_ROOT/bin/horizon-launcher."
  printf '%s\\n' "Run ./build-portable-binary.sh to compile the patched offline binary."
  exit 1
fi

cd "$PORTABLE_ROOT"
exec "$LAUNCHER_BIN" "$@"
`;
}

function buildCompileSh(): string {
  return `#!/usr/bin/env sh
set -eu

PORTABLE_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
SRC_DIR="$PORTABLE_ROOT/sandbox/src-checkout"
PATCH_FILE="$PORTABLE_ROOT/patches/horizon-portable-offline.patch"
BIN_DIR="$PORTABLE_ROOT/bin"

command -v git >/dev/null 2>&1 || { echo "git is required." >&2; exit 1; }
if ! command -v cargo >/dev/null 2>&1; then
  echo "Rust was not found: the patched launcher cannot be compiled without it." >&2
  echo "Install Rust from https://rustup.rs and re-run build-portable-binary.sh." >&2
  printf 'Try to install Rust now with rustup? [y/N] '
  read answer
  case "$answer" in
    y|Y|yes|YES)
      curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
      . "$HOME/.cargo/env"
      ;;
    *)
      exit 1
      ;;
  esac
fi
command -v cargo >/dev/null 2>&1 || { echo "cargo still not found; open a new shell and retry." >&2; exit 1; }

mkdir -p "$PORTABLE_ROOT/sandbox"
if [ ! -d "$SRC_DIR/.git" ]; then
  git clone --depth 1 https://github.com/horizon-rust/horizon.git "$SRC_DIR"
else
  git -C "$SRC_DIR" fetch --depth 1 origin main
  git -C "$SRC_DIR" reset --hard FETCH_HEAD
fi

cd "$SRC_DIR"
git checkout -- launcher tools
git apply --check "$PATCH_FILE" || { echo "The portable patch does not apply to this Horizon revision. Regenerate the ZIP from Horizon Portable Studio." >&2; exit 1; }
git apply "$PATCH_FILE"

export HORIZON_MSA_CLIENT_ID=""
cd "$SRC_DIR/launcher"
cargo build --release --bin horizon-launcher --target-dir "$SRC_DIR/launcher/target"

mkdir -p "$BIN_DIR"
cp "$SRC_DIR/launcher/target/release/horizon-launcher" "$BIN_DIR/horizon-launcher"
chmod +x "$BIN_DIR/horizon-launcher"
printf '%s\\n' "Patched portable binary written to $BIN_DIR/horizon-launcher"
`;
}

export function generatePortableFiles(
  config: PortableConfig,
  jarCatalog: MinecraftJarEntry[] = POPULAR_MINECRAFT_JARS,
): PortableFileEntry[] {
  const root = config.folderName.trim() || DEFAULT_CONFIG.folderName;
  const mcVersion = config.minecraftVersion.trim() || DEFAULT_CONFIG.minecraftVersion;
  const { accounts, selected } = normalizeOfflineAccounts(config);
  const username = selected.name;
  const undashedUuid = selected.uuid;

  const locationJson =
    JSON.stringify(
      {
        version: 1,
        roots: {
          launcher: './data/launcher',
          game: './data/game',
          build: './data/build',
        },
      },
      null,
      2,
    ) + '\n';

  const accountsJson =
    JSON.stringify(
      {
        accounts: config.removeOwnerGate
          ? accounts.map((acc) => ({
              uuid: acc.uuid,
              name: acc.name,
              kind: 'offline',
            }))
          : [],
        selected: config.removeOwnerGate ? selected.uuid || null : null,
      },
      null,
      2,
    ) + '\n';

  const settingsJson =
    JSON.stringify(
      {
        language: 'en',
        desktop_entry: !config.blockRegistryAndShortcuts,
        skip_opening: true,
        ping_notice_seen: true,
        ping_off: config.disableTelemetry,
        owner_notice_seen: true,
      },
      null,
      2,
    ) + '\n';

  const portableToml = `# Horizon Launcher Portable & Offline Manifest
# Keep this file in the root of your unzipped folder.

[portable]
enabled = true
target_distribution = "Horizon-Offline-Windows-x64-Portable.zip"
target_executable = "Horizon-Offline.exe"
zero_host_footprint = ${config.sandboxHostEnv}
launcher_home = "./data/launcher"
game_home = "./data/game"
build_home = "./data/build"
profiles_dir = "./data/launcher/profiles"
versions_dir = "./data/launcher/minecraft/versions"
assets_dir = "./data/launcher/minecraft/assets"
libraries_dir = "./data/launcher/minecraft/libraries"
java_dir = "./data/launcher/java"
saves_dir = "./data/game/saves"
logs_dir = "./data/launcher/logs"
crash_reports_dir = "./data/launcher/crash-reports"
cache_dir = "./data/cache"
location_file = "./data/location.json"
sandbox_dir = "./sandbox"

[offline]
remove_microsoft_owner_gate = ${config.removeOwnerGate}
disable_microsoft_oauth = ${config.disableMicrosoftOAuth}
disable_os_keychain = ${config.disableKeychain}
disable_self_update = ${config.disableSelfUpdate}
disable_telemetry = ${config.disableTelemetry}
block_registry_and_shortcuts = ${config.blockRegistryAndShortcuts}
auto_prepare_on_install = ${config.autoPrepareOnInstall}
default_profile = "${username}"
default_uuid = "${undashedUuid}"
profile_count = ${accounts.length}

[minecraft]
target_version = "${mcVersion}"
prebundle_jars = ${config.bundleMinecraftJars}
asset_catalog = "./data/minecraft-jars.json"

[runtime]
memory_mb = ${Math.round(config.memoryMb)}
graphics_api = "${config.graphicsApi}"
`;

  const readmeTxt = toCrlf(`Horizon Launcher - Portable & Offline USB Bundle
================================================
Target Distribution: Horizon-Offline-Windows-x64-Portable.zip -> Horizon-Offline.exe

Zero Host Footprint Guarantee:
- All files in this archive live strictly inside "${root}/".
- Extracting this ZIP creates zero loose root files and writes zero files outside this folder.
- Accommodates accounts/profiles, configuration, game versions, assets, libraries, Java runtimes,
  worlds/saves, logs, crash reports, cache, and sandboxed temp files strictly inside "${root}/data"
  and "${root}/sandbox".
- Launch scripts write absolute paths for the current drive into "${root}/data/location.json"
  and bind HORIZON_LAUNCHER_HOME, HORIZON_HOME, HORIZON_MINECRAFT_DIR, APPDATA, LOCALAPPDATA, HOME,
  XDG_* and TEMP strictly inside "${root}/data" and "${root}/sandbox".

Offline Identities (No Fake Microsoft Secrets):
- Local accounts in "${root}/data/launcher/accounts.json" carry "kind": "offline" and deterministic
  RFC-4122 v3 UUIDs ("OfflinePlayer:<name>").
- Online-mode multiplayer and Microsoft/Mojang skin or cape services continue to require a real
  Microsoft account; local profiles launch singleplayer and compatible offline-mode servers cleanly.

Auto-Prepare on Install & Play:
- Patched binaries automatically start Prepare right after clicking Install, and allow resource
  preparation for local profiles using ./data/launcher/minecraft and ./data/minecraft.
- Run "Prepare-Minecraft-Assets.bat" (or ./prepare-minecraft-assets.sh) anytime to pre-fetch
  client.jar, server.jar, and version JSON for "${mcVersion}" or any installed Horizon build's
  research-lock.json directly from ./data/minecraft-jars.json.

Quick Start (Windows):
1. Extract "${root}.zip" to your USB drive or folder.
2. Place Horizon-Offline.exe (or double-click "Build-Portable-Binary.bat" once with git + Rust
   to compile the patched offline binary into bin\\horizon-launcher.exe / Horizon-Offline.exe).
3. Double-click "Launch-Horizon-Portable.bat" to auto-stage Minecraft jars and launch Horizon.

Quick Start (Linux / macOS):
1. Extract "${root}.zip".
2. Run ./build-portable-binary.sh (requires git + cargo) to build the patched binary into bin/.
3. Run ./launch-horizon-portable.sh.
`);

  const files: PortableFileEntry[] = [
    {
      path: `${root}/portable.toml`,
      content: portableToml,
      category: 'config',
      description: 'Portable root marker, offline sandbox manifest, directory layout, and auto-prepare settings.',
    },
    {
      path: `${root}/.cargo/config.toml`,
      content: `# Cargo reads this from the launch folder: a short target dir keeps build-script
# paths of native tools (horizon-mixins) under Windows' 260-character limit.
# The launcher scrubs CARGO_TARGET_DIR from its environment, but not this file.
[build]
target-dir = "data/tmp/cargo-target"
`,
      category: 'config',
      description: 'Short cargo target dir so native tool builds stay under Windows path limits.',
    },
    {
      path: `${root}/README-PORTABLE.txt`,
      content: readmeTxt,
      category: 'config',
      description: 'USB deployment, portable layout, and offline startup guide.',
    },
    {
      path: `${root}/data/location.json`,
      content: locationJson,
      category: 'config',
      description: 'Root pointers (automatically resolved to current drive path at launch).',
    },
    {
      path: `${root}/data/minecraft-jars.json`,
      content: buildMinecraftJarsManifestJson(jarCatalog, mcVersion),
      category: 'config',
      description: 'Allowlisted Mojang client.jar & server.jar download catalog used to stage game assets.',
    },
    {
      path: `${root}/data/launcher/accounts.json`,
      content: accountsJson,
      category: 'config',
      description: 'Persistent local offline identities ("kind": "offline") using deterministic undashed v3 UUIDs.',
    },
    {
      path: `${root}/data/launcher/settings.json`,
      content: settingsJson,
      category: 'config',
      description: 'Horizon Settings schema disabling desktop entries, telemetry ping, and owner notice.',
    },
    {
      path: `${root}/data/game/horizon-graphics.txt`,
      content: `graphicsApi:${config.graphicsApi}\n`,
      category: 'config',
      description: 'Pre-selected renderer backend to avoid offline startup fallback prompts.',
    },
    {
      path: `${root}/data/game/options.txt`,
      content: 'lang:en_us\nskipMultiplayerWarning:true\n',
      category: 'config',
      description: 'Baseline offline game options inside portable game home.',
    },
    {
      path: `${root}/data/launcher/profiles/.portable-keep`,
      content: 'Stores portable instance profiles inside ./data/launcher/profiles.\n',
      category: 'sandbox',
      description: 'Portable profiles folder inside launcher root.',
    },
    {
      path: `${root}/data/launcher/java/.portable-keep`,
      content: 'Stores portable Java runtimes inside ./data/launcher/java.\n',
      category: 'sandbox',
      description: 'Portable Java runtimes folder inside launcher root.',
    },
    {
      path: `${root}/data/launcher/crash-reports/.portable-keep`,
      content: 'Stores launcher crash reports inside ./data/launcher/crash-reports.\n',
      category: 'sandbox',
      description: 'Portable crash reports folder inside launcher root.',
    },
    {
      path: `${root}/data/game/saves/.portable-keep`,
      content: 'Stores offline worlds and saves inside ./data/game/saves.\n',
      category: 'sandbox',
      description: 'Portable game saves/worlds folder inside game home.',
    },
    {
      path: `${root}/data/cache/.portable-keep`,
      content: 'Stores portable launcher cache and temp staging inside ./data/cache.\n',
      category: 'sandbox',
      description: 'Portable cache directory inside data root.',
    },
    {
      path: `${root}/data/build/.portable-keep`,
      content: 'Keeps portable build cache inside the unzipped folder.\n',
      category: 'sandbox',
      description: 'Build directory placeholder inside portable root.',
    },
    {
      path: `${root}/data/root-leases/.portable-keep`,
      content: 'Keeps root-leases inside the unzipped folder instead of %LOCALAPPDATA%.\n',
      category: 'sandbox',
      description: 'Confines Horizon root_leases locks inside portable folder.',
    },
    {
      path: `${root}/sandbox/.portable-keep`,
      content: 'Isolated host-env sandbox (APPDATA, LOCALAPPDATA, HOME, XDG_*, TEMP).\n',
      category: 'sandbox',
      description: 'Confines redirected OS environment paths inside portable folder.',
    },
    {
      path: `${root}/bin/PLACE_BINARY_HERE.txt`,
      content: toCrlf(
        `Place Horizon-Offline.exe / horizon-launcher.exe (Windows) or horizon-launcher (Linux/macOS)\nin this folder (or Horizon-Offline.exe in the parent root folder),\nor double-click Build-Portable-Binary.bat / Launch-Horizon-Portable.bat.\n`,
      ),
      category: 'launcher',
      description: 'Target directory for Horizon-Offline.exe / horizon-launcher.exe.',
    },
    {
      path: `${root}/patches/horizon-portable-offline.patch`,
      content: buildRustPatch(config),
      category: 'patch',
      description: 'Verified unified git diff against horizon-rust/horizon removing Microsoft gates, auto-preparing on Install, and keeping all files local.',
    },
  ];

  const includeWindows = config.targetPlatform === 'all' || config.targetPlatform === 'windows-x64';
  const includePosix =
    config.targetPlatform === 'all' ||
    config.targetPlatform === 'linux-x64' ||
    config.targetPlatform === 'macos-universal';

  if (includeWindows) {
    files.push(
      {
        path: `${root}/Launch-Horizon-Portable.bat`,
        content: buildWindowsBatch(config),
        category: 'launcher',
        description: 'Windows USB launcher (CRLF) that pre-stages Minecraft jars, updates drive paths, and launches Horizon.',
      },
      {
        path: `${root}/Launch-Horizon-Portable.ps1`,
        content: buildWindowsPs1(config),
        category: 'launcher',
        description: 'PowerShell USB launcher wrapper (CRLF) with auto-asset staging and isolated env.',
      },
      {
        path: `${root}/Prepare-Minecraft-Assets.bat`,
        content: buildPrepareAssetsBat(),
        category: 'launcher',
        description: 'Windows wrapper that grabs client.jar, server.jar, and version JSON for installed builds or target version.',
      },
      {
        path: `${root}/prepare-minecraft-assets.ps1`,
        content: buildPrepareAssetsPs1(config),
        category: 'launcher',
        description: 'Fetches Mojang client/server jars, version JSON and every launcher library from data/minecraft-jars.json into the Horizon portable store.',
      },
      {
        path: `${root}/Port-HNMod-To-HMod.bat`,
        content: buildPortHNModBat(),
        category: 'builder',
        description: 'Windows wrapper for porting legacy .hnmod mods to the current Horizon .hmod package format.',
      },
      {
        path: `${root}/port-hnmod-to-hmod.ps1`,
        content: buildPortHNModPs1(),
        category: 'builder',
        description: 'PowerShell script converting legacy .hnmod packages to .hmod for current Horizon releases.',
      },
      {
        path: `${root}/Reset-And-Clean-Locks.bat`,
        content: buildResetLocksBat(),
        category: 'launcher',
        description: 'Double-clickable script that closes any hanging horizon background processes and clears stale locks.',
      },
      {
        path: `${root}/reset-and-clean-locks.ps1`,
        content: buildResetLocksPs1(),
        category: 'launcher',
        description: 'PowerShell script that closes stuck background processes and clears stale locks.',
      },
      {
        path: `${root}/Build-Portable-Binary.bat`,
        content: buildBuildBatch(),
        category: 'builder',
        description: 'Double-clickable Windows wrapper that bypasses PS ExecutionPolicy to build the patched binary.',
      },
      {
        path: `${root}/build-portable-binary.ps1`,
        content: buildCompilePs1(),
        category: 'builder',
        description: 'Clones the upstream Horizon repository, applies the verified launcher patch, and compiles bin/horizon-launcher.exe.',
      },
    );
  }

  if (includePosix) {
    files.push(
      {
        path: `${root}/launch-horizon-portable.sh`,
        content: buildPosixShell(config),
        executable: true,
        category: 'launcher',
        description: 'POSIX shell launcher confining HOME, XDG_*, and Horizon roots inside the folder.',
      },
      {
        path: `${root}/reset-and-clean-locks.sh`,
        content: buildResetLocksSh(),
        executable: true,
        category: 'launcher',
        description: 'POSIX script that closes stuck background processes and clears stale locks.',
      },
      {
        path: `${root}/prepare-minecraft-assets.sh`,
        content: buildPrepareAssetsSh(config),
        executable: true,
        category: 'launcher',
        description: 'POSIX script fetching needed client.jar, server.jar, version JSON and launcher libraries from data/minecraft-jars.json.',
      },
      {
        path: `${root}/port-hnmod-to-hmod.sh`,
        content: buildPortHNModSh(),
        executable: true,
        category: 'builder',
        description: 'POSIX script porting legacy .hnmod mods to the current Horizon .hmod package format.',
      },
      {
        path: `${root}/build-portable-binary.sh`,
        content: buildCompileSh(),
        executable: true,
        category: 'builder',
        description: 'Clones the upstream Horizon repository, applies the verified launcher patch, and builds bin/horizon-launcher.',
      },
    );
  }

  return files;
}

function buildPortHNModBat(): string {
  return toCrlf(`@echo off
setlocal
set "PORTABLE_ROOT=%~dp0"
if "%PORTABLE_ROOT:~-1%"=="\\" set "PORTABLE_ROOT=%PORTABLE_ROOT:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -File "%PORTABLE_ROOT%\\port-hnmod-to-hmod.ps1" %*
if errorlevel 1 (
  echo.
  echo Mod porting reported an issue. Review above.
  pause
  exit /b 1
)
endlocal
`);
}

function buildPortHNModPs1(): string {
  return toCrlf(`param(
  [string]$Path = '.'
)
$ErrorActionPreference = 'Stop'
$PortableRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Scanning for legacy .hnmod mods to port to .hmod..." -ForegroundColor Cyan
$Files = Get-ChildItem -LiteralPath $PortableRoot -Filter "*.hnmod" -Recurse -File
foreach ($file in $Files) {
  $newPath = [System.IO.Path]::ChangeExtension($file.FullName, ".hmod")
  if ($file.FullName -ne $newPath) {
    Copy-Item -LiteralPath $file.FullName -Destination $newPath -Force
    Write-Host "Ported $($file.Name) -> $(Split-Path $newPath -Leaf)" -ForegroundColor Green
  }
}
Write-Host "Mod porting complete! Ready for Horizon." -ForegroundColor Green
Read-Host 'Press Enter to close'
`);
}

function buildPortHNModSh(): string {
  return `#!/usr/bin/env sh
set -eu
PORTABLE_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
echo "Scanning for legacy .hnmod mods to port to .hmod..."
find "$PORTABLE_ROOT" -name "*.hnmod" | while read -r f; do
  dest="\${f%.hnmod}.hmod"
  cp "$f" "$dest"
  echo "Ported $f -> $dest"
done
echo "Mod porting complete!"
`;
}

function buildResetLocksBat(): string {
  return toCrlf(`@echo off
setlocal
set "PORTABLE_ROOT=%~dp0"
if "%PORTABLE_ROOT:~-1%"=="\\" set "PORTABLE_ROOT=%PORTABLE_ROOT:~0,-1%"

echo ====================================================================
echo  Horizon Portable - Reset Locks & Terminate Stuck Processes
echo ====================================================================
echo.
echo Terminating any hanging Horizon-Offline, horizon-launcher or horizon processes...
taskkill /F /IM Horizon-Offline.exe /T >NUL 2>&1
taskkill /F /IM horizon-launcher.exe /T >NUL 2>&1
taskkill /F /IM horizon.exe /T >NUL 2>&1
taskkill /F /IM javaw.exe /T >NUL 2>&1

echo Clearing stale lock files...
del /F /Q "%PORTABLE_ROOT%\\data\\migration.lock" >NUL 2>&1
del /F /Q "%PORTABLE_ROOT%\\data\\location.lock" >NUL 2>&1
del /F /Q "%PORTABLE_ROOT%\\data\\root-leases\\gate.lock" >NUL 2>&1
for /d %%d in ("%PORTABLE_ROOT%\\data\\root-leases\\claim-*") do (
  del /F /Q "%%d\\owner.lock" >NUL 2>&1
)

echo.
echo Reset complete! Any stuck locks were removed.
echo You can now double-click Launch-Horizon-Portable.bat to start fresh.
echo.
pause
`);
}

function buildResetLocksPs1(): string {
  return toCrlf(`$ErrorActionPreference = 'SilentlyContinue'
$PortableRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Closing any stuck background horizon processes..." -ForegroundColor Cyan
Stop-Process -Name "Horizon-Offline", "horizon-launcher", "horizon", "javaw" -Force -ErrorAction SilentlyContinue

Write-Host "Clearing stale lock files..." -ForegroundColor Cyan
Remove-Item -Path (Join-Path $PortableRoot "data\\migration.lock") -Force -ErrorAction SilentlyContinue
Remove-Item -Path (Join-Path $PortableRoot "data\\location.lock") -Force -ErrorAction SilentlyContinue
Remove-Item -Path (Join-Path $PortableRoot "data\\root-leases\\gate.lock") -Force -ErrorAction SilentlyContinue
Get-ChildItem -Path (Join-Path $PortableRoot "data\\root-leases") -Filter "claim-*" -Directory | ForEach-Object {
  Remove-Item -Path (Join-Path $_.FullName "owner.lock") -Force -ErrorAction SilentlyContinue
}

Write-Host "Reset complete! You can now run Launch-Horizon-Portable.bat." -ForegroundColor Green
Read-Host "Press Enter to close"
`);
}

function buildResetLocksSh(): string {
  return `#!/usr/bin/env sh
set -eu
PORTABLE_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
pkill -f Horizon-Offline 2>/dev/null || true
pkill -f horizon-launcher 2>/dev/null || true
rm -f "$PORTABLE_ROOT/data/migration.lock" "$PORTABLE_ROOT/data/location.lock" "$PORTABLE_ROOT/data/root-leases/gate.lock" 2>/dev/null || true
echo "Reset complete! You can now run ./launch-horizon-portable.sh."
`;
}

export function verifyBundleIntegrity(files: PortableFileEntry[], folderName: string) {
  const cleanRoot = folderName.trim();
  const rootPrefix = `${cleanRoot}/`;
  const rootLeaks = files.filter((f) => !f.path.startsWith(rootPrefix) || f.path.includes('..'));
  const totalBytes = files.reduce((acc, f) => acc + new TextEncoder().encode(f.content).length, 0);

  return {
    rootPrefix,
    rootFileCount: rootLeaks.length,
    totalFiles: files.length,
    totalBytes,
    allInsideFolder: rootLeaks.length === 0,
  };
}
