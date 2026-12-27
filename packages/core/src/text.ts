// Turns Markdown replies and questions into text that sounds right read aloud (READ-003, READ-025).

// Readable blocks of a Markdown reply: code, tables and rules dropped, syntax that sounds bad read aloud stripped.
function proseBlocks(markdown: string): { heading: boolean; text: string }[] {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, "\n\n")
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((b) => b && !b.startsWith("|") && !/^([-*_]\s*){3,}$/.test(b) && /[a-z]/i.test(b))
    .map((b) => ({ heading: /^#{1,6}\s/.test(b), text: speakable(b.replace(/^#{1,6}\s+/, "")) }))
    .filter((b) => b.text)
}

export function firstParagraph(markdown: string): string | undefined {
  return proseBlocks(markdown).find((b) => !b.heading)?.text
}

// The whole reply, one paragraph per line: Piper speaks each line as soon as it is synthesized.
export function wholeReply(markdown: string): string {
  return proseBlocks(markdown)
    .map((b) => (b.heading && !/[.!?:]$/.test(b.text) ? `${b.text}.` : b.text))
    .join("\n")
}

// The finished paragraphs of a message still being written, as wholeReply will give them once it is whole; ""
// until a second paragraph begins (READ-042). A code block cut in two is dropped like a whole one.
export function writtenSoFar(markdown: string): string {
  if (!wholeReply(markdown).includes("\n")) return ""
  const last = [...markdown.matchAll(/\n\s*\n(?=\S)/g)].at(-1)
  return last ? wholeReply(markdown.slice(0, last.index)) : ""
}

// The question tool's mark on the answer it recommends, at the end of the label.
const RECOMMENDED = /\s*\(recommended\)\s*$/i

// An offered answer of a question, as its dialog shows it.
export interface Answer {
  label: string
  description?: string
}

// A question as read aloud (READ-025): the question, then each answer marked "(Recommended)" as its
// label and description, the first after "Recommended:", one paragraph each; just the question when
// none is marked.
export function questionReading(question: string, answers: readonly Answer[]): string | undefined {
  const text = wholeReply(question)
  if (!text) return undefined
  const sentence = (part: string) => (part && !/[.!?]$/.test(part) ? `${part}.` : part)
  const marked = answers
    .filter((answer) => RECOMMENDED.test(answer.label))
    .map((answer) => {
      const label = speakable(answer.label.replace(RECOMMENDED, "")).replace(/[.!?:;,]+$/, "")
      return [sentence(label), sentence(speakable(answer.description ?? ""))].filter(Boolean).join(" ")
    })
    .filter(Boolean)
  return [text, ...marked.map((line, i) => (i === 0 ? `Recommended: ${line}` : line))].join("\n")
}

// Said for a question in a session that isn't read automatically, or in a subagent (READ-017, READ-018).
export function announcement(title: unknown): string {
  const name = typeof title === "string" ? speakable(title).replace(/[.!?:;,]+$/, "") : ""
  return name ? `${name} has a question.` : "A session has a question."
}

// One block as plain sentences: Markdown and HTML syntax stripped, bare links named.
function speakable(block: string): string {
  return block
    .replace(/<[^>]+>/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "a link")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__|\*|_|~~)(\S[\s\S]*?\S|\S)\1/g, "$2")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, i, lines) => (i < lines.length - 1 && !/[.!?:;,]$/.test(line) ? `${line}.` : line))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
}
