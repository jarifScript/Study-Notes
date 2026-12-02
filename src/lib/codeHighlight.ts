export interface HighlightNode {
  type: 'root' | 'text' | 'element'
  value?: string
  tagName?: string
  properties?: { className?: string[] }
  data?: { language?: string; relevance?: number }
  children?: HighlightNode[]
}

type Lowlight = ReturnType<typeof import('lowlight').createLowlight>

let lowlightPromise: Promise<Lowlight> | undefined

function loadLowlight() {
  if (!lowlightPromise) {
    lowlightPromise = import('lowlight').then(({ common, createLowlight }) => createLowlight(common))
  }
  return lowlightPromise
}

export async function highlightCode(code: string, languageHint: string) {
  const lowlight = await loadLowlight()
  const javaSpecific = /\b(?:System\.out\.(?:print|println)|public\s+static\s+void\s+main\s*\()\b/.test(code)
  const result = languageHint && lowlight.registered(languageHint)
    ? lowlight.highlight(languageHint, code)
    : javaSpecific
      ? lowlight.highlight('java', code)
      : lowlight.highlightAuto(code)
  const root = result as unknown as HighlightNode
  return {
    language: root.data?.language ?? 'plaintext',
    nodes: root.children ?? [],
  }
}
