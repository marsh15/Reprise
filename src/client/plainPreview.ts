// The sidebar shows the start of the latest message as one line of plain text, so Markdown syntax and citation markers are removed.
export function plainPreview(text: string) {
  return text
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)?/g, '$1') // links and images keep their text
    .replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, '') // citation markers
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
    .replace(/(\*\*|\*|~~|`)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/(?<!\w)(__|_)(?=\S)([^\n]*?\S)\1(?!\w)/g, '$2') // _emphasis_, but not snake_case
    .replace(/\|/g, ' ')
    .replace(/(?:^|\s):?-{3,}:?(?=\s|$)/g, ' ') // table separator rows
    .replace(/\s+/g, ' ')
    .trim();
}
