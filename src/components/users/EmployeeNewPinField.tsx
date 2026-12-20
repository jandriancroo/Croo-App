import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useConfirmCountdown } from "@/hooks/useConfirmCountdown";
import { Eye, EyeOff, Copy, ShieldCheck, Clock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";

type PinResult = {
  success: boolean;
  error?: string;
  status?: "revealed" | "not_viewable" | "not_set";
  pin?: string;
};

/** Admin reveals are logged RPC calls, never query-cache entries. Self reveal retains its existing behavior. */
export function EmployeeNewPinField({ userId, canManage, fullName = "This person", open = true }: {
  userId: string;
  canManage: boolean;
  fullName?: string;
  open?: boolean;
}) {
  const qc = useQueryClient();
  const [revealed, setRevealed] = useState(false);
  const [revealedPin, setRevealedPin] = useState<string | null>(null);
  const [notViewable, setNotViewable] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pin, setPin] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState<"reveal" | "generate" | "save" | null>(null);
  const remaining = useConfirmCountdown(confirmOpen, 5);
  // Ignore requests finishing after hide/close, a target change or unmount.
  const requestVersion = useRef(0);
  useEffect(() => {
    requestVersion.current++;
    setRevealed(false); setRevealedPin(null); setNotViewable(false);
    setEditing(false); setPin(""); setConfirmOpen(false); setBusy(null);
    return () => { requestVersion.current++; };
  }, [userId, open, canManage]);

  const { data, isLoading } = useQuery({
    queryKey: ["employee-new-pin", userId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_punch_pin_for_user", { _user_id: userId });
      if (error) throw error;
      return data?.[0] ?? null;
    },
    enabled: !!userId && open,
    staleTime: 60 * 1000,
  });
  const hasPin = !!data?.pin_pending;
  const selfPlain = !canManage ? data?.pin_pending_plaintext : null;
  const visiblePin = canManage ? revealedPin : selfPlain;
  const setAt = data?.pin_pending_set_at;

  const hide = () => {
    requestVersion.current++;
    setRevealed(false); setRevealedPin(null); setNotViewable(false);
  };
  const reveal = async () => {
    if (busy) return;
    if (revealed) { hide(); return; }
    if (!canManage) { setRevealed(true); return; }
    const version = requestVersion.current;
    setBusy("reveal");
    try {
      const { data, error } = await supabase.rpc("admin_reveal_six_digit_pin", { _target: userId });
      if (version !== requestVersion.current) return;
      if (error) throw error;
      const result = data as PinResult;
      if (!result?.success) throw new Error(result?.error || "Couldn't reveal PIN.");
      setRevealed(result.status !== "not_set");
      setNotViewable(result.status === "not_viewable");
      setRevealedPin(result.status === "revealed" ? result.pin ?? null : null);
      if (result.status === "not_set") void qc.invalidateQueries({ queryKey: ["employee-new-pin", userId] });
    } catch (error) {
      if (version === requestVersion.current) toast.error(error instanceof Error ? error.message : (error as { message?: string })?.message || "Couldn't reveal PIN.");
    } finally { if (version === requestVersion.current) setBusy(null); }
  };
  const generate = async () => {
    if (busy || !canManage) return;
    const version = requestVersion.current;
    setBusy("generate");
    try {
      const { data, error } = await supabase.rpc("admin_generate_six_digit_pin", { _target: userId });
      if (version !== requestVersion.current) return;
      if (error) throw error;
      const result = data as PinResult;
      if (!result?.success || !result.pin) throw new Error(result?.error || "Couldn't generate PIN.");
      setPin(result.pin);
    } catch (error) {
      if (version === requestVersion.current) toast.error(error instanceof Error ? error.message : (error as { message?: string })?.message || "Couldn't generate PIN.");
    } finally { if (version === requestVersion.current) setBusy(null); }
  };
  const save = async () => {
    if (busy || remaining > 0 || !canManage || !/^\d{6}$/.test(pin)) return;
    const version = requestVersion.current;
    setBusy("save");
    try {
      const { data, error } = await supabase.rpc("admin_save_six_digit_pin", { _target: userId, _pin: pin });
      if (version !== requestVersion.current) return;
      if (error) throw error;
      const result = data as PinResult;
      if (!result?.success) throw new Error(result?.error || "Couldn't save PIN.");
      toast.success("6-digit PIN saved");
      hide(); setEditing(false); setPin(""); setConfirmOpen(false); setBusy(null);
      void qc.invalidateQueries({ queryKey: ["employee-new-pin", userId] });
    } catch (error) {
      if (version === requestVersion.current) toast.error(error instanceof Error ? error.message : (error as { message?: string })?.message || "Couldn't save PIN.");
    } finally { if (version === requestVersion.current) setBusy(null); }
  };

  return (
    <div className="space-y-2">
      <Label className="text-sm font-medium text-foreground flex items-center gap-1.5">
        <ShieldCheck className="h-3.5 w-3.5 text-primary" />6-digit punch PIN
      </Label>
      {isLoading ? <div className="h-10 rounded-md border bg-muted/40 animate-pulse" /> : !hasPin ? (
        <div className="h-10 px-3 flex items-center justify-center rounded-md border border-dashed border-amber-500/40 bg-amber-500/5 text-xs text-amber-700 dark:text-amber-400 font-medium">Not set yet</div>
      ) : (
        <div className="flex items-center gap-2">
          <div className={`flex-1 min-h-10 text-center flex items-center justify-center rounded-md border bg-background ${notViewable ? "text-xs px-2 py-2" : "font-mono text-base tracking-[0.4em]"}`}>
            {notViewable ? "Not viewable — set a new PIN to view" : revealed && visiblePin ? visiblePin : "••••••"}
          </div>
          {(canManage || selfPlain) && (
            <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" disabled={!!busy} onClick={() => void reveal()} aria-label={revealed ? "Hide" : "Reveal"}>
              {busy === "reveal" ? <Loader2 className="h-4 w-4 animate-spin" /> : revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          )}
          {revealed && visiblePin && (
            <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => { void navigator.clipboard.writeText(visiblePin); toast.success("Copied"); }} aria-label="Copy"><Copy className="h-4 w-4" /></Button>
          )}
        </div>
      )}
      <p className="text-xs text-muted-foreground flex items-center gap-1">
        {hasPin && setAt ? <><Clock className="h-3 w-3" />Set {formatDistanceToNow(new Date(setAt), { addSuffix: true })}</> : "Used at the punch clock after flip night"}
      </p>
      {canManage && !editing && <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={() => { hide(); setEditing(true); }}>Edit</Button>}
      {canManage && editing && (
        <div className="space-y-2">
          <Label htmlFor={`six-digit-pin-${userId}`}>New 6-digit PIN</Label>
          <Input id={`six-digit-pin-${userId}`} inputMode="numeric" autoComplete="off" maxLength={6} value={pin} disabled={!!busy} onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} className="text-center font-mono tracking-[0.4em]" />
          <Button type="button" variant="outline" className="w-full" disabled={!!busy} onClick={() => void generate()}>{busy === "generate" && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Generate</Button>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" disabled={!!busy} onClick={() => { setEditing(false); setPin(""); }}>Cancel</Button>
            <Button type="button" disabled={!!busy || !/^\d{6}$/.test(pin)} onClick={() => setConfirmOpen(true)}>Save</Button>
          </div>
        </div>
      )}
      <AlertDialog open={confirmOpen && open} onOpenChange={next => { if (!busy) setConfirmOpen(next); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Save new 6-digit PIN?</AlertDialogTitle>
            <AlertDialogDescription>This replaces {fullName}'s 6-digit punch PIN. Their old PIN stops working at the punch clock.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={remaining > 0 || !!busy} onClick={e => { e.preventDefault(); void save(); }}>
              {busy === "save" && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {remaining > 0 ? `Save in ${remaining}s…` : busy === "save" ? "Saving…" : "Save new 6-digit PIN"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
