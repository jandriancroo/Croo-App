import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isScheduledAhead } from "@/lib/quickTasks";
import { useAuth } from "@/lib/auth";
import { useLocation as useAppLocation } from "@/hooks/useLocation";
import { useLocationTimezone } from "@/hooks/useLocationTimezone";
import { TemporaryTaskCard } from "./TemporaryTaskCard";
import { TemporaryTaskDetailsDialog } from "@/components/tasks/TemporaryTaskDetailsDialog";
import { ClipboardList, Check, CircleCheck, ChefHat, CalendarCheck, CalendarDays } from "lucide-react";
import * as Icons from "lucide-react";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogHeader } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useUserRole } from "@/hooks/useUserRole";
import { loadTodaysScheduleEvents, scheduleDayContext } from "@/lib/todaysScheduleEvents";
import { filterEventsByRole } from "@/utils/eventRoleFilter";
import { getAlarmIntervalKey } from "@/utils/timezoneUtils";
import { CollapsibleSection } from "@/components/today/CollapsibleSection";
import { QuickTaskRow } from "@/components/today/QuickTaskRow";
import { splitExtraRows, type QuickExtraRow } from "@/lib/quickTasks/extraRows";
import { undoDashQuickTask, canUndoRegularTask, UNDO_OK_MESSAGE, UNDO_FAIL_MESSAGE, type UndoKind } from "@/lib/quickTasks/undo";
import { getStartOfTodayInTimezone } from "@/utils/timezoneUtils";

interface AssignedTemporaryTasksProps {
  showCompleted?: boolean;
  includeCateringOrders?: boolean;
  includeEventTasks?: boolean;
  /** Compact badge-style rendering for mobile Today tab */
  compact?: boolean;
  /** Content to render between events and tasks in compact mode */
  afterEventsContent?: React.ReactNode;
  /** Mobile Dash: render tasks as a collapsible "Quick Tasks" section of compact rows. */
  sectioned?: boolean;
  /** Sectioned Dash only: cash, spot check, Read & Sign, I-9 and PIN rows that live inside the card. */
  extraRows?: QuickExtraRow[];
}

interface CateringOrder {
  id: string;
  order_number: string | null;
  customer_name: string;
  pickup_date: string;
  pickup_time: string;
  headcount: number | null;
  items: { quantity: number; item: string; notes?: string }[];
  notes: string | null;
  source_url: string | null;
  status: string;
}

interface EventTask {
  id: string;
  event_name: string;
  event_time: string;
  event_end_time?: string | null;
  category_id: string | null;
  category?: {
    name: string;
    color: string;
  } | null;
}

const ORANGE_COLOR = "#f97316";

