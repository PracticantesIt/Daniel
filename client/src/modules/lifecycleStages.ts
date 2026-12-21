export type LifecycleTotals = { total: number; assigned: number; assignedReview: number; available: number; review: number };

/**
 * Reparte los equipos en etapas que no se cuentan dos veces. `assigned` (con responsable) y `review`
 * (en mantenimiento) se traslapan en los equipos en mantenimiento que conservan a su responsable:
 * `assignedReview` los cuenta, así que se restan de los asignados y quedan solo en mantenimiento.
 * `outside` es lo que no está en ninguna etapa (baja, dañados, extraviados).
 */
export function lifecycleStages(totals: LifecycleTotals) {
  const assigned = Math.max(0, totals.assigned - totals.assignedReview);
  const outside = Math.max(0, totals.total - totals.available - assigned - totals.review);
  return { available: totals.available, assigned, review: totals.review, outside };
}
