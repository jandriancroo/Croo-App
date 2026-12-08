import { useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useConfirmCountdown } from "@/hooks/useConfirmCountdown";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  fullName: string;
  onDeleted: () => void;
  countdownSeconds?: number;
}

async function serverMessage(error: any, data: any): Promise<string> {
  if (data?.error) return data.error;
  try {
    const body = await error?.context?.json?.();
    if (body?.error) return body.error;
  } catch { /* fall through */ }
  return error?.message || "Could not delete this person.";
}

const PermanentDeleteEmployeeDialog = ({ open, onOpenChange, userId, fullName, onDeleted, countdownSeconds = 5 }: Props) => {
  const remaining = useConfirmCountdown(open, countdownSeconds);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const ready = remaining === 0 && !busy;

  const confirm = async () => {
    if (!ready) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("user-service", { body: { action: "delete", userId } });
    setBusy(false);
    if (error || !data?.success) {
      toast({ title: "Not deleted", description: await serverMessage(error, data), variant: "destructive" });
      return;
    }
    toast({ title: "Permanently deleted", description: `${fullName} is now shown as "Former employee, ${fullName}".` });
    onOpenChange(false);
    onDeleted();
  };

  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-destructive">Permanently delete {fullName}?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm">
              <div>
                <p className="font-medium text-foreground">Goes away</p>
                <p>Name, email, phone, birthday, photo, login, store assignments, future shifts, notification and push settings.</p>
              </div>
              <div>
                <p className="font-medium text-foreground">Stays, shown as "Former employee, {fullName}"</p>
                <p>Clock-ins, pay and wage history, tips, Croo Cash, past shifts, messages, logbook, checklists and I-9 documents.</p>
              </div>
              <p className="font-medium text-destructive">This can't be undone from the app.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => { e.preventDefault(); void confirm(); }}
            disabled={!ready}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {remaining > 0 ? `Permanently delete in ${remaining}s…` : busy ? "Deleting…" : "Permanently delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default PermanentDeleteEmployeeDialog;
