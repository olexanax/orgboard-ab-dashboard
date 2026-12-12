import { useEffect, useRef } from 'react'
import type { MouseEvent, MutableRefObject, ReactNode } from 'react'
import { flushSync } from 'react-dom'
import * as Dialog from '@radix-ui/react-dialog'
import { DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import type { Announcements, Modifier, SensorDescriptor, SensorOptions } from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { RESET_VIEW_TIP, Tip } from '@/components/Tip'

interface EditLayoutDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  columns: readonly string[]
  pinned: readonly string[]
  unpinned: readonly string[]
  labels: ReadonlyMap<string, string>
  resetDisabled: boolean
  onReset: () => void
  onTogglePin: (metric: string) => void
  onReorderColumn: (variant: string, target: string) => void
  onReorderRow: (metric: string, target: string) => void
}

const SCREEN_READER_INSTRUCTIONS = {
  draggable:
    'To pick up an item, press Space or Enter. Use the up and down arrow keys to move it within its list. Press Space or Enter to drop it, or Escape to cancel.',
}

const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 })

type Sensors = SensorDescriptor<SensorOptions>[]

function makeAnnouncements(ids: readonly string[], labelOf: (id: string) => string): Announcements {
  const total = ids.length
  const position = (id: string | number) => ids.indexOf(String(id)) + 1
  const name = (id: string | number) => labelOf(String(id))
  return {
    onDragStart: ({ active }) =>
      `Picked up ${name(active.id)}. Position ${position(active.id)} of ${total}.`,
    onDragOver: ({ active, over }) =>
      over === null
        ? `${name(active.id)} is not over a valid position.`
        : `${name(active.id)} is over position ${position(over.id)} of ${total}.`,
    onDragEnd: ({ active, over }) =>
      over === null
        ? `${name(active.id)} was dropped. Nothing changed.`
        : `${name(active.id)} was dropped at position ${position(over.id)} of ${total}.`,
    onDragCancel: ({ active }) =>
      `Moving ${name(active.id)} was cancelled. Position ${position(active.id)} of ${total}.`,
  }
}

interface LayoutListProps {
  id: string
  ids: readonly string[]
  labelOf: (id: string) => string
  sensors: Sensors
  draggingRef: MutableRefObject<boolean>
  onReorder: (id: string, target: string) => void
  children: ReactNode
}

function LayoutList({
  id,
  ids,
  labelOf,
  sensors,
  draggingRef,
  onReorder,
  children,
}: LayoutListProps) {
  const live = useRef(false)
  const active = useRef(false)

  // dnd-kit has no public cancel, and a drag left active when the list unmounts keeps its
  // document key listener. End it the supported way, with Escape, before the flag is cleared
  // (so the dialog's own Escape handler ignores it too).
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      if (active.current) {
        document.dispatchEvent(
          new KeyboardEvent('keydown', {
            code: 'Escape',
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        )
      }
      active.current = false
      draggingRef.current = false
    }
  }, [draggingRef])

  return (
    <DndContext
      id={id}
      sensors={sensors}
      modifiers={[verticalOnly]}
      accessibility={{
        announcements: makeAnnouncements(ids, labelOf),
        screenReaderInstructions: SCREEN_READER_INSTRUCTIONS,
      }}
      onDragStart={() => {
        active.current = true
        if (live.current) draggingRef.current = true
      }}
      onDragCancel={() => {
        active.current = false
        if (live.current) draggingRef.current = false
      }}
      onDragEnd={({ active: item, over }) => {
        active.current = false
        if (!live.current) return
        draggingRef.current = false
        if (over === null || over.id === item.id) return
        onReorder(String(item.id), String(over.id))
      }}
    >
      <SortableContext items={[...ids]} strategy={verticalListSortingStrategy}>
        <ul className="layout-list">{children}</ul>
      </SortableContext>
    </DndContext>
  )
}

/** Runs the pin change synchronously, then puts focus back on that row's Pin button. */
function pinThenFocus(event: MouseEvent<HTMLButtonElement>, action: () => void, name: string) {
  const section = event.currentTarget.closest('section')
  flushSync(action)
  const target = Array.from(section?.querySelectorAll('button') ?? []).find(
    (b) => b.getAttribute('aria-label') === name && !b.disabled,
  )
  target?.focus()
}

