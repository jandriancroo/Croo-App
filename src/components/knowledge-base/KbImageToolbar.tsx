import { ArrowDown, ArrowUp, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import type { KbImageAlign, KbImageOptions, KbImageSize } from '@/lib/kbImageLayout';

interface KbImageToolbarProps {
  options: KbImageOptions;
  canUndo: boolean;
  disabled?: boolean;
  onSize: (size: KbImageSize) => void;
  onAlign: (align: KbImageAlign) => void;
  onMove: (direction: 'up' | 'down') => void;
  onUndo: () => void;
}

export function KbImageToolbar({ options, canUndo, disabled, onSize, onAlign, onMove, onUndo }: KbImageToolbarProps) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border bg-muted/30 p-2" aria-label="Image layout controls">
      <SegmentedControl<KbImageSize>
        aria-label="Image size"
        value={options.size || 'medium'}
        onValueChange={onSize}
        options={[{ value: 'small', label: 'S' }, { value: 'medium', label: 'M' }, { value: 'full', label: 'Full' }]}
        className="h-11"
        itemClassName="min-h-11 min-w-11"
      />
      <SegmentedControl<KbImageAlign>
        aria-label="Image side"
        value={options.align || 'right'}
        onValueChange={onAlign}
        options={[
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Center' },
          { value: 'right', label: 'Right' },
          { value: 'auto', label: 'Alternate' },
        ]}
        className="h-11"
        itemClassName="min-h-11"
      />
      <Button type="button" variant="outline" className="min-h-11" disabled={disabled} onClick={() => onMove('up')}>
        <ArrowUp className="mr-1 h-4 w-4" />Move up
      </Button>
      <Button type="button" variant="outline" className="min-h-11" disabled={disabled} onClick={() => onMove('down')}>
        <ArrowDown className="mr-1 h-4 w-4" />Move down
      </Button>
      <Button type="button" variant="ghost" className="min-h-11" disabled={disabled || !canUndo} onClick={onUndo}>
        <Undo2 className="mr-1 h-4 w-4" />Undo layout change
      </Button>
    </div>
  );
}
