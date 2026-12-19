import { Check, Copy, FileCode2, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import type { PortableFileEntry } from '../lib/portableConfig.ts';

interface ZipInspectorProps {
  files: PortableFileEntry[];
  folderName: string;
  selectedPath: string;
  onSelectPath: (path: string) => void;
  fullWidth?: boolean;
}

export function ZipInspector({
  files,
  folderName,
  selectedPath,
  onSelectPath,
  fullWidth = false,
}: ZipInspectorProps) {
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedPath(activeFile.path);
      setTimeout(() => setCopiedPath((prev) => (prev === activeFile.path ? null : prev)), 1600);
    } catch {
      // Clipboard API may be restricted in headless contexts
    }
  };

  const activeBytes = activeFile ? new TextEncoder().encode(activeFile.content).length : 0;

  return (
    <section
      aria-labelledby="inspector-heading"
      className="min-w-0 flex flex-col rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
    >
      <div className="border-b border-zinc-200 dark:border-zinc-800 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="inspector-heading" className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              Distributable ZIP Layout
            </h2>
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
              All {files.length} entries reside inside{' '}
              <span className="font-mono text-zinc-900 dark:text-zinc-100">{folderName.trim() || 'horizon-launcher-portable'}/</span>
              {' '}
              <span className="mx-1 text-zinc-400 dark:text-zinc-500" aria-hidden="true">·</span>
              {' '}
              <span>0 root files</span>
            </p>
          </div>
          {activeFile && (
            <button
              type="button"
              onClick={handleCopy}
              aria-label={`Copy contents of ${activeFile.path}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-900 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 dark:focus-visible:ring-amber-500"
            >
              {copiedPath === activeFile.path ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy file</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <div className={`grid grid-cols-1 ${fullWidth ? 'lg:grid-cols-[340px_minmax(0,1fr)]' : 'lg:grid-cols-[290px_minmax(0,1fr)]'}`}>
        <div
          className="min-w-0 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 p-2.5 lg:border-b-0 lg:border-r max-h-[540px] overflow-y-auto"
          role="region"
          aria-label="ZIP directory entries"
        >
          <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            <FolderOpen className="h-4 w-4 text-amber-600 dark:text-amber-500 shrink-0" aria-hidden="true" />
            <span className="truncate font-mono">{folderName.trim() || 'horizon-launcher-portable'}/</span>
          </div>

          <ul className="mt-1 space-y-0.5">
            {files.map((file) => {
              const relativePath = file.path.slice(file.path.indexOf('/') + 1);
              const isSelected = activeFile?.path === file.path;
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => onSelectPath(file.path)}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-mono text-[11.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 dark:focus-visible:ring-amber-500 ${
                      isSelected
                        ? 'bg-amber-600 dark:bg-amber-500 text-white font-medium'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    <FileCode2
                      className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-amber-100 dark:text-amber-900' : 'text-zinc-400 dark:text-zinc-500'}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{relativePath}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex min-w-0 flex-col bg-white dark:bg-zinc-900">
          {activeFile && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-900 px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">
                <span className="min-w-0 font-mono font-medium text-zinc-900 dark:text-zinc-100 truncate">{activeFile.path}</span>
                <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  <span>{activeBytes.toLocaleString()} B</span>
                  {activeFile.executable && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>chmod +x</span>
                    </>
                  )}
                </div>
              </div>
              <p className="border-b border-zinc-100 dark:border-zinc-900 bg-zinc-50/50 dark:bg-zinc-900/50 px-4 py-2 text-xs text-zinc-600 dark:text-zinc-400">
                {activeFile.description}
              </p>
              <pre className="max-h-[452px] overflow-auto p-4 font-mono text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
                <code>{activeFile.content}</code>
              </pre>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
