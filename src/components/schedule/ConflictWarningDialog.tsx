import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle } from "lucide-react";
import { format, parseISO } from "date-fns";
import { isTemporaryAvailabilityRequest } from "@/lib/temporaryAvailability";
import { formatTime12h } from "@/types/availability";

interface ConflictWarningDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  conflicts: Array<{
    employeeName: string;
    date: string;
    requestType: string;
    timeScope: string;
    status: string;
    startTime?: string | null;
    endTime?: string | null;
    /** Cross-store double-booking (0158): the same warn-only dialog, naming the other store. */
    kind?: "cross_location";
    locationName?: string;
    isPublished?: boolean;
  }>;
}

export function ConflictWarningDialog({
  open,
  onOpenChange,
  onConfirm,
  conflicts,
}: ConflictWarningDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" />
            <AlertDialogTitle>Scheduling Conflict Detected</AlertDialogTitle>
          </div>
          <AlertDialogDescription asChild>
            <div className="space-y-4">
              <p>
                {conflicts.length > 0 && conflicts.every((c) => c.kind === "cross_location")
                  ? "This employee is scheduled at another location during this time:"
                  : conflicts.some((c) => c.kind === "cross_location")
                  ? "The following employee(s) have time off, or a shift at another location, for this time period:"
                  : conflicts.some((c) => isTemporaryAvailabilityRequest({ request_type: c.requestType }))
                  ? "The following employee(s) have time off or marked themselves unavailable for this time period:"
                  : "The following employee(s) have time off requests for this time period:"}
              </p>
              <div className="space-y-3">
                {conflicts.map((conflict, index) => (
                  <div
                    key={index}
                    className="p-3 bg-muted rounded-lg border border-destructive/20"
                  >
                    <div className="font-semibold">{conflict.employeeName}</div>
                    {conflict.kind === "cross_location" ? (
                    <div className="text-sm space-y-1 mt-1">
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Location:</span>
                        <span>{conflict.locationName}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Date:</span>
                        <span>{format(parseISO(conflict.date), "MMM d, yyyy")}</span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-muted-foreground">Time:</span>
                        <span>{formatTime12h(conflict.startTime || "")} - {formatTime12h(conflict.endTime || "")}</span>
                        <Badge variant={conflict.isPublished ? "default" : "outline"} className="text-xs">
                          {conflict.isPublished ? "Published" : "Pending"}
                        </Badge>
                      </div>
                    </div>
                    ) : (
                    <div className="text-sm space-y-1 mt-1">
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Date:</span>
                        <span>{format(parseISO(conflict.date), "MMM d, yyyy")}</span>
                      </div>
                      {conflict.timeScope === "partial_day" && conflict.startTime && conflict.endTime && (
                        <div className="flex items-center gap-2">
                          <span className="text-muted-foreground">Time:</span>
                          <span>
                            {isTemporaryAvailabilityRequest({ request_type: conflict.requestType })
                              ? `${formatTime12h(conflict.startTime)} - ${formatTime12h(conflict.endTime)}`
                              : `${conflict.startTime} - ${conflict.endTime}`}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge
                          variant={conflict.requestType === "paid" ? "default" : "secondary"}
                          className="text-xs"
                        >
                          {isTemporaryAvailabilityRequest({ request_type: conflict.requestType }) ? "Availability" : conflict.requestType === "paid" ? "Paid" : "Unpaid"}
                        </Badge>
                        {!isTemporaryAvailabilityRequest({ request_type: conflict.requestType }) && <Badge
                          variant={conflict.status === "approved" ? "default" : "outline"}
                          className="text-xs"
                        >
                          {conflict.status === "pending" ? "Pending" : "Approved"}
                        </Badge>}
                      </div>
                    </div>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-sm font-medium">
                Are you sure you want to schedule this shift anyway?
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} className="bg-destructive hover:bg-destructive/90">
            Schedule Anyway
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
