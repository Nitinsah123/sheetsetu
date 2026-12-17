import {
  AlertTriangle,
  Clock,
  CopyCheck,
  DatabaseBackup,
  ShieldCheck,
} from 'lucide-react';
import React from 'react';
import { DashboardKPIs } from '../types/relief';

interface KpiStripProps {
  kpis: DashboardKPIs;
  offlineQueueSize: number;
}

export const KpiStrip: React.FC<KpiStripProps> = ({ kpis, offlineQueueSize }) => {
  const cards = [
    {
      label: 'Pending Requests',
      value: kpis.pendingRequests,
      sub: `${kpis.claimedRequests} claimed • ${kpis.escalatedRequests} escalated`,
      icon: Clock,
      accent: 'text-sky-400 border-sky-500/25 bg-sky-500/5',
    },
    {
      label: 'Critical Alerts',
      value: kpis.criticalAlerts,
      sub: 'Unclaimed Priority-1 SOS',
      icon: AlertTriangle,
      accent: 'text-rose-400 border-rose-500/25 bg-rose-500/5',
    },
    {
      label: 'Offline Queue Size',
      value: offlineQueueSize,
      sub: 'IndexedDB / localStorage buffer',
      icon: DatabaseBackup,
      accent: 'text-amber-400 border-amber-500/25 bg-amber-500/5',
    },
    {
      label: 'Duplicate Requests Blocked',
      value: kpis.duplicateRequestsBlocked,
      sub: 'SHA-256 + DDB attribute_not_exists',
      icon: CopyCheck,
      accent: 'text-violet-400 border-violet-500/25 bg-violet-500/5',
    },
    {
      label: 'Double-Dispatches Prevented',
      value: kpis.doubleDispatchesPrevented,
      sub: '409 Conflict atomic mutex hits',
      icon: ShieldCheck,
      accent: 'text-emerald-400 border-emerald-500/25 bg-emerald-500/5',
    },
  ];

  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="rounded-xl border border-slate-800/90 bg-surface-900/90 p-3.5 shadow-sm transition hover:border-slate-700"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium text-slate-400">{card.label}</p>
              <div className={`rounded-lg border p-1.5 ${card.accent}`}>
                <Icon className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-white">
              {card.value}
            </p>
            <p className="mt-1 truncate text-[11px] text-slate-500">{card.sub}</p>
          </div>
        );
      })}
    </section>
  );
};
