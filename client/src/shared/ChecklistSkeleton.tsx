import './checklistSkeleton.css';

export function ChecklistSkeleton({ progress = false }: { progress?: boolean }) {
  return (
    <div className="checklist-skeleton" role="status" aria-label="Cargando checklist" aria-busy="true">
      {progress && (
        <div className="checklist-skeleton-progress" aria-hidden="true">
          {[1, 2, 3].map((item) => (
            <span key={item} />
          ))}
        </div>
      )}
      <div className="checklist-skeleton-fields" aria-hidden="true">
        {[1, 2, 3, 4, 5, 6].map((item) => (
          <div key={item}>
            <span />
            <span />
          </div>
        ))}
        <div className="checklist-skeleton-wide">
          <span />
          <span />
        </div>
      </div>
      <div className="checklist-skeleton-actions" aria-hidden="true">
        <span />
        <span />
      </div>
    </div>
  );
}
