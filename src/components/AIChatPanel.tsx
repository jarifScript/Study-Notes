import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Bot, Check, Copy, Send, Sparkles, X } from 'lucide-react'
import { highlightCode, type HighlightNode } from '../lib/codeHighlight'
import { supabase } from '../lib/supabase'

type ChatMessage = { role: 'user' | 'assistant'; content: string }

const codeLanguageNames: Record<string, string> = {
  bash: 'Bash',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  css: 'CSS',
  go: 'Go',
  html: 'HTML',
  java: 'Java',
  javascript: 'JavaScript',
  json: 'JSON',
  jsx: 'JSX',
  kotlin: 'Kotlin',
  plaintext: 'Plain text',
  python: 'Python',
  rust: 'Rust',
  sh: 'Shell',
  sql: 'SQL',
  ts: 'TypeScript',
  tsx: 'TSX',
  typescript: 'TypeScript',
  xml: 'XML',
  yaml: 'YAML',
}

const codeLanguages = new Set([
  'bash', 'c', 'cpp', 'csharp', 'css', 'go', 'html', 'java', 'javascript',
  'json', 'jsx', 'kotlin', 'python', 'rust', 'sh', 'sql', 'text', 'ts',
  'tsx', 'typescript', 'xml', 'yaml',
])

function renderHighlightNodes(nodes: HighlightNode[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`
    if (node.type === 'text') return node.value ?? ''
    const className = node.properties?.className
      ?.filter((name) => /^hljs-[\w-]+$/.test(name))
      .join(' ')
    return (
      <span className={className || undefined} key={key}>
        {renderHighlightNodes(node.children ?? [], key)}
      </span>
    )
  })
}

function getLanguageLabel(language: string) {
  return codeLanguageNames[language] ?? language.charAt(0).toUpperCase() + language.slice(1)
}

function AssistantCodeBlock({ code, languageHint }: { code: string; languageHint: string }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [highlighted, setHighlighted] = useState<{ language: string; nodes: HighlightNode[] } | null>(null)
  const [highlightError, setHighlightError] = useState(false)

  useEffect(() => {
    let active = true
    void highlightCode(code, languageHint).then((result) => {
      if (active) setHighlighted(result)
    }).catch((error: unknown) => {
      console.error('Could not highlight AI code block:', error)
      if (active) {
        setHighlightError(true)
        setHighlighted({ language: languageHint || 'plaintext', nodes: [{ type: 'text', value: code }] })
      }
    })
    return () => { active = false }
  }, [code, languageHint])

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code)
      setCopyState('copied')
    } catch (error) {
      console.error('Could not copy AI code block:', error)
      setCopyState('failed')
    }
  }

  const displayLanguage = highlighted?.language || languageHint || 'plaintext'

  return (
    <div className="ai-chat-code-block">
      <div className="ai-chat-code-header">
        <span>{getLanguageLabel(displayLanguage)}</span>
        <div className="ai-chat-code-actions">
          {highlightError && <span className="ai-chat-copy-status" role="status">Highlighting unavailable</span>}
          {copyState !== 'idle' && <span className="ai-chat-copy-status" role={copyState === 'failed' ? 'alert' : 'status'}>
            {copyState === 'copied' ? 'Copied' : 'Could not copy'}
          </span>}
          <button className="ai-chat-code-copy" type="button" onClick={() => void copyCode()} aria-label="Copy code" title="Copy code">
            {copyState === 'copied' ? <Check size={14} /> : <Copy size={14} />}
            <span>Copy</span>
          </button>
        </div>
      </div>
      <pre><code>{renderHighlightNodes(highlighted?.nodes ?? [{ type: 'text', value: code }], 'highlight')}</code></pre>
    </div>
  )
}

function renderInlineFormatting(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={index}>{part.slice(1, -1)}</code>
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={index}>{renderInlineFormatting(part.slice(2, -2))}</strong>
    }
    return part
  })
}

function splitTableRow(line: string) {
  const row = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return row.split('|').map((cell) => cell.replace(/\\\|/g, '|').trim())
}

function isTableSeparator(line: string) {
  const cells = splitTableRow(line)
  return cells.length > 1 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

function renderAssistantContent(content: string): ReactNode[] {
  const blocks: ReactNode[] = []
  let paragraphLines: string[] = []
  let listItems: string[] = []
  let listType: 'ordered' | 'unordered' | null = null

  function flushParagraph() {
    if (!paragraphLines.length) return
    blocks.push(<p key={`paragraph-${blocks.length}`}>{renderInlineFormatting(paragraphLines.join(' '))}</p>)
    paragraphLines = []
  }

  function flushList() {
    if (!listType) return
    const items = listItems.map((item, index) => <li key={index}>{renderInlineFormatting(item)}</li>)
    blocks.push(listType === 'ordered'
      ? <ol key={`list-${blocks.length}`}>{items}</ol>
      : <ul key={`list-${blocks.length}`}>{items}</ul>)
    listItems = []
    listType = null
  }

  const lines = content.replace(/\r\n?/g, '\n').split('\n')
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const rawLine = lines[lineIndex]
    const line = rawLine.trim()

    if (line.startsWith('```')) {
      flushList()
      flushParagraph()

      const opening = line.slice(3).trimStart()
      const firstSpace = opening.search(/\s/)
      const candidateLanguage = firstSpace < 0 ? opening : opening.slice(0, firstSpace)
      const language = codeLanguages.has(candidateLanguage.toLowerCase())
        ? candidateLanguage.toLowerCase()
        : ''
      let firstCodeLine = language
        ? firstSpace < 0 ? '' : opening.slice(firstSpace).trimStart()
        : opening
      const codeLines: string[] = []
      let trailingText = ''
      let closingFence = firstCodeLine.indexOf('```')

      if (closingFence >= 0) {
        trailingText = firstCodeLine.slice(closingFence).replace(/^`+/, '').trim()
        firstCodeLine = firstCodeLine.slice(0, closingFence)
      }
      if (firstCodeLine) codeLines.push(firstCodeLine)

      if (closingFence < 0) {
        for (let codeIndex = lineIndex + 1; codeIndex < lines.length; codeIndex++) {
          const codeLine = lines[codeIndex]
          closingFence = codeLine.indexOf('```')
          if (closingFence >= 0) {
            codeLines.push(codeLine.slice(0, closingFence))
            trailingText = codeLine.slice(closingFence).replace(/^`+/, '').trim()
            lineIndex = codeIndex
            break
          }
          codeLines.push(codeLine)
          lineIndex = codeIndex
        }
      }

      blocks.push(
        <AssistantCodeBlock
          code={codeLines.join('\n')}
          key={`code-${blocks.length}`}
          languageHint={language}
        />,
      )
      if (trailingText) paragraphLines.push(trailingText)
      continue
    }

    if (line.includes('|') && lineIndex + 1 < lines.length && isTableSeparator(lines[lineIndex + 1])) {
      flushList()
      flushParagraph()
      const headers = splitTableRow(line)
      const rows: string[][] = []
      let rowIndex = lineIndex + 2
      while (rowIndex < lines.length && lines[rowIndex].trim().includes('|') && !isTableSeparator(lines[rowIndex])) {
        rows.push(splitTableRow(lines[rowIndex]))
        rowIndex++
      }
      blocks.push(
        <div className="ai-chat-table-wrap" key={`table-${blocks.length}`}>
          <table>
            <thead>
              <tr>{headers.map((header, index) => <th key={index} scope="col">{renderInlineFormatting(header)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, rowNumber) => (
                <tr key={rowNumber}>
                  {headers.map((_, columnIndex) => (
                    <td key={columnIndex}>{renderInlineFormatting(row[columnIndex] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      lineIndex = rowIndex - 1
      continue
    }

    const unorderedItem = line.match(/^[-*•]\s+(.+)$/)
    const orderedItem = line.match(/^\d+[.)]\s+(.+)$/)
    const item = orderedItem?.[1] ?? unorderedItem?.[1]

    if (item) {
      flushParagraph()
      const nextListType = orderedItem ? 'ordered' : 'unordered'
      if (listType && listType !== nextListType) flushList()
      if (!listType) listType = nextListType
      listItems.push(item)
    } else {
      flushList()
      if (line) paragraphLines.push(line)
      else flushParagraph()
    }
  }

  flushList()
  flushParagraph()
  return blocks
}

export function AIChatPanel({ subjectId, chapterId, messages, onMessagesChange, onClose }: {
  subjectId: string
  chapterId: string
  messages: ChatMessage[]
  onMessagesChange: (messages: ChatMessage[]) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || sending) return
    if (!supabase) {
      setError('AI চ্যাট চালু করা যায়নি।')
      return
    }

    const nextMessages = [...messages, { role: 'user' as const, content }]
    onMessagesChange(nextMessages)
    setDraft('')
    setError('')
    setSending(true)
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('ai-chat', {
        body: { subjectId, chapterId, messages: nextMessages.slice(-10) },
      })
      if (invokeError) {
        let message = invokeError.message
        if ('context' in invokeError && invokeError.context instanceof Response) {
          try {
            const body: unknown = await invokeError.context.clone().json()
            if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
              message = body.error
            }
          } catch {
            // Keep the function error message when the response is not JSON.
          }
        }
        throw new Error(message)
      }
      if (typeof data?.reply !== 'string' || !data.reply.trim()) {
        throw new Error('AI থেকে উত্তর পাওয়া যায়নি।')
      }
      onMessagesChange([...nextMessages, { role: 'assistant', content: data.reply.trim() }])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'প্রশ্ন পাঠানো যায়নি। আবার চেষ্টা করুন।')
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="ai-chat-panel" id="ai-chat-panel" role="dialog" aria-modal="true" aria-labelledby="ai-chat-title">
      <header className="ai-chat-header">
        <span className="ai-chat-avatar"><Bot size={20} /></span>
        <div>
          <h2 id="ai-chat-title">AI সহকারী</h2>
          <p>শুধু এই অধ্যায়ের নোট থেকে উত্তর</p>
        </div>
        <button className="icon-button ai-chat-close" type="button" onClick={onClose} aria-label="চ্যাট বন্ধ করুন"><X size={19} /></button>
      </header>

      <div className="ai-chat-messages" role="log" aria-live="polite">
        {!messages.length ? <div className="ai-chat-welcome">
          <span className="ai-chat-welcome-icon"><Sparkles size={21} /></span>
          <h3>এই বিষয় নিয়ে প্রশ্ন করুন</h3>
          <p>আপনার প্রশ্নের উত্তর শুধু এই অধ্যায়ের সংরক্ষিত প্রশ্ন-উত্তর থেকে দেওয়া হবে।</p>
        </div> : messages.map((message, index) => (
          <div className={`ai-chat-message ${message.role}${message.role === 'assistant' && message.content.includes('```') ? ' with-code' : ''}`} key={`${index}-${message.role}`}>
            {message.role === 'assistant' ? renderAssistantContent(message.content) : message.content}
          </div>
        ))}
        {sending && <p className="ai-chat-status" role="status">উত্তর তৈরি হচ্ছে…</p>}
        {error && <p className="ai-chat-error" role="alert">{error}</p>}
      </div>

      <form className="ai-chat-composer" onSubmit={(event) => void sendMessage(event)}>
        <label className="sr-only" htmlFor="ai-chat-message">আপনার প্রশ্ন লিখুন</label>
        <textarea id="ai-chat-message" rows={2} maxLength={4000} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="আপনার প্রশ্ন লিখুন…" disabled={sending} />
        <button className="ai-chat-send" type="submit" disabled={sending || !draft.trim()} aria-label="প্রশ্ন পাঠান"><Send size={17} /></button>
        <p>উত্তর পেতে AI-কে আপনার প্রশ্ন ও এই বিষয়ের নোট পাঠানো হবে।</p>
      </form>
    </section>
  )
}
