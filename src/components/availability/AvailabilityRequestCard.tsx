import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { getDisplayName } from "@/utils/displayName";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogHeader } from "@/components/ui/app-dialog";
import { Check, X, Clock, Pencil, Trash2, ChevronDown } from "lucide-react";
import type { AvailabilityRequest } from "@/hooks/useAvailabilityData";
import { useLocationTimezone } from "@/hooks/useLocationTimezone";
import { isAutoDeniedRequest } from "@/lib/timeOffAutoDeny";

interface AvailabilityRequestCardProps {
  request: AvailabilityRequest;
  canApproveRequests: boolean;
  userId: string | undefined;
  formatTimeScope: (r: AvailabilityRequest) => string;
  formatDayOfWeek: (r: AvailabilityRequest) => string;
  formatRequestedDate: (createdAt: string) => string;
  onSetStatus: (requestId: string, status: string) => void;
  onEdit: (request: AvailabilityRequest) => void;
  onEmployeeEdit: (request: AvailabilityRequest) => void;
  onDelete: (requestId: string) => void;
  /** Approval chain (0155): false when the signed-in user may not approve/deny this request. Default true. */
  canReview?: boolean;
  /** Plain hint shown when canReview is false, e.g. "Needs approval from an admin". */
  reviewHint?: string | null;
  /** RC-147: "Submitted at Sewell" when the request came from another of the person's stores. */
  storeLabel?: string | null;
  /** RC-147: "Approved at Sewell by Desiree Martinez". */
  decisionLabel?: string | null;
}

