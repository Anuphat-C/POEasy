import { shallowReactive } from 'vue'
import type { ItemDraft } from '@shared/inventory'

/**
 * Dragging an item with the mouse between the bench, the inventory and the build's gear. Whatever
 * can take an item carries a `data-drop` attribute and listens for the `item-drop` event.
 */
export interface DraggedItem {
  draft: ItemDraft
  /** Its id when it comes from the inventory; null for the item on the bench. */
  id: string | null
  /** Where on the item it was picked up, in inventory cells. */
  grab: { x: number; y: number }
}
export interface ItemDrop extends DraggedItem {
  x: number
  y: number
}

export const drag = shallowReactive<{ item: DraggedItem | null; x: number; y: number; over: string | null }>({ item: null, x: 0, y: 0, over: null })

const START = 6
const targetAt = (x: number, y: number): HTMLElement | null => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]') ?? null

/** Call on pointerdown. The drag starts once the mouse has moved a little, so clicks stay clicks. */
export function beginDrag(e: PointerEvent, pick: () => DraggedItem | null): void {
  if (e.button !== 0) return
  const from = { x: e.clientX, y: e.clientY }
  const onMove = (m: PointerEvent): void => {
    if (!drag.item) {
      if (Math.hypot(m.clientX - from.x, m.clientY - from.y) < START) return
      drag.item = pick()
      if (!drag.item) return stop()
      document.documentElement.classList.add('dragging-item')
    }
    drag.x = m.clientX
    drag.y = m.clientY
    drag.over = targetAt(m.clientX, m.clientY)?.dataset.drop ?? null
  }
  const onUp = (u: PointerEvent): void => {
    const item = drag.item
    stop()
    if (!item) return
    // The click that ends a drag is not a click on what is under it.
    const swallow = (c: MouseEvent): void => {
      c.stopPropagation()
      c.preventDefault()
    }
    window.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }))
    const detail: ItemDrop = { ...item, x: u.clientX, y: u.clientY }
    targetAt(u.clientX, u.clientY)?.dispatchEvent(new CustomEvent('item-drop', { detail }))
  }
  const onKey = (k: KeyboardEvent): void => {
    if (k.key !== 'Escape' || !drag.item) return
    k.stopPropagation()
    stop()
  }
  function stop(): void {
    drag.item = null
    drag.over = null
    document.documentElement.classList.remove('dragging-item')
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', stop)
    window.removeEventListener('blur', stop)
    window.removeEventListener('keydown', onKey, { capture: true })
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', stop)
  window.addEventListener('blur', stop)
  window.addEventListener('keydown', onKey, { capture: true })
}
