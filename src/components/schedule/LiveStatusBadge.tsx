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

/** Small dot that blinks; holds still when the device asks for reduced motion. */
export function LiveDot({ className = "bg-green-300" }: { className?: string }) {
  return (
    <span className="relative flex h-2 w-2" aria-hidden="true">
      <span className={`absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping motion-reduce:animate-none ${className}`} />
      <span className={`relative inline-flex h-2 w-2 rounded-full ${className}`} />
    </span>
  );
}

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
          className={`${TOOLBAR_BTN} border border-yellow-400 bg-yellow-400 text-yellow-950 hover:bg-yellow-500 hover:text-yellow-950`}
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
      <div className="relative inline-flex h-[46px] items-center gap-2 px-4 bg-green-600 rounded-lg">
        <LiveDot className="bg-green-200" />
        <span className="font-semibold text-white uppercase tracking-wide text-xs">Live</span>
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

