/**
 * Which way the wheel turns a box's number, or null while the box is not being edited: scrolling the
 * panel with the pointer over a box must not change the search.
 */
export function wheelStep(e: WheelEvent): 1 | -1 | null {
  // Windows turns the wheel sideways while Shift is held.
  const turned = e.deltaY || e.deltaX
  if (!turned || document.activeElement !== e.currentTarget) return null
  e.preventDefault()
  return turned < 0 ? 1 : -1
}
