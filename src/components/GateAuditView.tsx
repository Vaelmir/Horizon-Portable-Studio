import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { getHostFootprintAudit, type PortableConfig } from '../lib/portableConfig.ts';

interface GateAuditViewProps {
  config: PortableConfig;
}

export function GateAuditView({ config }: GateAuditViewProps) {
  const items = getHostFootprintAudit(config);
  const neutralizedCount = items.filter((item) => item.active).length;

  return (
    <section aria-labelledby="audit-heading" className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
      <div className="border-b border-zinc-200 dark:border-zinc-800 px-6 py-5 space-y-4">
        <div>
          <h2 id="audit-heading" className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            Upstream Host-Footprint &amp; Microsoft Gate Audit
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Mapped directly against <span className="font-mono text-zinc-900 dark:text-zinc-100">horizon-rust/horizon</span> source modules.{' '}
            <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
              {neutralizedCount}/{items.length}
            </span>{' '}
            protections currently enabled in your package.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/70 px-3.5 py-2.5 text-emerald-950 dark:text-emerald-100">
            <div className="font-semibold">Offline Gameplay &amp; Compatible LAN/Offline Servers</div>
            <p className="mt-0.5 text-emerald-900/90 dark:text-emerald-200/90 leading-relaxed">
              Requires no Microsoft sign-in, XUID, or ownership entitlement check. Local identities launch using{' '}
              <span className="font-mono">user_type: &quot;legacy&quot;</span> and deterministic RFC-4122 v3 UUIDs.
            </p>
          </div>
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 text-zinc-800 dark:text-zinc-200">
            <div className="font-semibold">Online-Mode Multiplayer &amp; Microsoft/Mojang Services</div>
            <p className="mt-0.5 text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Microsoft OAuth, token refresh, and ownership verification remain intact for real Microsoft accounts, online-mode servers, and Mojang skin/cape uploads without blocking offline play.
            </p>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
              <th scope="col" className="px-6 py-3">Upstream Module</th>
              <th scope="col" className="px-6 py-3">Default Host / Gate Behavior</th>
              <th scope="col" className="px-6 py-3">Portable Neutralization</th>
              <th scope="col" className="px-6 py-3 whitespace-nowrap">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
            {items.map((item) => (
              <tr key={item.id} className="align-top hover:bg-zinc-50/60 dark:hover:bg-zinc-900/60">
                <td className="px-6 py-4 font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                  {item.upstreamSource}
                </td>
                <td className="px-6 py-4 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400 max-w-sm">
                  {item.upstreamBehavior}
                </td>
                <td className="px-6 py-4 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200 max-w-md">
                  {item.portableMitigation}
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  {item.active ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Neutralized</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Left active</span>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
