import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ScheduleUndoButton } from './ScheduleUndoButton';
import { SchedulePostButton } from './SchedulePostButton';
import type { useScheduleApproval } from '@/hooks/useScheduleApproval';

interface LiveStatusBadgeProps {
  isPublished: boolean;
  isPublishing: boolean;
  hasPendingChanges: boolean;
  pendingCount?: number;
  onGoLive: () => void;
  onUpdate: () => void;
  lastStatusChangedAt?: string | null;
  lastStatusChangedByName?: string | null;
  lastStatusAction?: string | null;
  scheduleId?: string | null;
  /** Changes when shifts change (refreshes Undo). */
  shiftsVersion?: unknown;
  onRestored?: () => void;
  approval?: ReturnType<typeof useScheduleApproval> | null;
}

export function LiveStatusBadge(props: LiveStatusBadgeProps) {
  return (
    <div className="flex items-start gap-2">
      <ScheduleUndoButton
        scheduleId={props.scheduleId}
        isPublished={props.isPublished}
        version={props.shiftsVersion}
        onChanged={props.onRestored}
        className="h-[46px] w-[46px] rounded-lg border border-border"
      />
      <StatusControl {...props} />
    </div>
  );
}

/** Desktop toolbar controls match the week back/forward nav pill: 40px arrows + py-0.5 + 1px border = 46px, 12px radius. */
const TOOLBAR_BTN = "h-[46px] rounded-lg";
/** Status text on its own line under Post / Update / Live: right-aligned, small, gray. */
const STATUS_LINE = "mt-1.5 text-right text-[10px] leading-none text-muted-foreground whitespace-nowrap hidden md:inline";

function StatusControl({ 
  isPublished, 
  isPublishing, 
  hasPendingChanges,
  pendingCount = 0,
  onGoLive,
  onUpdate,
  lastStatusChangedAt,
  lastStatusChangedByName,
  lastStatusAction,
  approval,
  onRestored,
}: LiveStatusBadgeProps) {
  
  // Format the status info for tooltip
  const getStatusInfo = () => {
    if (!lastStatusChangedAt || !lastStatusAction) return null;
    
    const timeAgo = formatDistanceToNow(new Date(lastStatusChangedAt), { addSuffix: true });
    const actionLabel = lastStatusAction === 'published' ? 'Published' 
      : lastStatusAction === 'updated' ? 'Updated'
      : lastStatusAction === 'withdrawn' ? 'Withdrawn'
      : lastStatusAction;
    
    const byName = lastStatusChangedByName || 'Unknown';
    
    return { timeAgo, actionLabel, byName };
  };

  const statusInfo = getStatusInfo();
  
  // State 1: Not posted - the one Post control
  if (!isPublished) {
    // If it was withdrawn, show who did it
    if (statusInfo && lastStatusAction === 'withdrawn') {
      return (
        <div className="flex flex-col items-end">
          <SchedulePostButton approval={approval} onPost={onGoLive} isPublishing={isPublishing} onChanged={onRestored} className={TOOLBAR_BTN} />
          <Tooltip>
            <TooltipTrigger asChild>
              <span className={STATUS_LINE}>
                Withdrawn by {statusInfo.byName}
              </span>
            </TooltipTrigger>
            <TooltipContent>
              <p>{statusInfo.actionLabel} {statusInfo.timeAgo}</p>
            </TooltipContent>
          </Tooltip>
        </div>
      );
    }
    
    return (
      <SchedulePostButton approval={approval} onPost={onGoLive} isPublishing={isPublishing} onChanged={onRestored} className={TOOLBAR_BTN} />
    );
  }

  // State 2: Published with pending changes - show "Update" button
  if (hasPendingChanges) {
    return (
      <div className="flex flex-col items-end">
        <Button 
          onClick={onUpdate} 
          disabled={isPublishing}
          variant="outline"
          className={`${TOOLBAR_BTN} border border-amber-500 text-amber-500 hover:bg-amber-500/10 hover:text-amber-500`}
        >
          {isPublishing ? (
            <>
              <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
              Updating...
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4 mr-2" />
              Update{pendingCount > 0 ? ` · ${pendingCount}` : ''}
            </>
          )}
        </Button>
        {statusInfo && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className={STATUS_LINE}>
                {statusInfo.actionLabel} by {statusInfo.byName}
              </span>
            </TooltipTrigger>
            <TooltipContent>
              <p>{statusInfo.timeAgo}</p>
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    );
  }

  // State 3: Published with no changes - show "LIVE" badge with status info
  return (
    <div className="relative flex flex-col items-end">
      <div className="relative inline-flex h-[46px] items-center gap-1.5 px-3 bg-red-500/10 border-2 border-red-500 rounded-lg">
        <span className="relative flex items-end gap-[2px] h-3">
          <span className="w-[3px] bg-red-500 rounded-sm animate-wifi-bar-1" style={{ height: '25%' }}></span>
          <span className="w-[3px] bg-red-500 rounded-sm animate-wifi-bar-2" style={{ height: '50%' }}></span>
          <span className="w-[3px] bg-red-500 rounded-sm animate-wifi-bar-3" style={{ height: '75%' }}></span>
          <span className="w-[3px] bg-red-500 rounded-sm animate-wifi-bar-4" style={{ height: '100%' }}></span>
        </span>
        <span className="font-semibold text-red-500 uppercase tracking-wide text-xs">Live</span>
      </div>
      {statusInfo && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className={`absolute right-0 top-full ${STATUS_LINE}`}>
              {statusInfo.actionLabel} by {statusInfo.byName}
            </span>
          </TooltipTrigger>
          <TooltipContent>
            <p>{statusInfo.timeAgo}</p>
          </TooltipContent>
        </Tooltip>
      )}

    </div>
  );
}

