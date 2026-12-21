import { useState, useEffect } from "react";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  DEFAULT_WEEKLY_AVAILABILITY,
  normalizeWeeklyAvailability,
  type WeeklyAvailability,
  type WeeklyHours,
} from "@/types/availability";
import { WeeklyAvailabilityEditor } from "./WeeklyAvailabilityEditor";
import { cleanWeeklyAvailability, validateWeeklyBlocks } from "@/lib/weeklyAvailabilityEditing";
import { getDisplayName } from "@/utils/displayName";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TemporaryAvailabilityPanel, useTemporaryAvailabilityCount } from "./TemporaryAvailabilityPanel";

interface Employee {
  id: string;
  full_name: string;
  nickname?: string | null;
  profile_photo_url: string | null;
  min_weekly_hours: number | null;
  max_weekly_hours: number | null;
  weekly_availability: WeeklyAvailability | null;
}

interface EmployeePreferencesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: Employee | null;
  /** Store hours, used to migrate legacy "can only work" windows on read. */
  locationHours?: WeeklyHours;
  onSave: (
    employeeId: string,
    minHours: number | null,
    maxHours: number | null,
    availability: WeeklyAvailability
  ) => Promise<void>;
}

export function EmployeePreferencesDialog({
  open,
  onOpenChange,
  employee,
  locationHours,
  onSave,
}: EmployeePreferencesDialogProps) {
  const [minHours, setMinHours] = useState<string>("");
  const [maxHours, setMaxHours] = useState<string>("");
  const [availability, setAvailability] = useState<WeeklyAvailability>(DEFAULT_WEEKLY_AVAILABILITY);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<"weekly" | "temporary">("weekly");
  const temporaryCount = useTemporaryAvailabilityCount(employee?.id);

  // Reset form when employee changes (migrating legacy shapes on read)
  useEffect(() => {
    if (employee) {
      setTab("weekly");
      setMinHours(employee.min_weekly_hours?.toString() ?? "");
      setMaxHours(employee.max_weekly_hours?.toString() ?? "");
      setAvailability(
        normalizeWeeklyAvailability(employee.weekly_availability, locationHours) ??
          DEFAULT_WEEKLY_AVAILABILITY
      );
    }
  }, [employee, locationHours]);

  const handleSave = async () => {
    if (!employee) return;

    // Validation: every block needs both times and end after start
    const problem = validateWeeklyBlocks(availability);
    if (problem) {
      toast.error(problem);
      return;
    }

    const cleaned = cleanWeeklyAvailability(availability);

    setSaving(true);
    try {
      await onSave(
        employee.id,
        minHours ? parseFloat(minHours) : null,
        maxHours ? parseFloat(maxHours) : null,
        cleaned
      );
    } finally {
      setSaving(false);
    }
  };

  const getInitials = (name: string) =>
    name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);

  if (!employee) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <AppDialogContent className="max-w-md">
        <AppDialogHeader>
          <div className="flex items-center gap-3">
            <Avatar className="h-10 w-10">
              <AvatarImage src={employee.profile_photo_url || undefined} />
              <AvatarFallback>{getInitials(getDisplayName(employee.full_name, employee.nickname))}</AvatarFallback>
            </Avatar>
            <DialogTitle>{getDisplayName(employee.full_name, employee.nickname)}</DialogTitle>
          </div>
        </AppDialogHeader>
        <AppDialogBody>

        <div className="space-y-6 py-4">
          {/* Weekly Hours */}
          <div className="space-y-3">
            <Label className="text-base font-medium">Weekly Hours</Label>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="minHours" className="text-xs text-muted-foreground">
                  Minimum
                </Label>
                <Input
                  id="minHours"
                  type="number"
                  min={0}
                  max={168}
                  step={1}
                  placeholder="—"
                  value={minHours}
                  onChange={(e) => setMinHours(e.target.value)}
                  className="h-9"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="maxHours" className="text-xs text-muted-foreground">
                  Maximum
                </Label>
                <Input
                  id="maxHours"
                  type="number"
                  min={0}
                  max={168}
                  step={1}
                  placeholder="—"
                  value={maxHours}
                  onChange={(e) => setMaxHours(e.target.value)}
                  className="h-9"
                />
              </div>
            </div>
          </div>

          {/* Weekly availability | Temporary availability (Spring Break etc.) */}
          <Tabs value={tab} onValueChange={(v) => setTab(v as "weekly" | "temporary")}>
            <TabsList className="flex w-full">
              <TabsTrigger value="weekly">Weekly availability</TabsTrigger>
              <TabsTrigger value="temporary" aria-label={`Temporary availability, ${temporaryCount} active or upcoming`}>
                Temporary availability
                {temporaryCount > 0 && (
                  <span data-testid="temp-availability-badge" className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary/15 px-1.5 text-[11px] font-semibold">
                    {temporaryCount}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>
          <TabsContent value="weekly" className="mt-3">
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Turn a day off if they can't work at all. Otherwise add the times they
              <span className="font-medium"> can't work</span> — you can add more than one per day.
            </p>
            <WeeklyAvailabilityEditor value={availability} onChange={setAvailability} />
          </div>
          </TabsContent>
          <TabsContent value="temporary" className="mt-3">
            <TemporaryAvailabilityPanel userId={employee.id} canEdit />
          </TabsContent>
          </Tabs>
        </div>
        </AppDialogBody>
        <AppDialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Save
          </Button>
        </AppDialogFooter>
      </AppDialogContent>
    </Dialog>
  );
}
