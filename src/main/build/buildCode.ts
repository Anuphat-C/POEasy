import { inflateSync } from 'node:zlib'

/** What the player pasted into the import box. */
export type BuildInput =
  | { kind: 'code'; code: string }
  | { kind: 'link'; link: string; rawUrl: string; id: string }
  | { kind: 'xml'; xml: string }

/** Link hosts that serve a build code as plain text. */
const LINKS: { re: RegExp; raw: (id: string) => string }[] = [
  { re: /^https?:\/\/(?:www\.)?pobb\.in\/(?:u\/[^/]+\/)?([\w-]+)\/?$/i, raw: (id) => `https://pobb.in/${id}/raw` },
  { re: /^https?:\/\/(?:www\.)?pastebin\.com\/(?:raw\/)?(\w+)\/?$/i, raw: (id) => `https://pastebin.com/raw/${id}` }
]

export class BuildCodeError extends Error {}

export function parseBuildInput(text: string): BuildInput {
  const t = text.trim()
  if (!t) throw new BuildCodeError('Paste a Path of Building code or a pobb.in link.')
  if (t.startsWith('<')) return { kind: 'xml', xml: t }
  if (/^https?:\/\//i.test(t)) {
    for (const { re, raw } of LINKS) {
      const m = re.exec(t)
      if (m) return { kind: 'link', link: t, rawUrl: raw(m[1]), id: m[1] }
    }
    throw new BuildCodeError('POEasy can open pobb.in and pastebin.com links. For other sites, copy the build code instead.')
  }
  const code = t.replace(/\s+/g, '')
  if (!/^[\w+/=-]+$/.test(code)) throw new BuildCodeError('This does not look like a Path of Building code.')
  return { kind: 'code', code }
}

/** A PoB export code is the build XML, zlib-compressed, in URL-safe base64. */
export function decodeBuildCode(code: string): string {
  const b64 = code.trim().replace(/-/g, '+').replace(/_/g, '/')
  let xml: string
  try {
    xml = inflateSync(Buffer.from(b64, 'base64')).toString('utf8')
  } catch {
    throw new BuildCodeError('This code is incomplete or damaged. Copy it again from Path of Building.')
  }
  return checkBuildXml(xml)
}

/** Confirms the XML is a Path of Building (PoE2) build and returns it. */
export function checkBuildXml(xml: string): string {
  const head = xml.slice(0, 400)
  if (/<PathOfBuilding2[\s>]/.test(head)) return xml
  if (/<PathOfBuilding[\s>]/.test(head)) {
    throw new BuildCodeError('This is a Path of Exile 1 build. POEasy works with Path of Exile 2 builds.')
  }
  throw new BuildCodeError('This is not a Path of Building build.')
}

export interface BuildHeader {
  level: number | null
  className: string | null
  ascendancy: string | null
}

/** Reads class and level from the <Build> element without parsing the whole file. */
export function readBuildHeader(xml: string): BuildHeader {
  const m = /<Build\s([^>]*)>/.exec(xml.slice(0, 4000))
  const attr = (name: string): string | null => {
    if (!m) return null
    const a = new RegExp(`\\b${name}="([^"]*)"`).exec(m[1])
    return a ? a[1] : null
  }
  const level = Number(attr('level'))
  const ascendancy = attr('ascendClassName')
  return {
    level: Number.isFinite(level) && level > 0 ? level : null,
    className: attr('className'),
    ascendancy: ascendancy && ascendancy !== 'None' ? ascendancy : null
  }
}
