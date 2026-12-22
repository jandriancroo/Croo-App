// Schedule Settings > Event Categories card.
// Lists this store's event categories as colored chips. Each chip has a three-dot menu (same pattern as the
// shift template cards) with Edit (name + color) and Delete (asks first).
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader, AppDialogTitle, AppDialogDescription } from "@/components/ui/app-dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Copy, MoreVertical, Pencil, Tag, Trash2 } from "lucide-react";
import { CopyEventCategoriesDialog } from "@/components/schedule/CopyEventCategoriesDialog";
import { updateEventCategory, deleteEventCategory, countEventsInCategory } from "@/lib/scheduleEvents";
import { EVENT_COLORS } from "../../../supabase/functions/_shared/eventPlan";

export interface EventCategoryRow { id: string; name: string; color: string }

export function EventCategoriesCard({ locationId }: { locationId: string | null | undefined }) {
  const [categories, setCategories] = useState<EventCategoryRow[]>([]);
  const [copyOpen, setCopyOpen] = useState(false);
  const [editing, setEditing] = useState<EventCategoryRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState(EVENT_COLORS[0].hex);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<EventCategoryRow | null>(null);
  const [deleteCount, setDeleteCount] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);

  const fetchCategories = async () => {
    if (!locationId) return;
    const { data, error } = await supabase
      .from('event_categories')
      .select('id, name, color')
      .eq('location_id', locationId)
      .order('name');
    if (!error && data) setCategories(data);
  };
  useEffect(() => { fetchCategories(); }, [locationId]);

  const openEdit = (cat: EventCategoryRow) => {
    setEditing(cat);
    setEditName(cat.name);
    setEditColor(cat.color || EVENT_COLORS[0].hex);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const name = editName.trim();
    if (!name) { toast.error("Please enter a category name"); return; }
    if (categories.some(c => c.id !== editing.id && c.name.trim().toLowerCase() === name.toLowerCase())) {
      toast.error(`A category named "${name}" already exists`);
      return;
    }
    setSaving(true);
    try {
      await updateEventCategory({ id: editing.id, name, color: editColor });
      toast.success("Category updated");
      setEditing(null);
      fetchCategories();
    } catch {
      toast.error("Couldn't update category. Only admins can change event categories.");
    } finally {
      setSaving(false);
    }
  };

  const openDelete = async (cat: EventCategoryRow) => {
    setDeleting(cat);
    setDeleteCount(null);
    try {
      setDeleteCount(await countEventsInCategory(cat.id));
    } catch {
      setDeleteCount(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setRemoving(true);
    try {
      await deleteEventCategory(deleting.id, { requireDeleted: true });
      toast.success(`Category "${deleting.name}" deleted`);
      setDeleting(null);
      fetchCategories();
    } catch {
      toast.error("Couldn't delete category. Only admins can change event categories.");
    } finally {
      setRemoving(false);
    }
  };

  // A saved color outside the 10 presets (older data) still shows as a choice so saving keeps it.
  const colorChoices = EVENT_COLORS.map(c => c.hex);
  if (editing && editColor && !colorChoices.some(c => c.toLowerCase() === editing.color?.toLowerCase())) {
    colorChoices.unshift(editing.color);
  }

  const usageText = deleteCount === null
    ? "Any events that use it stay on the schedule; they just lose this category's label and color."
    : deleteCount === 0
      ? "No events use this category."
      : `${deleteCount} ${deleteCount === 1 ? "event uses" : "events use"} this category. ${deleteCount === 1 ? "It stays" : "They stay"} on the schedule and just ${deleteCount === 1 ? "loses" : "lose"} this category's label and color.`;

  return (
    <Card className="p-4 rounded-lg schedule-settings-events">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Tag className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-semibold text-base">Event Categories</h2>
        </div>
        {categories.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => setCopyOpen(true)}>
            <Copy className="h-4 w-4 mr-1" />
            Copy All
          </Button>
        )}
      </div>
      <p className="mb-2 text-xs text-muted-foreground">Label events on the schedule (catering, meetings, etc.)</p>
      {categories.length === 0 ? (
        <p className="text-sm text-muted-foreground">No event categories yet — create them from the schedule event form.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {categories.map(cat => (
            <div key={cat.id} className="flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-md text-sm" style={{ backgroundColor: cat.color + '20', color: cat.color }}>
              <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cat.color }} />
              {cat.name}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label={`Options for ${cat.name}`} className="ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded hover:bg-black/5">
                    <MoreVertical className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => openEdit(cat)}>
                    <Pencil className="h-4 w-4 mr-2" />Edit
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => openDelete(cat)} className="text-destructive focus:text-destructive">
                    <Trash2 className="h-4 w-4 mr-2" />Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!editing} onOpenChange={(open) => { if (!open && !saving) setEditing(null); }}>
        <AppDialogContent>
          <AppDialogHeader>
            <AppDialogTitle>Edit Event Category</AppDialogTitle>
            <AppDialogDescription className="sr-only">Change this category's name or color.</AppDialogDescription>
          </AppDialogHeader>
          <AppDialogBody>
            <form id="event-category-edit-form" className="space-y-4" onSubmit={(e) => { e.preventDefault(); saveEdit(); }}>
              <div>
                <Label htmlFor="event-category-name">Name</Label>
                <Input id="event-category-name" value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus />
              </div>
              <div>
                <Label>Color</Label>
                <div className="mt-2 grid grid-cols-5 gap-2 w-fit" role="radiogroup" aria-label="Category color">
                  {colorChoices.map((color) => (
                    <button
                      key={color}
                      type="button"
                      role="radio"
                      aria-checked={editColor.toLowerCase() === color.toLowerCase()}
                      aria-label={`Color ${color}`}
                      className={`w-8 h-8 rounded-md ${editColor.toLowerCase() === color.toLowerCase() ? "ring-2 ring-primary ring-offset-1" : ""}`}
                      style={{ backgroundColor: color }}
                      onClick={() => setEditColor(color)}
                    />
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-sm w-fit" style={{ backgroundColor: editColor + '20', color: editColor }}>
                <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: editColor }} />
                {editName.trim() || "Preview"}
              </div>
            </form>
          </AppDialogBody>
          <AppDialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditing(null)} disabled={saving}>Cancel</Button>
            <Button type="submit" form="event-category-edit-form" disabled={saving || !editName.trim()}>Save</Button>
          </AppDialogFooter>
        </AppDialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(open) => { if (!open && !removing) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete category “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>{usageText} This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground"
              disabled={removing}
              onClick={(e) => { e.preventDefault(); confirmDelete(); }}
            >
              Delete category
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CopyEventCategoriesDialog
        open={copyOpen}
        onOpenChange={setCopyOpen}
        categoryIds={categories.map(c => c.id)}
        categoryNames={categories.map(c => c.name)}
        onSuccess={fetchCategories}
      />
    </Card>
  );
}
