import koffi from 'koffi'

/**
 * Read-only Win32 calls: find the game window and read where it is.
 * Nothing here touches the game process or its memory.
 */
const user32 = koffi.load('user32.dll')

const HWND = koffi.pointer('HWND', koffi.opaque())
const RECT = koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
const POINT = koffi.struct('POINT', { x: 'long', y: 'long' })

const FindWindowExW = user32.func('FindWindowExW', HWND, [HWND, HWND, 'str16', 'str16'])
const GetForegroundWindow = user32.func('GetForegroundWindow', HWND, [])
const GetClientRect = user32.func('GetClientRect', 'int', [HWND, koffi.out(koffi.pointer(RECT))])
const ClientToScreen = user32.func('ClientToScreen', 'int', [HWND, koffi.inout(koffi.pointer(POINT))])
const IsIconic = user32.func('IsIconic', 'int', [HWND])
const IsWindowVisible = user32.func('IsWindowVisible', 'int', [HWND])
const GetClipboardSequenceNumber = user32.func('GetClipboardSequenceNumber', 'uint32', [])
const SetForegroundWindow = user32.func('SetForegroundWindow', 'int', [HWND])

export type WindowHandle = unknown

export interface PhysicalRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Finds a top-level window by class and/or title. Prefers a visible one: some apps keep
 * hidden windows of the same class around, which must not be mistaken for the game.
 */
export function findWindow(className: string | null, title: string | null): WindowHandle | null {
  let first: WindowHandle | null = null
  let hwnd: WindowHandle | null = null
  for (let i = 0; i < 32; i++) {
    hwnd = FindWindowExW(null, hwnd, className, title) ?? null
    if (!hwnd) break
    first ??= hwnd
    if (IsWindowVisible(hwnd) !== 0) return hwnd
  }
  return first
}

export function handleId(hwnd: WindowHandle | null): bigint {
  return hwnd ? koffi.address(hwnd) : 0n
}

export function foregroundWindowId(): bigint {
  return handleId(GetForegroundWindow())
}

/** Gives focus back to a window, e.g. the game after the price check panel closes. */
export function focusWindow(hwnd: WindowHandle): void {
  SetForegroundWindow(hwnd)
}

/** Changes each time any program writes to the clipboard. Asking does not open the clipboard. */
export const clipboardSequence = (): number => GetClipboardSequenceNumber()

export function isUsable(hwnd: WindowHandle): boolean {
  return IsWindowVisible(hwnd) !== 0 && IsIconic(hwnd) === 0
}

/** Client area (the game picture, without borders and title bar) in physical screen pixels. */
export function clientRect(hwnd: WindowHandle): PhysicalRect | null {
  const r = { left: 0, top: 0, right: 0, bottom: 0 }
  if (!GetClientRect(hwnd, r)) return null
  const p = { x: 0, y: 0 }
  if (!ClientToScreen(hwnd, p)) return null
  const width = r.right - r.left
  const height = r.bottom - r.top
  if (width <= 0 || height <= 0) return null
  return { x: p.x, y: p.y, width, height }
}
