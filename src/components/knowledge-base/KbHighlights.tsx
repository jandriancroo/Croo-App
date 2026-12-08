import { highlightSegments } from '@/lib/knowledgeBase';
export function KbHighlights({ text }: { text: string }) {
  return <>{highlightSegments(text).map((part, i) => part.marked ? <mark key={i} className="rounded-sm bg-primary/15 text-foreground">{part.text}</mark> : part.text)}</>;
}
