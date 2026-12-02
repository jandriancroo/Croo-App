import { useState } from 'react';
import { Bookmark, Check, Pin, Settings2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { useTheoSavedComparisons, type SavedComparison } from '@/hooks/useTheoSavedComparisons';

export function SaveComparisonButton({ title, prompt }: { title: string; prompt: string }) {
  const saved = useTheoSavedComparisons();
  const item = saved.items.find(s => s.prompt === prompt.trim());
  return <div className="flex shrink-0 items-center gap-1">
    <Button variant="ghost" size="icon" aria-label={item ? 'Dashboard saved' : 'Save dashboard'} title={item ? 'Dashboard saved' : 'Save dashboard'} disabled={!!item || saved.pending || saved.isLoading}
      onClick={() => { void saved.change({ kind: 'save', title, prompt }).catch(() => {}); }}>
      {item ? <Check className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
    </Button>
    {item && <Button variant="ghost" size="icon" aria-label={item.pinned ? 'Unpin dashboard' : 'Pin dashboard'} title={item.pinned ? 'Unpin dashboard' : 'Pin dashboard'} aria-pressed={item.pinned} disabled={saved.pending}
      className={item.pinned ? 'text-primary' : 'text-muted-foreground'} onClick={() => { void saved.change({ kind: 'update', id: item.id, values: { pinned: !item.pinned } }).catch(() => {}); }}><Pin className="h-4 w-4" /></Button>}
  </div>;
}
function SavedRow({ item, change, pending }: { item: SavedComparison; change: ReturnType<typeof useTheoSavedComparisons>['change']; pending: boolean }) {
  const [title, setTitle] = useState(item.title);
  return <div className="flex items-center gap-1 border-b border-border py-2">
    <Input aria-label={`Rename ${item.title}`} value={title} maxLength={80} onChange={e => setTitle(e.target.value)} className="min-w-0 flex-1" />
    <Button size="icon" variant="ghost" aria-label={`Save name for ${item.title}`} title="Save name" disabled={pending || !title.trim() || title === item.title} onClick={() => { void change({ kind: 'update', id: item.id, values: { title: title.trim() } }).catch(() => {}); }}><Check className="h-4 w-4" /></Button>
    <Button size="icon" variant="ghost" aria-label={`${item.pinned ? 'Unpin' : 'Pin'} ${item.title}`} title={item.pinned ? 'Unpin' : 'Pin'} aria-pressed={item.pinned} disabled={pending} className={item.pinned ? 'text-primary' : 'text-muted-foreground'} onClick={() => { void change({ kind: 'update', id: item.id, values: { pinned: !item.pinned } }).catch(() => {}); }}><Pin className="h-4 w-4" /></Button>
    <Button size="icon" variant="ghost" aria-label={`Delete ${item.title}`} title="Delete dashboard" disabled={pending} onClick={() => { void change({ kind: 'delete', id: item.id }).catch(() => {}); }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
  </div>;
}
export function TheoSavedComparisons({ onAsk, disabled }: { onAsk: (prompt: string) => void; disabled?: boolean }) {
  const saved = useTheoSavedComparisons();
  const [open, setOpen] = useState(false);
  if (!saved.items.length) return null;
  return <div className="w-full max-w-[420px]">
    <div className="flex max-w-full items-center gap-1 overflow-x-auto py-1">
      {saved.items.filter(s => s.pinned).map(item => <Button key={item.id} variant="secondary" size="sm" disabled={disabled} className="max-w-[180px] shrink-0" title={item.title} onClick={() => onAsk(item.prompt)}><Pin className="mr-1 h-3 w-3 shrink-0" /><span className="truncate">{item.title}</span></Button>)}
      <Button variant="secondary" size="icon" className="shrink-0" aria-label="Manage saved dashboards" title="Manage saved dashboards" onClick={() => setOpen(true)}><Settings2 className="h-4 w-4" /></Button>
    </div>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" className="z-[1000000001] max-h-[70dvh] overflow-y-auto">
        <SheetHeader><SheetTitle>Saved dashboards</SheetTitle><SheetDescription>{saved.items.length} / 20 saved</SheetDescription></SheetHeader>
        <div className="mx-auto mt-3 max-w-lg">{saved.items.map(item => <SavedRow key={item.id} item={item} change={saved.change} pending={saved.pending} />)}</div>
      </SheetContent>
    </Sheet>
  </div>;
}