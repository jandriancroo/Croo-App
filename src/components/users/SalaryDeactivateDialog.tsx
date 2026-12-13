import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';

export interface SalaryDeactivateDialogProps {
  open: boolean;
  personName: string;
  weeklySalary: number;
  today: string;
  onCancel: () => void;
  onConfirm: () => void;
}

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/**
 * Deactivating someone on salary (RC-123 v2). The server ends the salary itself (trigger on profiles.is_active):
 * today stays posted, later days are $0, and earlier days keep what was booked.
 */
export function SalaryDeactivateDialog({ open, personName, weeklySalary, today, onCancel, onConfirm }: SalaryDeactivateDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {personName}?</AlertDialogTitle>
          <AlertDialogDescription>
            {personName} is on salary ({money(weeklySalary)}/week). Deactivating ends the salary after today ({today}).
            Days already posted keep what was booked. If they come back, the same salary and store split start again that day.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Deactivate</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
