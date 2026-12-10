import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {
  isAllowedMojangUrl,
  parseMinecraftJarsMarkdown,
  POPULAR_MINECRAFT_JARS,
  type MinecraftJarEntry,
} from './minecraftJars.ts';
import {
  generatePortableFiles,
  validateConfig,
  verifyBundleIntegrity,
  type PortableConfig,
} from './portableConfig.ts';

export interface BuiltZipResult {
  buffer: Buffer;
  sha256: string;
  fileCount: number;
  totalBytes: number;
  entryPaths: string[];
  filename: string;
}

const UPSTREAM_WIN_URL =
  'https://dl.playhorizon.dev/launcher%400.2.109-mirror.5/horizon-launcher-setup.exe';
const UPSTREAM_DOWNLOAD_PAGE = 'https://playhorizon.dev/download';
const UPSTREAM_HOST = 'https://dl.playhorizon.dev/';
const MOJANG_MANIFEST_V2_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const JARS_MARKDOWN_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/minecraft-server-jar-downloads_f7f9f946.md',
);

let cachedJarCatalog: MinecraftJarEntry[] | null = null;

export function loadMinecraftJarCatalog(): MinecraftJarEntry[] {
  if (cachedJarCatalog) {
    return cachedJarCatalog;
  }
  try {
    if (fs.existsSync(JARS_MARKDOWN_PATH)) {
      const md = fs.readFileSync(JARS_MARKDOWN_PATH, 'utf8');
      const parsed = parseMinecraftJarsMarkdown(md);
      if (parsed.length > 0) {
        cachedJarCatalog = parsed;
        return parsed;
      }
    }
  } catch {
    // Fall back to embedded release baseline if markdown file is unavailable
  }
  return POPULAR_MINECRAFT_JARS;
}

