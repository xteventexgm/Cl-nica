'use client';

const VARIANT_CLASSES: Record<string, string> = {
  DISPONIBLE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  ONLINE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  ACTIVO: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  APROBADA: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  FACTURADO: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  RESUELTA: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  RECIBIDA: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  up: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  ok: 'bg-emerald-50 text-emerald-800 border-emerald-200',

  VINCULADO: 'bg-sky-50 text-sky-800 border-sky-200',
  CERRADO: 'bg-teal-50 text-teal-800 border-teal-200',
  BORRADOR: 'bg-slate-100 text-slate-700 border-slate-200',

  PENDIENTE_EXPEDIENTE: 'bg-amber-50 text-amber-800 border-amber-200',
  PENDIENTE_CONCILIACION: 'bg-amber-50 text-amber-800 border-amber-200',
  PENDIENTE: 'bg-amber-50 text-amber-800 border-amber-200',
  PENDIENTE_APROBACION: 'bg-amber-50 text-amber-800 border-amber-200',
  ESCALADA: 'bg-orange-50 text-orange-800 border-orange-200',
  ABIERTA: 'bg-amber-50 text-amber-800 border-amber-200',
  WARNING: 'bg-amber-50 text-amber-800 border-amber-200',
  degraded: 'bg-amber-50 text-amber-800 border-amber-200',

  CUARENTENA: 'bg-rose-50 text-rose-800 border-rose-200',
  VENCIDO: 'bg-rose-50 text-rose-800 border-rose-200',
  AGOTADO: 'bg-slate-200 text-slate-700 border-slate-300',
  OFFLINE: 'bg-rose-50 text-rose-800 border-rose-200',
  LOCKED: 'bg-rose-50 text-rose-800 border-rose-200',
  RECHAZADO: 'bg-rose-50 text-rose-800 border-rose-200',
  RECHAZADA: 'bg-rose-50 text-rose-800 border-rose-200',
  CRITICAL: 'bg-rose-50 text-rose-800 border-rose-200',
  down: 'bg-rose-50 text-rose-800 border-rose-200',
};

export function StatusBadge({ value }: { value: string }) {
  const cls = VARIANT_CLASSES[value] ?? 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium font-mono-code ${cls}`}
    >
      {value}
    </span>
  );
}
