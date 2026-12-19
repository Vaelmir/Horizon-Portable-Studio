import { HardDrive, Terminal, ShieldCheck } from 'lucide-react';
import type { PortableConfig } from '../lib/portableConfig.ts';

interface UsbGuideViewProps {
  config: PortableConfig;
}

export function UsbGuideView({ config }: UsbGuideViewProps) {
  const folder = config.folderName.trim() || 'horizon-launcher-portable';

  return (
    <section aria-labelledby="guide-heading" className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6">
      <div className="border-b border-zinc-200 dark:border-zinc-800 pb-4">
        <h2 id="guide-heading" className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          USB Drive &amp; Air-Gapped Offline Deployment Guide
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Follow these three steps to run Horizon Launcher directly from removable media with zero host files written outside{' '}
          <span className="font-mono text-zinc-900 dark:text-zinc-100">{folder}/</span>.
        </p>
      </div>

      <ol className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-3">
        <li className="min-w-0 border-t border-zinc-200 dark:border-zinc-800 pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
            <HardDrive className="h-4 w-4" aria-hidden="true" />
            <span>Step 01 · Extract to USB Drive</span>
          </div>
          <h3 className="mt-2 font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Unzip into a single self-contained folder
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
            Extract <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">{folder}.zip</span> onto your USB drive or portable SSD.
            Because every entry is prefixed with <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">{folder}/</span>, extracting
            creates no loose root files.
          </p>
        </li>

        <li className="min-w-0 border-t border-zinc-200 dark:border-zinc-800 pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
            <Terminal className="h-4 w-4" aria-hidden="true" />
            <span>Step 02 · Start One-Click Launcher</span>
          </div>
          <h3 className="mt-2 font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Build on first run, then launch
          </h3>
<p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
            Run <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">Launch-Horizon-Portable.bat</span> on Windows
            (or <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">./launch-horizon-portable.sh</span> on Linux/macOS).
            The launcher checks for Git, Rust, and MSVC build tools, applies the portable patch, and builds the
            launcher on first run. It then starts Horizon; later launches reuse the built binary and rebuild
            when the patch, the tracked upstream revision (main or pin), or a build marker/binary changes.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-3 font-mono text-xs text-zinc-800 dark:text-zinc-200">
            <code>{`# Windows (double-click or run)\n.\\Launch-Horizon-Portable.bat\n\n# Linux / macOS\n./launch-horizon-portable.sh`}</code>
          </pre>
        </li>

        <li className="min-w-0 border-t border-zinc-200 dark:border-zinc-800 pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Step 03 · Run Offline Anywhere</span>
          </div>
          <h3 className="mt-2 font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Use the portable folder
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
            Horizon runs from <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">{folder}/</span>. The launcher
            updates <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">data/location.json</span> for the active drive
            letter, sets <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">HORIZON_OFFLINE_PLAYER</span>, pre-stages{' '}
            <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">client.jar</span> and{' '}
            <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">server.jar</span> for{' '}
            <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">{config.minecraftVersion}</span>, and keeps profiles,
            versions, assets, libraries, Java runtimes, saves, logs, crash reports, and cache inside{' '}
            <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">{folder}/data/</span>.
          </p>
          <div className="mt-3 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/70 p-2.5 text-xs text-amber-900 dark:text-amber-200 leading-normal">
            <strong>Launcher not opening?</strong> The one-click launcher clears stale migration, location, and
            root-lease gate locks at startup. Re-run{' '}
            <span className="font-mono font-medium">Launch-Horizon-Portable.bat</span> (or{' '}
            <span className="font-mono font-medium">./launch-horizon-portable.sh</span>). If Horizon still does not
            open, extract a fresh ZIP and start again.
          </div>
        </li>
      </ol>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 p-5">
          <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Graphics Backend &amp; Vulkan Fallback Architecture
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
            Horizon stores the selected <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">wgpu</span> renderer backend in{' '}
            <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">data/game/horizon-graphics.txt</span> (currently{' '}
            <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">graphicsApi:{config.graphicsApi}</span>).
            When roaming USB drives across PCs with older or unstable Vulkan ICD drivers, switching the Graphics Backend
            to <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">dx12</span> (DirectX 12 on Windows) or{' '}
            <span className="font-mono text-xs text-zinc-900 dark:text-zinc-100">opengl</span> prevents startup driver crashes.
          </p>
          <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
            Target Windows distribution layout: <span className="font-mono">Horizon-Offline-Windows-x64-Portable.zip</span>{' '}
            extracting cleanly into a single folder containing <span className="font-mono">Horizon-Offline.exe</span>.
          </p>
        </div>

        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/60 p-5">
          <h3 className="font-display text-base font-semibold text-amber-950 dark:text-amber-100">
            How to Build This Studio as a Standalone Windows .exe
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
            To package this generator studio app itself into a standalone Windows executable (<span className="font-mono text-xs">horizon-portable-studio.exe</span>), use Node.js <span className="font-mono text-xs">pkg</span>:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-amber-200 dark:border-amber-900 bg-white dark:bg-zinc-900 p-3 font-mono text-xs text-zinc-800 dark:text-zinc-200">
            <code>{`# 1. Install pkg globally
npm install -g pkg

# 2. Build the static frontend and bundle
npm run build

# 3. Compile standalone Windows .exe
npx pkg . --target node18-win-x64 --output horizon-portable-studio.exe`}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}