async function fetchCachedBuffer(url: string, cacheKey: string, timeoutMs = 45000): Promise<Buffer> {
  if (!url.startsWith(UPSTREAM_HOST) && !isAllowedMojangUrl(url)) {
    throw new Error(`Blocked untrusted download host for ${url}`);
  }
  const safeKey = cacheKey.replace(/[^a-zA-Z0-9._-]/g, '_');
  const cacheFile = path.join('/tmp', safeKey);
  if (fs.existsSync(cacheFile)) {
    const stat = fs.statSync(cacheFile);
    if (stat.size > 256) {
      return fs.readFileSync(cacheFile);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'horizon-portable-studio' },
    signal: controller.signal,
  });
  clearTimeout(timer);

  if (!res.ok) {
    throw new Error(`Download failed (${res.status}) for ${url}`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(cacheFile, buf);
  return buf;
}

let cachedUpstreamWindowsUrl: string | null = null;

/// The newest Windows launcher download: the official download page's first setup link, or the
/// pinned mirror URL when the page cannot be read.
async function resolveUpstreamWindowsUrl(): Promise<string> {
  if (cachedUpstreamWindowsUrl) {
    return cachedUpstreamWindowsUrl;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(UPSTREAM_DOWNLOAD_PAGE, {
      headers: { 'User-Agent': 'horizon-portable-studio' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const html = await res.text();
      const match = html.match(/https:\/\/dl\.playhorizon\.dev\/[^"'\s<>\\]*horizon-launcher-setup\.exe/);
      if (match) {
        cachedUpstreamWindowsUrl = match[0];
        return match[0];
      }
    }
  } catch {
    // Pinned fallback below keeps the builder usable offline.
  }
  cachedUpstreamWindowsUrl = UPSTREAM_WIN_URL;
  return cachedUpstreamWindowsUrl;
}

async function getUpstreamWindowsBuffer(): Promise<Buffer> {
  const url = await resolveUpstreamWindowsUrl();
  const cacheKey = url.split('/').filter(Boolean).slice(-2).join('-');
  return fetchCachedBuffer(url, cacheKey, 60000);
}

async function fetchVersionManifestJson(version: string): Promise<Buffer | null> {
  try {
    const indexBuf = await fetchCachedBuffer(
      MOJANG_MANIFEST_V2_URL,
      'mojang-version-manifest-v2.json',
      15000,
    );
    const parsed = JSON.parse(indexBuf.toString('utf8')) as {
      versions?: Array<{ id?: string; url?: string }>;
    };
    const match = parsed.versions?.find((v) => v.id === version);
    if (!match?.url || !isAllowedMojangUrl(match.url)) {
      return null;
    }
    return await fetchCachedBuffer(match.url, `mc-${version}-manifest.json`, 15000);
  } catch {
    return null;
  }
}

export async function buildZipArchive(config: PortableConfig): Promise<BuiltZipResult> {
  const validation = validateConfig(config);
  if (!validation.valid) {
    const firstError = Object.values(validation.errors)[0] || 'Invalid configuration';
    throw new Error(firstError);
  }

  const jarCatalog = loadMinecraftJarCatalog();
  const files = generatePortableFiles(config, jarCatalog);
  const integrity = verifyBundleIntegrity(files, config.folderName);
  if (!integrity.allInsideFolder) {
    throw new Error('Bundle failed root confinement check.');
  }

  const root = config.folderName.trim();
  const zip = new JSZip();
  const fixedDate = new Date('2026-01-01T00:00:00Z');
  const entryPaths: string[] = [];

  for (const file of files) {
    zip.file(file.path, file.content, {
      date: fixedDate,
      unixPermissions: file.executable ? 0o755 : 0o644,
      compression: 'DEFLATE',
      compressionOptions: { level: 1 },
    });
    entryPaths.push(file.path);
  }

  if (config.includeUpstreamBinary) {
    const upstreamBuf = await getUpstreamWindowsBuffer();
    let unpacked = false;
    try {
      const upstreamZip = await JSZip.loadAsync(upstreamBuf);
      for (const [relPath, entry] of Object.entries(upstreamZip.files)) {
        if (entry.dir) continue;
        const cleanRel = relPath.replace(/^\/+/, '');
        if (!cleanRel || cleanRel.includes('..')) continue;
        const destPath = `${root}/bin/${cleanRel}`;
        const content = await entry.async('nodebuffer');
        zip.file(destPath, content, {
          date: fixedDate,
          unixPermissions: cleanRel.endsWith('.exe') ? 0o755 : 0o644,
          compression: 'STORE',
        });
        entryPaths.push(destPath);
      }
      unpacked = true;
    } catch {
      // The official Horizon Windows download is a single setup executable, not an archive.
    }
    if (!unpacked) {
      const destPath = `${root}/bin/horizon-launcher-setup.exe`;
      zip.file(destPath, upstreamBuf, {
        date: fixedDate,
        unixPermissions: 0o755,
        compression: 'STORE',
      });
      entryPaths.push(destPath);
    }
  }

  if (config.bundleMinecraftJars) {
    const mcVer = config.minecraftVersion.trim();
    const jarEntry = jarCatalog.find((item) => item.version === mcVer);
    if (!jarEntry) {
      throw new Error(`Minecraft version "${mcVer}" was not found in the allowlisted jar catalog.`);
    }

    const clientBuf = await fetchCachedBuffer(
      jarEntry.clientUrl,
      `mc-${mcVer}-client-${jarEntry.clientSha1 || 'bin'}.jar`,
      60000,
    );
    const ownClientPath = `${root}/data/launcher/minecraft/versions/${mcVer}/${mcVer}.jar`;
    const portClientPath = `${root}/data/minecraft/versions/${mcVer}/${mcVer}.jar`;
    zip.file(ownClientPath, clientBuf, { date: fixedDate, unixPermissions: 0o644, compression: 'STORE' });
    zip.file(portClientPath, clientBuf, { date: fixedDate, unixPermissions: 0o644, compression: 'STORE' });
    entryPaths.push(ownClientPath, portClientPath);

    if (jarEntry.serverUrl) {
      const serverBuf = await fetchCachedBuffer(
        jarEntry.serverUrl,
        `mc-${mcVer}-server-${jarEntry.serverSha1 || 'bin'}.jar`,
        60000,
      );
      const serverJarPath = `${root}/data/launcher/server-jars/${mcVer}.jar`;
      zip.file(serverJarPath, serverBuf, { date: fixedDate, unixPermissions: 0o644, compression: 'STORE' });
      entryPaths.push(serverJarPath);
    }

    const manifestBuf = await fetchVersionManifestJson(mcVer);
    if (manifestBuf) {
      const ownJsonPath = `${root}/data/launcher/minecraft/versions/${mcVer}/${mcVer}.json`;
      const portJsonPath = `${root}/data/minecraft/versions/${mcVer}/${mcVer}.json`;
      zip.file(ownJsonPath, manifestBuf, { date: fixedDate, unixPermissions: 0o644, compression: 'STORE' });
      zip.file(portJsonPath, manifestBuf, { date: fixedDate, unixPermissions: 0o644, compression: 'STORE' });
      entryPaths.push(ownJsonPath, portJsonPath);
    }
  }

  const hasBinaries = config.includeUpstreamBinary || config.bundleMinecraftJars;
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: hasBinaries ? 'STORE' : 'DEFLATE',
    compressionOptions: { level: 1 },
    platform: 'UNIX',
  });

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const safeBase = root.replace(/[^a-zA-Z0-9._-]/g, '');

  return {
    buffer,
    sha256,
    fileCount: entryPaths.length,
    totalBytes: buffer.length,
    entryPaths,
    filename: `${safeBase}.zip`,
  };
}
