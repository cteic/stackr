'use client';

import { isMarketModuleId, type MarketModuleId } from '@/lib/market-layout';
import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react';
import { useId, useState, type DragEvent, type ReactNode } from 'react';

/** The drag payload type, so a drop from outside the cockpit is ignored. */
export const MODULE_DRAG_TYPE = 'application/x-stackr-module';

/**
 * A second drag type naming the dragged module's group. A drag's data cannot
 * be read until the drop, but its types can, so a module of another group can
 * refuse the drag and show no drop target.
 */
export function moduleDragGroupType(group: string): string {
  return `${MODULE_DRAG_TYPE}-${group}`;
}

interface MarketModuleProps {
  id: MarketModuleId;
  title: ReactNode;
  /** The name used in the move buttons' labels, such as "Order book". */
  name: string;
  /** Drawn at the right of the title bar: the module's own controls and badges. */
  controls?: ReactNode;
  /** Grid spans for the desktop cockpit. */
  className?: string;
  /** The body lays out its own height (a chart that fills it) or scrolls. */
  bodyClassName?: string;
  /** The body has no padding of its own, for content with its own insets. */
  flush?: boolean;
  /** Modules accept a drag only from their own group. */
  dragGroup: string;
  /** The module's place among the modules it can move between. */
  position: number;
  count: number;
  onMove: (id: MarketModuleId, delta: -1 | 1) => void;
  onDrop: (dragged: MarketModuleId, target: MarketModuleId) => void;
  children: ReactNode;
}

const MOVE_BUTTON_CLASS =
  'inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-30';

/**
 * One panel of the markets cockpit: a title bar with the module's name, its
 * controls and the reorder controls, over a body. Drag the grip to move it on
 * a wide screen; the earlier and later buttons move it with the keyboard.
 */
export function MarketModule({
  id,
  title,
  name,
  controls,
  className = '',
  bodyClassName = '',
  flush = false,
  dragGroup,
  position,
  count,
  onMove,
  onDrop,
  children,
}: MarketModuleProps) {
  const titleId = useId();
  const [dropTarget, setDropTarget] = useState(false);

  function acceptsDrag(event: DragEvent) {
    return event.dataTransfer.types.includes(moduleDragGroupType(dragGroup));
  }

  return (
    <section
      aria-labelledby={titleId}
      data-module={id}
      onDragOver={(event) => {
        if (!acceptsDrag(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDropTarget(true);
      }}
      onDragLeave={(event) => {
        // Crossing into a child fires a leave on the module; keep the mark.
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        setDropTarget(false);
      }}
      onDrop={(event) => {
        setDropTarget(false);
        const dragged = event.dataTransfer.getData(MODULE_DRAG_TYPE);
        event.preventDefault();
        if (isMarketModuleId(dragged)) onDrop(dragged, id);
      }}
      className={`flex min-w-0 flex-col rounded-lg border bg-card text-card-foreground transition-shadow xl:min-h-0 ${
        dropTarget ? 'ring-2 ring-primary/60' : ''
      } ${className}`}
    >
      <header className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 xl:flex-nowrap">
        <span
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(MODULE_DRAG_TYPE, id);
            event.dataTransfer.setData(moduleDragGroupType(dragGroup), id);
            event.dataTransfer.effectAllowed = 'move';
          }}
          title={`Drag to move ${name}`}
          aria-hidden="true"
          className="hidden cursor-grab text-muted-foreground active:cursor-grabbing xl:inline-flex"
        >
          <GripVertical className="h-4 w-4" />
        </span>
        <h2 id={titleId} className="min-w-0 truncate text-sm font-semibold">
          {title}
        </h2>
        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
          {controls}
          <div className="flex items-center">
            <button
              type="button"
              className={MOVE_BUTTON_CLASS}
              aria-label={`Move ${name} earlier`}
              data-move="-1"
              disabled={position === 0}
              onClick={() => onMove(id, -1)}
            >
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={MOVE_BUTTON_CLASS}
              aria-label={`Move ${name} later`}
              data-move="1"
              disabled={position === count - 1}
              onClick={() => onMove(id, 1)}
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <div className={`${flush ? '' : 'p-3'} ${bodyClassName}`}>{children}</div>
    </section>
  );
}
