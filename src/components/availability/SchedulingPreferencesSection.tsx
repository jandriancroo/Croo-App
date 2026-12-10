import { useState, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useLocation as useAppLocation } from "@/hooks/useLocation";
import { Loader2, ChevronRight, ChevronDown } from "lucide-react";
import { EmployeePreferencesDialog } from "./EmployeePreferencesDialog";
import { useLocationWeeklyHours } from "@/hooks/useLocationWeeklyHours";
import {
  normalizeWeeklyAvailability,
  type DayAvailability,
  type WeeklyAvailability,
} from "@/types/availability";

// Re-exported for existing importers; canonical types live in @/types/availability
export type { DayAvailability, WeeklyAvailability };

interface Employee {
  id: string;
  full_name: string;
  profile_photo_url: string | null;
  min_weekly_hours: number | null;
  max_weekly_hours: number | null;
  weekly_availability: WeeklyAvailability | null;
}

/** Query param for the deep link into one person's scheduling preferences (see below). */
export const PREFS_USER_PARAM = "prefsUser";
export const preferencesLink = (profileId: string) => `/availability?${PREFS_USER_PARAM}=${encodeURIComponent(profileId)}`;

export function SchedulingPreferencesSection() {
  const { currentLocation } = useAppLocation();
  const { data: locationHours } = useLocationWeeklyHours(currentLocation?.id);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState<string>("lastName");
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  // Deep link: /availability?prefsUser=<profileId> opens that person's preferences. This section only
  // renders for canApproveRequests, and only lists people at the current store, so an id that isn't
  // found (or a viewer without permission) is ignored quietly.
  const [searchParams, setSearchParams] = useSearchParams();
  const prefsUser = searchParams.get(PREFS_USER_PARAM);
  const handledPrefsUser = useRef<string | null>(null);

  useEffect(() => {
    if (loading || !prefsUser || handledPrefsUser.current === prefsUser) return;
    handledPrefsUser.current = prefsUser;
    const match = employees.find((e) => e.id === prefsUser);
    if (match) {
      setIsOpen(true);
      setSelectedEmployee(match);
      setDialogOpen(true);
    }
    const next = new URLSearchParams(searchParams);
    next.delete(PREFS_USER_PARAM);
    setSearchParams(next, { replace: true });
  }, [loading, prefsUser, employees, searchParams, setSearchParams]);

  useEffect(() => {
    if (currentLocation) {
      fetchEmployees();
    }
  }, [currentLocation]);

  const fetchEmployees = async () => {
    if (!currentLocation) return;
    
    try {
      setLoading(true);
      
      // Get user IDs at this location
      const { data: userLocations, error: userLocError } = await supabase
        .from("user_locations")
        .select("user_id")
        .eq("location_id", currentLocation.id);
      
      if (userLocError) throw userLocError;
      
      const locationUserIds = (userLocations || []).map(ul => ul.user_id);
      
      if (locationUserIds.length > 0) {
        const { data: profiles, error: profilesError } = await supabase
          .from("profiles")
          .select("id, full_name, profile_photo_url, min_weekly_hours, max_weekly_hours, weekly_availability")
          .eq("is_active", true)
          .in("id", locationUserIds);

        if (profilesError) throw profilesError;
        
        // Parse weekly_availability from JSON
        const parsedEmployees = (profiles || []).map(p => ({
          ...p,
          weekly_availability: p.weekly_availability as unknown as WeeklyAvailability | null
        }));
        
        setEmployees(parsedEmployees);
      } else {
        setEmployees([]);
      }
    } catch (error: any) {
      console.error("Error fetching employees:", error);
      toast.error("Failed to load employees");
    } finally {
      setLoading(false);
    }
  };

  const handleEmployeeClick = (employee: Employee) => {
    setSelectedEmployee(employee);
    setDialogOpen(true);
  };

  const queryClient = useQueryClient();

  const handleSave = async (
    employeeId: string,
    minHours: number | null,
    maxHours: number | null,
    availability: WeeklyAvailability
  ) => {
    try {
      const { data: updated, error } = await supabase
        .from("profiles")
        .update({
          min_weekly_hours: minHours,
          max_weekly_hours: maxHours,
          weekly_availability: JSON.parse(JSON.stringify(availability)),
        })
        .eq("id", employeeId)
        .select("id");

      if (error) throw error;
      // RLS can match 0 rows without an error (profiles UPDATE is self-or-admin); never claim a save that didn't happen.
      if (!updated || updated.length === 0) {
        toast.error("You don't have permission to change this person's hours or weekly availability");
        return;
      }
      
      toast.success("Preferences saved");
      setDialogOpen(false);
      fetchEmployees();
      // The schedule reads min/max from the cached ['schedule-stable'] roster (staleTime 5 min).
      queryClient.invalidateQueries({ queryKey: ["schedule-stable"] });
    } catch (error: any) {
      console.error("Error saving preferences:", error);
      toast.error("Failed to save preferences");
    }
  };

  const sortedEmployees = [...employees].sort((a, b) => {
    if (sortBy === "lastName") {
      const aLast = a.full_name.split(" ").slice(-1)[0] || "";
      const bLast = b.full_name.split(" ").slice(-1)[0] || "";
      return aLast.localeCompare(bLast);
    } else {
      const aFirst = a.full_name.split(" ")[0] || "";
      const bFirst = b.full_name.split(" ")[0] || "";
      return aFirst.localeCompare(bFirst);
    }
  });

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  if (loading) {
    return (
      <Card className="p-6">
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </Card>
    );
  }

  if (employees.length === 0) {
    return null;
  }

  return (
    <>
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <Card className="p-6">
          <CollapsibleTrigger className="w-full">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ChevronDown 
                  className={`h-5 w-5 text-muted-foreground transition-transform ${
                    isOpen ? "" : "-rotate-90"
                  }`} 
                />
                <h2 className="text-xl font-semibold">Scheduling Preferences</h2>
                <span className="text-sm text-muted-foreground">({employees.length})</span>
              </div>
            </div>
          </CollapsibleTrigger>
          
          <CollapsibleContent>
            <div className="flex items-center justify-end mt-4 mb-3">
              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger className="w-[140px]">
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="lastName">Last Name</SelectItem>
                  <SelectItem value="firstName">First Name</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-1">
              {sortedEmployees.map((employee) => (
                <button
                  key={employee.id}
                  onClick={() => handleEmployeeClick(employee)}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2.5 border rounded-lg text-sm hover:bg-muted/50 transition-colors text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar className="h-8 w-8 flex-shrink-0">
                      <AvatarImage src={employee.profile_photo_url || undefined} />
                      <AvatarFallback className="text-xs">
                        {getInitials(employee.full_name)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="font-medium truncate">{employee.full_name}</span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                </button>
              ))}
            </div>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      <EmployeePreferencesDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        employee={selectedEmployee}
        locationHours={locationHours}
        onSave={handleSave}
      />
    </>
  );
}