interface LayoutItemProps {
  id: string
  label: string
  single: boolean
  onPin?: () => void
  isPinned?: boolean
}

function LayoutItem({ id, label, single, onPin, isPinned }: LayoutItemProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, active } =
    useSortable({ id, disabled: single })

  return (
    <li
      ref={setNodeRef}
      className="layout-item"
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      {!single && (
        <Tip text="Drag to reorder.">
          <button
            type="button"
            className="layout-item__handle"
            aria-label={`Drag ${label}`}
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
          >
            ⠿
          </button>
        </Tip>
      )}
      <span className="layout-item__label">{label}</span>
      {onPin !== undefined && (
        <Tip text="Pin to the top or unpin.">
          <button
            type="button"
            aria-label={`Pin ${label}`}
            aria-pressed={isPinned === true}
            onClick={(e) => {
              if (active !== null) return
              pinThenFocus(e, onPin, `Pin ${label}`)
            }}
          >
            {isPinned === true ? '★' : '☆'}
          </button>
        </Tip>
      )}
    </li>
  )
}

export function EditLayoutDialog({
  open,
  onOpenChange,
  columns,
  pinned,
  unpinned,
  labels,
  resetDisabled,
  onReset,
  onTogglePin,
  onReorderColumn,
  onReorderRow,
}: EditLayoutDialogProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const draggingRef = useRef(false)
  const doneRef = useRef<HTMLButtonElement>(null)
  const singleColumn = columns.length === 1
  const singleRow = pinned.length + unpinned.length === 1

  function label(metric: string) {
    return labels.get(metric) ?? metric
  }

  function rowGroup(title: string, id: string, group: readonly string[], isPinned: boolean) {
    if (group.length === 0) return null
    return (
      <div role="group" aria-labelledby={id}>
        <h4 id={id}>{title}</h4>
        <LayoutList
          id={isPinned ? 'dnd-pinned' : 'dnd-unpinned'}
          ids={group}
          labelOf={label}
          sensors={sensors}
          draggingRef={draggingRef}
          onReorder={onReorderRow}
        >
          {group.map((metric) => (
            <LayoutItem
              key={metric}
              id={metric}
              label={label(metric)}
              single={singleRow}
              onPin={() => onTogglePin(metric)}
              isPinned={isPinned}
            />
          ))}
        </LayoutList>
      </div>
    )
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Tip text="Reorder columns and rows and pin rows.">
        <Dialog.Trigger asChild>
          <button type="button">Edit layout</button>
        </Dialog.Trigger>
      </Tip>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog"
          onEscapeKeyDown={(e) => {
            if (draggingRef.current) e.preventDefault()
          }}
        >
          <div className="dialog__header">
            <Dialog.Title>Edit layout</Dialog.Title>
            <Dialog.Close aria-label="Close" className="dialog__close">
              ×
            </Dialog.Close>
          </div>
          <Dialog.Description>
            Reorder columns and rows and pin rows. Changes apply immediately.
          </Dialog.Description>
          <div className="dialog__body">
            <section aria-labelledby="layout-columns">
              <h3 id="layout-columns">Columns</h3>
              <LayoutList
                id="dnd-columns"
                ids={columns}
                labelOf={(v) => v}
                sensors={sensors}
                draggingRef={draggingRef}
                onReorder={onReorderColumn}
              >
                {columns.map((variant) => (
                  <LayoutItem key={variant} id={variant} label={variant} single={singleColumn} />
                ))}
              </LayoutList>
            </section>
            <section aria-labelledby="layout-rows">
              <h3 id="layout-rows">Rows</h3>
              {rowGroup('Pinned', 'layout-pinned', pinned, true)}
              {rowGroup('Not pinned', 'layout-unpinned', unpinned, false)}
            </section>
          </div>
          <div className="dialog__footer">
            <Tip text={RESET_VIEW_TIP} wrap>
              <button
                type="button"
                disabled={resetDisabled}
                onClick={() => {
                  onReset()
                  doneRef.current?.focus()
                }}
              >
                Reset view
              </button>
            </Tip>
            <Dialog.Close ref={doneRef}>Done</Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