export function AvailabilityRequestCard({
  request,
  canApproveRequests,
  userId,
  formatTimeScope,
  formatDayOfWeek,
  formatRequestedDate,
  onSetStatus,
  onEdit,
  onEmployeeEdit,
  onDelete,
  canReview = true,
  reviewHint = null,
  storeLabel = null,
  decisionLabel = null,
}: AvailabilityRequestCardProps) {
  const [notesOpen, setNotesOpen] = useState(false);
  const { formatStore } = useLocationTimezone(); // store-time display (was hard-coded Pacific)
  const statusLabel = request.status.charAt(0).toUpperCase() + request.status.slice(1);
  const noteText = (request.notes || "").trim();
  const NOTE_PREVIEW_LIMIT = 40;
  const noteIsLong = noteText.length > NOTE_PREVIEW_LIMIT;
  const notePreview = noteIsLong ? `${noteText.slice(0, NOTE_PREVIEW_LIMIT).trim()}…` : noteText;

  const StatusButton = (
    <div className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer hover:opacity-80 ${
      request.status === "approved"
        ? "bg-primary text-primary-foreground"
        : request.status === "denied"
        ? "bg-destructive text-destructive-foreground"
        : request.status === "withdrawn"
        ? "border border-dashed border-input bg-muted text-muted-foreground line-through"
        : "border border-input bg-background hover:bg-accent"
    }`}>
      {statusLabel}
      <ChevronDown className="h-3 w-3 opacity-60" />
    </div>
  );

  const isWithdrawn = request.status === "withdrawn";
  const withdrawnAt = (request as any).withdrawn_at as string | null | undefined;
  const wasStatus = (request as any).status_before_withdraw as string | null | undefined;
  const StatusDropdownItems = isWithdrawn ? (
    <DropdownMenuLabel className="text-xs text-muted-foreground font-normal max-w-[240px]">
      Withdrawn{withdrawnAt ? ` ${formatStore(withdrawnAt, "MMM d, h:mm a")}` : ""}
      {wasStatus ? ` (was ${wasStatus})` : ""}. A new request is needed.
    </DropdownMenuLabel>
  ) : canApproveRequests ? (
    <>
      <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
        Set Status
      </DropdownMenuLabel>
      {request.status !== "pending" && (
        <DropdownMenuItem onClick={() => onSetStatus(request.id, "pending")} className="gap-2">
          <Clock className="h-4 w-4 text-muted-foreground" />
          <span>Pending</span>
        </DropdownMenuItem>
      )}
      {canReview && request.status !== "approved" && (
        <DropdownMenuItem onClick={() => onSetStatus(request.id, "approved")} className="gap-2">
          <Check className="h-4 w-4 text-green-500" />
          <span>Approved</span>
        </DropdownMenuItem>
      )}
      {canReview && request.status !== "denied" && (
        <DropdownMenuItem onClick={() => onSetStatus(request.id, "denied")} className="gap-2">
          <X className="h-4 w-4 text-destructive" />
          <span>Denied</span>
        </DropdownMenuItem>
      )}
      {!canReview && (
        <DropdownMenuLabel className="text-xs text-muted-foreground font-normal max-w-[240px]">
          {reviewHint || "You can't approve or deny this request"}
        </DropdownMenuLabel>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => onEdit(request)} className="gap-2">
        <Pencil className="h-4 w-4 text-muted-foreground" />
        <span>Edit Request</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={() => onDelete(request.id)}
        className="gap-2 text-destructive focus:text-destructive focus:bg-destructive/10"
      >
        <Trash2 className="h-4 w-4" />
        <span>Withdraw</span>
      </DropdownMenuItem>
    </>
  ) : (
    request.user_id === userId && request.status === "pending" ? (
      <>
        <DropdownMenuItem
          onClick={() => onDelete(request.id)}
          className="gap-2 text-destructive focus:text-destructive focus:bg-destructive/10"
        >
          <Trash2 className="h-4 w-4" />
          <span>Withdraw</span>
        </DropdownMenuItem>
      </>
    ) : null
  );

  // Blackout / past-cutoff auto-deny (Dec 16): say it was automatic, not a manager's denial.
  const autoDenied = isAutoDeniedRequest(request);
  const AutoDeniedLine = autoDenied ? (
    <div
      className="mt-1 inline-flex items-center rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive"
      data-testid="request-auto-denied-label"
      title={request.denial_reason || undefined}
    >
      Auto-denied{request.denial_reason?.includes("blackout") ? " · blackout date" : ""}
    </div>
  ) : null;

  const StoreLine = storeLabel || decisionLabel ? (
    <>
      {storeLabel && <div className="text-[11px] text-muted-foreground italic truncate" data-testid="request-store-label">{storeLabel}</div>}
      {decisionLabel && <div className="text-[11px] text-muted-foreground truncate" data-testid="request-decision-label" title={decisionLabel}>{decisionLabel}</div>}
    </>
  ) : null;

  const NoteCell = noteText ? (
    noteIsLong ? (
      <button
        type="button"
        onClick={() => setNotesOpen(true)}
        className="text-sm text-muted-foreground italic text-left hover:text-foreground transition-colors line-clamp-2 underline-offset-2 hover:underline"
        title="Click to read full reason"
      >
        "{notePreview}"
      </button>
    ) : (
      <span className="text-sm text-muted-foreground italic line-clamp-2">"{notePreview}"</span>
    )
  ) : (
    <span className="text-xs text-muted-foreground/50">—</span>
  );

  return (
    <>
    <div className="flex border rounded-lg overflow-hidden hover:border-primary/30 transition-colors">
      {/* Left: Requested date */}
      <div className="w-24 shrink-0 bg-muted/30 p-3 flex flex-col items-center justify-center border-r text-center">
        <div className="text-[10px] text-muted-foreground/70 uppercase tracking-wide font-medium">
          Requested
        </div>
        <div className="text-sm font-medium mt-0.5">
          {formatRequestedDate(request.created_at)}
        </div>
      </div>

      {/* Right: Main content */}
      <div className="flex-1 p-3 min-w-0">
        {/* Mobile layout */}
        <div className="md:hidden">
          <div className="font-medium truncate">
            {canApproveRequests ? getDisplayName(request.profiles.full_name, request.profiles.nickname) : "You"}
          </div>
          {StoreLine}
          {AutoDeniedLine}
          <div className="mt-1">
            <div className="text-xs text-muted-foreground font-medium">
              {formatDayOfWeek(request)}
            </div>
            <div className="font-semibold text-primary flex items-baseline gap-2 flex-wrap">
              <span>{formatTimeScope(request)}</span>
              <span className="text-foreground">• {request.hours_requested}h</span>
            </div>
          </div>
          {noteText && (
            <div className="mt-2">{NoteCell}</div>
          )}
          <div className="flex items-center justify-between mt-2">
            <Badge
              variant={request.request_type === "paid" ? "default" : "secondary"}
              className="text-xs px-2 py-0.5"
            >
              {request.request_type === "paid" ? "Paid" : "Unpaid"}
            </Badge>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-md">
                  {StatusButton}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {StatusDropdownItems}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Tablet+ layout */}
        <div className="hidden md:flex items-center justify-between gap-2">
          <div className="flex-1 min-w-0 flex flex-row items-center gap-4">
            <div className="w-32 lg:w-48 shrink-0 min-w-0">
              <div className="font-medium truncate">
                {canApproveRequests ? getDisplayName(request.profiles.full_name, request.profiles.nickname) : "You"}
              </div>
              {StoreLine}
              {AutoDeniedLine}
            </div>
            <div className="font-semibold text-primary w-56 lg:w-72 shrink-0">
              <div className="text-xs text-muted-foreground font-medium mb-0.5">
                {formatDayOfWeek(request)}
              </div>
              <div className="flex items-baseline gap-2 flex-wrap">
                <span>{formatTimeScope(request)}</span>
                <span className="text-foreground">• {request.hours_requested}h</span>
              </div>
            </div>
            <div className="hidden lg:flex flex-1 min-w-0 pr-2">
              {NoteCell}
            </div>
            <div className="flex items-center gap-3 text-sm text-muted-foreground shrink-0">
              <Badge
                variant={request.request_type === "paid" ? "default" : "secondary"}
                className="text-xs px-2 py-0.5"
              >
                {request.request_type === "paid" ? "Paid" : "Unpaid"}
              </Badge>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-md">
                  {StatusButton}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {StatusDropdownItems}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
    </div>

    <Dialog open={notesOpen} onOpenChange={setNotesOpen}>
      <AppDialogContent>
        <AppDialogHeader>
          <DialogTitle>Request Reason</DialogTitle>
        </AppDialogHeader>
        <AppDialogBody>
        <p className="text-sm text-foreground whitespace-pre-wrap">{noteText}</p>
        </AppDialogBody>
      </AppDialogContent>
    </Dialog>
    </>
  );
}
