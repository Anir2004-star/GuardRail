import type { Dispatch, SetStateAction } from "react";

export function ItemGroupSelection({ name, items, selected, setSelected, disabled }: {
  name: string;
  items: ReadonlyArray<{ id: string }>;
  selected: ReadonlySet<string>;
  setSelected: Dispatch<SetStateAction<Set<string>>>;
  disabled: boolean;
}) {
  if (!items.length) return null;
  const selectedCount = items.filter(item => selected.has(item.id)).length;

  return <div className="inline-links">
    <button type="button" className="secondary" aria-label={`Select all in ${name}`}
      disabled={disabled || selectedCount === items.length}
      onClick={() => setSelected(previous => new Set([...previous, ...items.map(item => item.id)]))}>
      Select all
    </button>
    {selectedCount > 0 && <button type="button" className="secondary" aria-label={`Clear selection in ${name}`}
      disabled={disabled} onClick={() => setSelected(previous => {
        const next = new Set(previous);
        for (const item of items) next.delete(item.id);
        return next;
      })}>
      Clear selection
    </button>}
  </div>;
}