export function AssignedTemporaryTasks({ 
  showCompleted = false,
  includeCateringOrders = false,
  includeEventTasks = false,
  compact = false,
  afterEventsContent,
  sectioned = false,
  extraRows = [],
}: AssignedTemporaryTasksProps) {
  const { user } = useAuth();
  const { currentLocation } = useAppLocation();
  const { getTodayInTimezone, timezone } = useLocationTimezone();
  const queryClient = useQueryClient();
  const [selectedTask, setSelectedTask] = useState<any>(null);
  const [selectedOrder, setSelectedOrder] = useState<CateringOrder | null>(null);
  const { isAdmin, isManager, isShiftManager, isGeneralManager, role } = useUserRole();
  const canComplete = isShiftManager || isGeneralManager || isManager || isAdmin;

  // Get user role from useUserRole hook (already fetched above via isAdmin, etc)
  // Use supabase rpc call for role filtering in query - avoids duplicate fetch
  const userRoleForFilter = isAdmin ? 'admin' : isGeneralManager ? 'general_manager' : isManager ? 'manager' : isShiftManager ? 'shift_manager' : 'team_member';

  // Fetch assigned temporary tasks (both completed and incomplete for today)
  const { data: tasks = [], refetch, isFetched: tasksFetched } = useQuery({
    queryKey: ["assigned-temp-tasks", currentLocation?.id, user?.id, userRoleForFilter, showCompleted],
    queryFn: async () => {
      if (!currentLocation?.id || !user?.id) return [];

      // Get tasks assigned to this user or their role
      const { data: assignments, error: assignError } = await supabase
        .from("temporary_task_assignments")
        .select("task_id")
        .or(`user_id.eq.${user.id}${userRoleForFilter ? `,role.eq.${userRoleForFilter}` : ""}`);

      if (assignError) throw assignError;
      if (!assignments || assignments.length === 0) return [];

      const taskIds = [...new Set(assignments.map((a) => a.task_id))];

      // Fetch tasks - include both completed and incomplete
      // Filter by show_on_dashboard = true
      let query = supabase
        .from("temporary_tasks")
        .select("*")
        .in("id", taskIds)
        .eq("location_id", currentLocation.id)
        .eq("is_active", true)
        .eq("show_on_dashboard", true);

      // If not showing completed, filter them out
      if (!showCompleted) {
        query = query.is("completed_at", null);
      }

      const { data: allTasksData, error: tasksError } = await query
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);

      // Scheduled quick tasks stay off everyone's dashboard until their start time
      // (managers see them on the Tasks > Edit list instead).
      const tasksData = allTasksData?.filter((t: any) => !isScheduledAhead(t));

      if (tasksError) throw tasksError;

      // For alarm tasks, filter out those that have been completed for the current interval
      const now = new Date();

      // Get alarm task IDs
      const alarmTaskIds = tasksData?.filter(t => t.task_style === 'alarm').map(t => t.id) || [];
      
      let visibleTasks = tasksData || [];
      if (alarmTaskIds.length > 0) {
        // Check for recent completions (within the last hour to cover most intervals)
        const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
        const { data: recentCompletions } = await supabase
          .from('alarm_task_completions')
          .select('task_id, interval_key')
          .in('task_id', alarmTaskIds)
          .gte('completed_at', oneHourAgo);

        // Create a set of completed task intervals
        const completedIntervals = new Set(
          recentCompletions?.map(c => `${c.task_id}_${c.interval_key}`) || []
        );

        // Filter out alarm tasks that have been completed for their current interval
        visibleTasks = tasksData?.filter(task => {
          if (task.task_style !== 'alarm') return true;
          
          // For alarm tasks, check if the current interval is completed
          if (task.last_triggered_at) {
            const triggeredAt = new Date(task.last_triggered_at);
            // Use timezone-aware interval key generation
            const taskIntervalKey = getAlarmIntervalKey(triggeredAt, timezone);
            return !completedIntervals.has(`${task.id}_${taskIntervalKey}`);
          }
          return true;
        }) || [];
      }

      let result = visibleTasks;

      // Completing a regular quick task also sets is_active = false, which hid it from the Dash.
      // Keep today's completed ones (store time) on the list, crossed out, so a tap can undo them.
      if (showCompleted) {
        const { data: doneToday } = await supabase
          .from("temporary_tasks")
          .select("*")
          .in("id", taskIds)
          .eq("location_id", currentLocation.id)
          .eq("show_on_dashboard", true)
          .eq("is_active", false)
          .not("completed_at", "is", null)
          .gte("completed_at", getStartOfTodayInTimezone(timezone).toISOString())
          .is("write_up_id", null)
          .is("schedule_id", null)
          .is("audit_id", null);
        const seen = new Set(result.map((t: any) => t.id));
        const extra = (doneToday || []).filter((t: any) => !seen.has(t.id) && canUndoRegularTask(t));
        result = [...result, ...extra];
      }

      return result;
    },
    enabled: !!currentLocation?.id && !!user?.id,
    staleTime: 10 * 1000, // 10s cache - prevent refetch on re-mount
    refetchInterval: 30000,
  });

  // Fetch subtask counts for all tasks
  const taskIds = tasks.map(t => t.id);
  const { data: subtaskCounts = {} } = useQuery({
    queryKey: ["task-subtask-counts", taskIds],
    queryFn: async () => {
      if (taskIds.length === 0) return {};
      
      const { data, error } = await supabase
        .from("temporary_task_subtasks")
        .select("task_id, completed_at")
        .in("task_id", taskIds);

      if (error) throw error;

      // Group by task_id and count completed/total
      const counts: Record<string, { completed: number; total: number }> = {};
      (data || []).forEach(subtask => {
        if (!counts[subtask.task_id]) {
          counts[subtask.task_id] = { completed: 0, total: 0 };
        }
        counts[subtask.task_id].total++;
        if (subtask.completed_at) {
          counts[subtask.task_id].completed++;
        }
      });
      return counts;
    },
    enabled: taskIds.length > 0,
    staleTime: 10 * 1000,
  });

  // Fetch catering orders for today
  const { data: cateringOrders = [], refetch: refetchCatering } = useQuery({
    queryKey: ["assigned-catering-orders", currentLocation?.id, includeCateringOrders],
    queryFn: async () => {
      if (!currentLocation?.id || !includeCateringOrders) return [];
      const today = getTodayInTimezone();
      
      const { data, error } = await supabase
        .from("catering_orders")
        .select("*")
        .eq("location_id", currentLocation.id)
        .eq("pickup_date", today)
        .order("pickup_time", { ascending: true });

      if (error) throw error;
      return (data || []).map(order => ({
        ...order,
        items: order.items as unknown as { quantity: number; item: string; notes?: string }[]
      })) as CateringOrder[];
    },
    enabled: !!currentLocation?.id && includeCateringOrders,
    staleTime: 10 * 1000,
    refetchInterval: 30000,
  });

  // Fetch event daily tasks for today - use timezone-aware functions
  const { today } = scheduleDayContext(timezone);

  const { data: eventTasks = [], refetch: refetchEvents, isFetched: eventsFetched } = useQuery({
    queryKey: ["today-event-tasks", currentLocation?.id, includeEventTasks, role, timezone, today, isAdmin, isManager],
    queryFn: async () => {
      if (!currentLocation?.id || !includeEventTasks) return [];

      const todaysTasks = await loadTodaysScheduleEvents(currentLocation.id, timezone, isAdmin || isManager, today);

      // Filter by user role visibility
      const roleFiltered = filterEventsByRole(todaysTasks, role);

      return roleFiltered as EventTask[];
    },
    enabled: !!currentLocation?.id && includeEventTasks && !!role,
    refetchInterval: 30000,
  });

  // Fetch event task completions
  const { data: eventCompletions = [] } = useQuery({
    queryKey: ["today-event-completions", eventTasks.map(t => t.id), today],
    queryFn: async () => {
      if (eventTasks.length === 0) return [];
      const { data, error } = await supabase
        .from("event_task_completions")
        .select("event_id, completed_date")
        .in("event_id", eventTasks.map(t => t.id))
        .eq("completed_date", today);
      if (error) throw error;
      return data || [];
    },
    enabled: eventTasks.length > 0,
  });

  const [completingEventTask, setCompletingEventTask] = useState<string | null>(null);
  const [undoingKey, setUndoingKey] = useState<string | null>(null);

  // Tap a crossed-out row on today's Dash to undo it. Success only when the database changed a row.
  const handleUndo = async (kind: UndoKind, id: string) => {
    const key = `${kind}-${id}`;
    if (undoingKey) return;
    setUndoingKey(key);
    try {
      const ok = await undoDashQuickTask(kind, id);
      if (!ok) {
        toast.error(UNDO_FAIL_MESSAGE);
        return;
      }
      toast.success(UNDO_OK_MESSAGE);
    } finally {
      setUndoingKey(null);
      if (kind === "event") {
        refetchEvents();
        queryClient.invalidateQueries({ queryKey: ["today-event-completions"] });
      } else if (kind === "task") {
        refetch();
        queryClient.invalidateQueries({ queryKey: ["assigned-temp-tasks"] });
        queryClient.invalidateQueries({ queryKey: ["task-subtask-counts"] });
      } else {
        refetchCatering();
        queryClient.invalidateQueries({ queryKey: ["assigned-catering-orders"] });
      }
    }
  };

  // Separate completed and incomplete tasks
  const incompleteTasks = tasks.filter(t => !t.completed_at);
  const completedTasks = tasks.filter(t => t.completed_at);

  // Separate catering orders
  const pendingOrders = cateringOrders.filter(o => o.status === 'pending');
  const completedOrders = cateringOrders.filter(o => o.status === 'completed');

  // Separate event tasks
  const isEventCompleted = (taskId: string) => eventCompletions.some(c => c.event_id === taskId);
  const incompleteEventTasks = eventTasks.filter(t => !isEventCompleted(t.id));
  const completedEventTasks = eventTasks.filter(t => isEventCompleted(t.id));

  const nowLocalHHMM = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  // Schedule approval tasks open the week on the Schedule page instead of the task dialog.
  const navigate = useNavigate();
  const openTask = async (task: any) => {
    if (!task.schedule_id) { setSelectedTask(task); return; }
    const { data } = await supabase.from("schedules").select("week_start_date, location_id").eq("id", task.schedule_id).maybeSingle();
    if (!data) { toast.error("That schedule is no longer available."); return; }
    navigate(`/schedule?location=${data.location_id ?? task.location_id}&week=${data.week_start_date}`);
  };
  // Deep links from a nudge card: ?task=<id> opens that task, ?event=<id> highlights that event pill.
  const [searchParams, setSearchParams] = useSearchParams();
  const [pulseEventId, setPulseEventId] = useState<string | null>(null);
  const wantTask = searchParams.get("task");
  const wantEvent = searchParams.get("event");
  const tasksLoaded = tasksFetched;
  useEffect(() => {
    if (!wantTask || !tasksLoaded) return;
    const t = tasks.find((x: any) => x.id === wantTask);
    if (t) setSelectedTask(t); else toast.error("That task isn't on your list.");
    const next = new URLSearchParams(searchParams); next.delete("task"); setSearchParams(next, { replace: true });
  }, [wantTask, tasksLoaded, tasks, searchParams, setSearchParams]);
  useEffect(() => {
    if (!wantEvent || !eventsFetched) return;
    setPulseEventId(wantEvent);
    requestAnimationFrame(() => document.querySelector(`[data-nudge-event="${wantEvent}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
    const t = setTimeout(() => setPulseEventId(null), 2000);
    const next = new URLSearchParams(searchParams); next.delete("event"); setSearchParams(next, { replace: true });
    return () => clearTimeout(t);
  }, [wantEvent, eventsFetched, searchParams, setSearchParams]);
  const pulseWrap = (id: string, node: React.ReactNode) => (
    <div key={`wrap-${id}`} data-nudge-event={id} className={pulseEventId === id ? "rounded-xl ring-2 ring-primary animate-pulse" : undefined}>{node}</div>
  );

  const handleTaskComplete = () => {
    refetch();
    queryClient.invalidateQueries({ queryKey: ["assigned-temp-tasks"] });
  };

  const handleCateringComplete = async (order: CateringOrder) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { error } = await supabase
        .from("catering_orders")
        .update({
          status: "completed",
          completed_at: new Date().toISOString(),
          completed_by: user.id,
        })
        .eq("id", order.id);

      if (error) throw error;
      toast.success("Catering order completed!");
      setSelectedOrder(null);
      refetchCatering();
    } catch (error) {
      console.error("Error completing order:", error);
      toast.error("Failed to complete order");
    }
  };

  const handleEventTaskComplete = async (taskId: string) => {
    setCompletingEventTask(taskId);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast.error("Please sign in");
        return;
      }

      const { error } = await supabase
        .from("event_task_completions")
        .insert({
          event_id: taskId,
          completed_date: today,
          completed_by: user.id,
        });

      if (error) {
        if (error.code === "23505") {
          toast.error("Task already completed today");
        } else {
          throw error;
        }
        return;
      }

      toast.success("Task completed!");
      refetchEvents();
      queryClient.invalidateQueries({ queryKey: ["today-event-completions"] });
    } catch (error) {
      console.error("Error completing task:", error);
      toast.error("Failed to complete task");
    } finally {
      setCompletingEventTask(null);
    }
  };

  const getIconComponent = (iconName: string) => {
    const IconComponent = (Icons as any)[iconName];
    return IconComponent || ClipboardList;
  };

  const formatTime = (time: string) => {
    const [hours, minutes] = time.split(":");
    const hour = parseInt(hours);
    const ampm = hour >= 12 ? "PM" : "AM";
    const hour12 = hour % 12 || 12;
    return `${hour12}:${minutes} ${ampm}`;
  };

  const hasNoTasks = tasks.length === 0 && pendingOrders.length === 0 && completedOrders.length === 0 && eventTasks.length === 0 && (!sectioned || extraRows.length === 0);

  if (hasNoTasks) {
    return null;
  }
  // Compact badge-style rendering for mobile Today tab
  if (compact) {
    // Collect all items into a unified badge list
    const badgeItems: {
      id: string;
      label: string;
      color: string;
      variant?: 'user' | 'system';
      progress?: string;
      onClick: () => void;
      isEvent?: boolean;
      icon: any;
      subtasksCompleted?: number;
      subtasksTotal?: number;
      eventId?: string;
    }[] = [];

    // Events first, sorted by earliest time
    [...incompleteEventTasks]
      .sort((a, b) => a.event_time.localeCompare(b.event_time))
      .forEach(task => {
      badgeItems.push({
        id: `event-${task.id}`,
        label: task.event_name,
        color: task.category?.color || '#8B5CF6',
        variant: task.category?.color ? undefined : 'user',
        progress: formatTime(task.event_time),
        onClick: () => handleEventTaskComplete(task.id),
        isEvent: true,
        icon: CalendarDays,
        eventId: task.id,
      });
    });

    incompleteTasks.forEach(task => {
      const counts = subtaskCounts[task.id];
      badgeItems.push({
        id: task.id,
        label: task.title,
        color: task.accent_color || '#8B5CF6',
        variant: task.accent_color ? undefined : 'user',
        onClick: () => openTask(task),
        icon: getIconComponent(task.icon_name || "ClipboardList"),
        subtasksCompleted: counts?.completed,
        subtasksTotal: counts?.total,
      });
    });

    pendingOrders.forEach(order => {
      badgeItems.push({
        id: `catering-${order.id}`,
        label: order.customer_name,
        color: ORANGE_COLOR,
        variant: 'system' as const,
        progress: formatTime(order.pickup_time),
        onClick: () => setSelectedOrder(order),
        icon: ChefHat,
      });
    });

    if (badgeItems.length === 0 && !showCompleted) return null;

    if (sectioned) {
      const fmtHour = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", minute: "2-digit" })
        .format(d).replace(":00", "").replace(/\s?(AM|PM)/, (_m, p) => p.toLowerCase());
      const timeOnly = (t: string) => { const [h, m] = t.split(":"); const hr = parseInt(h) || 0; return `${hr % 12 || 12}${m && m !== "00" ? `:${m}` : ""}${hr >= 12 ? "pm" : "am"}`; };
      type Row = { key: string; node: React.ReactNode; overdue: boolean };
      const rows: Row[] = [];
      const extra = splitExtraRows(extraRows);
      const extraRow = (r: QuickExtraRow): Row => ({ key: r.key, overdue: r.overdue, node: (
        <QuickTaskRow title={r.title} icon={r.icon} wash={r.wash} overdue={r.overdue} dueLabel={r.dueLabel} onSelect={r.onSelect} />
      ) });
      extra.red.forEach(r => rows.push(extraRow(r)));
      extra.amber.forEach(r => rows.push(extraRow(r)));
      const writeUpRows: Row[] = [];
      [...eventTasks].sort((a, b) => a.event_time.localeCompare(b.event_time)).forEach(ev => {
        const done = isEventCompleted(ev.id);
        const overdue = !done && !!ev.event_end_time && nowLocalHHMM > ev.event_end_time.slice(0, 5);
        rows.push({ key: `event-${ev.id}`, overdue, node: pulseWrap(ev.id, (
          <QuickTaskRow title={ev.event_name} icon={ClipboardList} done={done} overdue={overdue}
            dueLabel={`Due ${timeOnly(ev.event_time)}`}
            onSelect={() => { if (!done) handleEventTaskComplete(ev.id); else handleUndo("event", ev.id); }}  />
        )) });
      });
      tasks.forEach((task: any) => {
        const done = !!task.completed_at;
        const counts = subtaskCounts[task.id];
        const overdue = !done && task.task_style === "alarm" && !!task.last_triggered_at;
        (task.write_up_id ? writeUpRows : rows).push({ key: task.id, overdue, node: (
          <QuickTaskRow key={task.id} title={task.title} icon={getIconComponent(task.icon_name || "ClipboardList")}
            done={done} overdue={overdue} wash={task.write_up_id ? "amber" : undefined}
            dueLabel={task.expires_at ? `Due ${fmtHour(new Date(task.expires_at))}` : null}
            progress={counts ? { done: counts.completed, total: counts.total } : null}
            onSelect={() => { if (done && canUndoRegularTask(task)) handleUndo("task", task.id); else openTask(task); }}  />
        ) });
      });
      cateringOrders.forEach(order => {
        const done = order.status === "completed";
        rows.push({ key: `catering-${order.id}`, overdue: false, node: (
          <QuickTaskRow key={`catering-${order.id}`} title={order.customer_name} icon={ChefHat} done={done}
            dueLabel={`Due ${timeOnly(order.pickup_time)}`} onSelect={() => { if (done) handleUndo("catering", order.id); else setSelectedOrder(order); }} />
        ) });
      });
      extra.teal.forEach(r => rows.push(extraRow(r)));
      // Write-up "Sign" tasks sit with the amber rows, after Read & Sign.
      rows.splice(extra.red.length + extra.amber.length, 0, ...writeUpRows);
      const total = eventTasks.length + tasks.length + cateringOrders.length + extraRows.length;
      const doneCount = completedEventTasks.length + completedTasks.length + completedOrders.length;
      const overdueCount = rows.filter(r => r.overdue).length;
      return (
        <>
          {total > 0 && (
            <CollapsibleSection storageKey="croo:dash:quick-tasks-collapsed" title="Quick Tasks" icon={ClipboardList}
              tone="orange" count={total - doneCount}
              collapsedSummary={`${doneCount} of ${total} done${overdueCount ? ` · ${overdueCount} overdue` : ""}`}>
              {rows.map(r => <div key={r.key}>{r.node}</div>)}
            </CollapsibleSection>
          )}
          {afterEventsContent}
          {selectedTask && (
            <TemporaryTaskDetailsDialog open={!!selectedTask} onOpenChange={(open) => !open && setSelectedTask(null)}
              task={selectedTask} onComplete={handleTaskComplete} />
          )}
          {selectedOrder && (
            <Dialog open={!!selectedOrder} onOpenChange={(open) => !open && setSelectedOrder(null)}>
              <AppDialogContent className="max-w-md">
                <AppDialogHeader>
                  <DialogTitle className="flex items-center gap-2"><ChefHat className="h-5 w-5" />{selectedOrder.order_number ? `Order #${selectedOrder.order_number}` : "Catering Order"}</DialogTitle>
                </AppDialogHeader>
                <AppDialogBody>
                <div className="space-y-4">
                  <div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">Customer</span><span className="font-medium">{selectedOrder.customer_name}</span></div>
                  <div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">Pickup</span><span className="text-primary font-medium">Today at {formatTime(selectedOrder.pickup_time)}</span></div>
                  {canComplete && selectedOrder.status !== "completed" && (
                    <Button className="w-full" size="lg" onClick={() => handleCateringComplete(selectedOrder)}><Check className="h-5 w-5 mr-2" />Mark Complete</Button>
                  )}
                </div>
                </AppDialogBody>
              </AppDialogContent>
            </Dialog>
          )}
        </>
      );
    }

    const eventItems = badgeItems.filter(i => i.isEvent);
    const otherItems = badgeItems.filter(i => !i.isEvent);
    const beforeContent = eventItems;
    const afterContent = otherItems;

    const renderPill = (item: typeof badgeItems[0]) => {
      const pill = (
      <TemporaryTaskCard
        key={item.id}
        id={item.id}
        title={item.label}
        icon={item.icon}
        accentColor={item.color}
        variant={item.variant}
        onAction={item.onClick}
        subtasksCompleted={item.subtasksCompleted}
        subtasksTotal={item.subtasksTotal}
        badge={item.progress ? { label: item.progress } : undefined}
      />
      );
      return item.eventId ? pulseWrap(item.eventId, pill) : pill;
    };


    return (
      <>
        {beforeContent.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
            {beforeContent.map(renderPill)}
          </div>
        )}
        {afterEventsContent}
        {afterContent.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
            {afterContent.map(renderPill)}
          </div>
        )}

        {selectedTask && (
          <TemporaryTaskDetailsDialog
            open={!!selectedTask}
            onOpenChange={(open) => !open && setSelectedTask(null)}
            task={selectedTask}
            onComplete={handleTaskComplete}
          />
        )}

        {/* Catering Order Details Dialog */}
        <Dialog open={!!selectedOrder} onOpenChange={() => setSelectedOrder(null)}>
          <AppDialogContent className="max-w-md">
            <AppDialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ChefHat className="h-5 w-5" />
                Catering Order
              </DialogTitle>
            </AppDialogHeader>
            <AppDialogBody>
            {selectedOrder && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">Customer</span>
                    <span className="font-medium">{selectedOrder.customer_name}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">Pickup</span>
                    <span className="text-primary font-medium">Today at {formatTime(selectedOrder.pickup_time)}</span>
                  </div>
                </div>
                {canComplete && (
                  <Button className="w-full" size="lg" onClick={() => handleCateringComplete(selectedOrder)}>
                    <Check className="h-5 w-5 mr-2" />
                    Mark Completed
                  </Button>
                )}
              </div>
            )}
            </AppDialogBody>
          </AppDialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <>
      {/* Event tasks — prioritized to top */}
      {incompleteEventTasks.map((task) => pulseWrap(task.id,
        <TemporaryTaskCard
          key={`event-${task.id}`}
          id={task.id}
          title={task.event_name}
          subtitle={task.event_time}
          icon={CalendarCheck}
          accentColor={task.category?.color || "#6366f1"}
          variant={task.category?.color ? undefined : 'user'}
          onAction={() => handleEventTaskComplete(task.id)}
          isLoading={completingEventTask === task.id}
          iconStyle="minimal"
          badge={{ label: "EVENT", color: task.category?.color || "#6366f1" }} 
        />
      ))}


      {/* Incomplete temporary tasks */}
      {incompleteTasks.map((task) => {
        const counts = subtaskCounts[task.id];
        return (
          <TemporaryTaskCard
            key={task.id}
            id={task.id}
            title={task.title}
            subtitle={task.description || undefined}
            icon={getIconComponent(task.icon_name === "opus_logo" ? "GraduationCap" : (task.icon_name || "ClipboardList"))}
            accentColor={task.accent_color || "#8B5CF6"}
            variant={task.accent_color ? undefined : 'user'}
            buttonLabel={task.write_up_id ? "Sign" : task.schedule_id ? "Review" : undefined}
            onAction={() => openTask(task)}
            taskStyle={(task.task_style as "standard" | "alarm") || "standard"}
            showShare={!!task.shareable}
            subtasksCompleted={counts?.completed}
            subtasksTotal={counts?.total}
            isOpusTask={task.icon_name === "opus_logo"} 
          />
        );
      })}

      {/* Pending catering orders */}
      {pendingOrders.map((order) => (
        <TemporaryTaskCard
          key={`catering-${order.id}`}
          id={order.id}
          title={order.customer_name}
          subtitle={`Pickup: ${formatTime(order.pickup_time)}`}
          icon={ChefHat}
          accentColor={ORANGE_COLOR}
          variant="system"
          buttonLabel="Done"
          onAction={() => setSelectedOrder(order)}
          badge={{ label: `${order.items.length} items` }}
        />
      ))}

      {/* Completed tasks with strikethrough */}
      {showCompleted && completedTasks.map((task) => (
        <div key={task.id} className="relative opacity-60">
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
            <div className="h-[2px] w-[90%] bg-muted-foreground/50" />
          </div>
          <TemporaryTaskCard
            id={task.id}
            title={task.title}
            subtitle={task.description || undefined}
            icon={Check}
            accentColor="#22c55e"
            buttonLabel="Done"
            onAction={() => { if (canUndoRegularTask(task)) handleUndo("task", task.id); }}
            taskStyle="standard"
          />
        </div>
      ))}

      {/* Completed catering orders with strikethrough */}
      {showCompleted && completedOrders.map((order) => (
        <div key={`catering-done-${order.id}`} className="relative opacity-60">
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
            <div className="h-[2px] w-[90%] bg-muted-foreground/50" />
          </div>
          <TemporaryTaskCard
            id={order.id}
            title={order.customer_name}
            subtitle={`Pickup: ${formatTime(order.pickup_time)}`}
            icon={Check}
            accentColor="#22c55e"
            buttonLabel="Done"
            onAction={() => handleUndo("catering", order.id)}
          />
        </div>
      ))}

      {/* Completed event tasks with strikethrough */}
      {showCompleted && completedEventTasks.map((task) => (
        <div key={`event-done-${task.id}`} className="relative opacity-60">
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
            <div className="h-[2px] w-[90%] bg-muted-foreground/50" />
          </div>
          <TemporaryTaskCard
            id={task.id}
            title={task.event_name}
            subtitle={task.event_time}
            icon={CalendarCheck}
            accentColor={task.category?.color || "#6366f1"}
            onAction={() => handleUndo("event", task.id)}
            iconStyle="minimal"
          />
        </div>
      ))}

      {selectedTask && (
        <TemporaryTaskDetailsDialog
          open={!!selectedTask}
          onOpenChange={(open) => !open && setSelectedTask(null)}
          task={selectedTask}
          onComplete={handleTaskComplete}
        />
      )}

      {/* Catering Order Details Dialog */}
      <Dialog open={!!selectedOrder} onOpenChange={() => setSelectedOrder(null)}>
        <AppDialogContent className="max-w-md">
          <AppDialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ChefHat className="h-5 w-5" />
              Catering Order
            </DialogTitle>
          </AppDialogHeader>
          <AppDialogBody>
          {selectedOrder && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Customer</span>
                  <span className="font-medium">{selectedOrder.customer_name}</span>
                </div>
                {selectedOrder.order_number && (
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">Order #</span>
                    <span>{selectedOrder.order_number}</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Pickup</span>
                  <span className="text-primary font-medium">
                    Today at {formatTime(selectedOrder.pickup_time)}
                  </span>
                </div>
                {selectedOrder.headcount && (
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">Headcount</span>
                    <span>{selectedOrder.headcount}</span>
                  </div>
                )}
              </div>

              <div className="border-t pt-4">
                <h4 className="font-medium mb-2">Items</h4>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {selectedOrder.items.map((item, idx) => (
                    <div key={idx} className="flex items-start gap-3 text-sm">
                      <span className="font-medium min-w-[24px]">{item.quantity}x</span>
                      <div>
                        <span>{item.item}</span>
                        {item.notes && (
                          <p className="text-xs text-muted-foreground">{item.notes}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {selectedOrder.notes && (
                <div className="border-t pt-4">
                  <h4 className="font-medium mb-1">Notes</h4>
                  <p className="text-sm text-muted-foreground">{selectedOrder.notes}</p>
                </div>
              )}

              {canComplete && (
                <Button
                  className="w-full"
                  size="lg"
                  onClick={() => handleCateringComplete(selectedOrder)}
                >
                  <Check className="h-5 w-5 mr-2" />
                  Mark Completed
                </Button>
              )}
            </div>
          )}
          </AppDialogBody>
        </AppDialogContent>
      </Dialog>
    </>
  );
}