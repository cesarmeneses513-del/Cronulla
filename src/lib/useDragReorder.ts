import React, { useRef, useState } from 'react';

// Reordering a list by dragging a handle (mouse or finger): while it moves, the item takes the
// place of the row under the pointer. Rows are marked with rowProps, the handle with handleProps.
export function useDragReorder<T>(items: T[], onChange: (items: T[]) => void, group: string) {
  const [dragging, setDragging] = useState<number | null>(null);
  const live = useRef({ items, onChange, dragging });
  live.current = { items, onChange, dragging };

  const handleProps = (index: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      setDragging(index);
      live.current.dragging = index;
    },
    onPointerMove: (e: React.PointerEvent) => {
      const from = live.current.dragging;
      if (from === null) return;
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest(`[data-drag="${group}"]`);
      if (!row) return;
      const to = Number(row.getAttribute('data-index'));
      if (isNaN(to) || to === from) return;
      const next = [...live.current.items];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      live.current.dragging = to;
      setDragging(to);
      live.current.onChange(next);
    },
    onPointerUp: () => setDragging(null),
    onPointerCancel: () => setDragging(null),
    style: { touchAction: 'none', cursor: dragging === null ? 'grab' : 'grabbing' } as React.CSSProperties,
  });
  const rowProps = (index: number) => ({ 'data-drag': group, 'data-index': index });
  return { dragging, handleProps, rowProps };
}
