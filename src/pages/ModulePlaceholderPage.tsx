import { Link } from 'react-router-dom';
import { Layers } from 'lucide-react';
import { Badge, Card, EmptyState } from '@/components/ui/Primitives';

export function ModulePlaceholderPage({
  title,
  phase,
  description,
}: {
  title: string;
  phase: string;
  description: string;
}) {
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>
          <p className="text-xs text-slate-500">{description}</p>
        </div>
        <Badge tone="indigo">{phase}</Badge>
      </div>

      <Card className="p-6">
        <EmptyState
          icon={<Layers className="h-5 w-5" />}
          title={`${title} — Scheduled for ${phase}`}
          description="PostgreSQL tables and constraints are provisioned in Migration 0001. This interactive screen will be implemented in the next approved build phase."
          action={
            <Link
              to="/members"
              className="inline-flex items-center rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700"
            >
              Open Members (Active in Phase 03)
            </Link>
          }
        />
      </Card>
    </div>
  );
}
