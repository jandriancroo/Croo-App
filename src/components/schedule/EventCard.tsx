import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Check, CalendarCheck, LucideIcon } from "lucide-react";
import { formatTime12Hour } from "@/lib/utils";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogHeader } from "@/components/ui/app-dialog";

export interface EventCardProps {
  id: string;
  name: string;
  time: string;
  categoryName?: string;
  categoryColor?: string;
  notes?: string;
  showCompleteButton?: boolean;
  isLoading?: boolean;
  onComplete?: () => void;
  icon?: LucideIcon;
}

const DEFAULT_COLOR = "#6366f1";

export function EventCard({
  name,
  time,
  categoryName,
  categoryColor,
  notes,
  showCompleteButton = false,
  isLoading = false,
  onComplete,
  icon: Icon = CalendarCheck,
}: EventCardProps) {
  const [showNotesDialog, setShowNotesDialog] = useState(false);
  const accentColor = categoryColor || DEFAULT_COLOR;

  const handleCardClick = () => {
    if (notes) {
      setShowNotesDialog(true);
    }
  };

  return (
    <>
      <Card
        className={`overflow-hidden border-0 relative ${notes ? "cursor-pointer hover:bg-accent/50 transition-colors" : ""}`}
        onClick={handleCardClick}
      >
        {/* Accent left border */}
        <div 
          className="absolute left-0 top-0 bottom-0 w-1 rounded-l-lg"
          style={{ backgroundColor: accentColor }}
        />
        <CardContent className="py-2 px-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="min-w-0 flex flex-wrap items-center gap-1.5 flex-1">
              <p className="font-medium text-sm leading-tight">{name}</p>
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0"
                style={{ backgroundColor: `${accentColor}20`, color: accentColor }}
              >
                {formatTime12Hour(time)}
              </span>
            </div>
          </div>
          {showCompleteButton && onComplete && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                className="h-7 w-7 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground flex items-center justify-center shrink-0 disabled:opacity-50"
                onClick={(e) => {
                  e.stopPropagation();
                  onComplete();
                }}
                disabled={isLoading}
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={showNotesDialog} onOpenChange={setShowNotesDialog}>
        <AppDialogContent className="sm:max-w-md">
          <AppDialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <div
                className="p-1.5 rounded-md"
                style={{ backgroundColor: `${accentColor}20` }}
              >
                <Icon className="h-4 w-4" style={{ color: accentColor }} />
              </div>
              {name}
            </DialogTitle>
          </AppDialogHeader>
          <AppDialogBody>
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span>{formatTime12Hour(time)}</span>
              {categoryName && (
                <span
                  className="px-1.5 py-0.5 rounded text-xs"
                  style={{
                    backgroundColor: `${accentColor}20`,
                    color: accentColor,
                  }}
                >
                  {categoryName}
                </span>
              )}
            </div>
            {notes && (
              <p className="text-sm">{notes}</p>
            )}
          </div>
          </AppDialogBody>
        </AppDialogContent>
      </Dialog>
    </>
  );
}
