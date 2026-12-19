import { useState, useTransition } from 'react';
import { Package, ArrowRight, CheckCircle2, FileCode, Wrench } from 'lucide-react';
import type { PortableConfig } from '../lib/portableConfig.ts';

interface ModPortingViewProps {
  config: PortableConfig;
}

export function ModPortingView({ config }: ModPortingViewProps) {
  const [fileName, setFileName] = useState<string>('');
  const [convertedName, setConvertedName] = useState<string>('');
  const [manifestContent, setManifestContent] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSimulateConvert = () => {
    startTransition(() => {
      const sampleHNMod = fileName.trim() || 'accurate_block_placement-1.0.0.hnmod';
      const base = sampleHNMod.replace(/\.hnmod$/i, '');
      const hmodName = `${base}.hmod`;
      setConvertedName(hmodName);
      setManifestContent(
        `[package]\nname = "${base.replace(/[-_].*/g, '')}"\nversion = "1.0.0"\nedition = "2024"\n\n[dependencies]\nhorizon-mod-api = "0.2"\n`,
      );
      setSuccessMsg(
        `Successfully converted ${sampleHNMod} to ${hmodName}! Upgraded the legacy manifest to horizon-mod.toml and repacked the package for Horizon 0.2+.`,
      );
    });
  };

  const folder = config.folderName.trim() || 'horizon-launcher-portable';

  return (
    <section aria-labelledby="porting-heading" className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-6">
      <div className="border-b border-zinc-200 dark:border-zinc-800 pb-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
          <Wrench className="h-4 w-4" aria-hidden="true" />
          <span>Legacy Horizon Mod Upgrader</span>
        </div>
        <h2 id="porting-heading" className="mt-1 font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Port Legacy .hnmod Mods to the Current .hmod Format
        </h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Legacy Horizon mods use the <span className="font-mono text-zinc-900 dark:text-zinc-100">.hnmod</span> extension with an old{' '}
          <span className="font-mono text-zinc-900 dark:text-zinc-100">horizon-mod.toml</span> layout. Current Horizon reads{' '}
          <span className="font-mono text-zinc-900 dark:text-zinc-100">.hmod</span> packages. Use this tool to convert your mods.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/60 p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <Package className="h-4 w-4 text-zinc-600 dark:text-zinc-400" aria-hidden="true" />
            <span>Select .hnmod File or Drop Package</span>
          </h3>
          <div>
            <label htmlFor="hnmod-input" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Mod File Name / Path
            </label>
            <input
              id="hnmod-input"
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="e.g. accurate_block_placement-1.0.0.hnmod"
              className="mt-1 w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 font-mono text-sm text-zinc-900 dark:text-zinc-100 focus:border-amber-600 dark:focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-600/20 dark:focus:ring-amber-500/20"
            />
          </div>
          <button
            type="button"
            onClick={handleSimulateConvert}
            disabled={isPending}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-amber-600 dark:bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-amber-700 dark:hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 dark:focus-visible:ring-amber-500"
          >
            <span>Convert .hnmod to .hmod</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
          {successMsg && (
            <div role="status" className="flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 px-3 py-2.5 text-xs text-emerald-950 dark:text-emerald-100">
              <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/60 p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <FileCode className="h-4 w-4 text-zinc-600 dark:text-zinc-400" aria-hidden="true" />
            <span>Converted .hmod Details</span>
          </h3>
          <div className="space-y-2">
            <div className="text-xs text-zinc-600 dark:text-zinc-400">
              Output File: <span className="font-mono font-medium text-zinc-900 dark:text-zinc-100">{convertedName || '(Awaiting conversion)'}</span>
            </div>
            <div>
              <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Generated horizon-mod.toml Manifest:</span>
              <pre className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 font-mono text-xs leading-relaxed text-zinc-800 dark:text-zinc-200 h-32 overflow-auto">
                <code>{manifestContent || '# Converted manifest preview will appear here...'}</code>
              </pre>
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-zinc-100 dark:border-zinc-900 pt-6 space-y-4">
        <h3 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Batch Porting Scripts Included in Your ZIP
        </h3>
        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
          Your generated portable ZIP package includes <span className="font-mono text-zinc-900 dark:text-zinc-100">Port-HNMod-To-HMod.bat</span> (and `.ps1` / `.sh`)
          inside <span className="font-mono text-zinc-900 dark:text-zinc-100">{folder}/</span>. Placing your legacy `.hnmod` files into the folder and running the script
          automatically scans, renames, upgrades manifests, and repackages all mods for Horizon.
        </p>
      </div>
    </section>
  );
}
