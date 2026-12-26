import { PageTitle } from '@/components/PageTitle';
import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { DuoPage } from '@/components/duo/DuoPage';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useUserRole } from "@/hooks/useUserRole";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Upload, X, Plus, Cake, ArrowLeft, Eye, Crop } from "lucide-react";
import { compressImage } from "@/utils/imageCompression";

import { ImageCropDialog } from "@/components/ImageCropDialog";
import { useLocationTimezone } from "@/hooks/useLocationTimezone";
import { PunchClockThemeRow } from "@/components/punchclock/settings/PunchClockThemeRow";
import { activeThemeId, buildScheduleWindow, themeTiming, type ScheduleDraft } from "@/lib/punchClockSettings";
import { TabletModeToggle } from "@/components/punchclock/TabletModeToggle";

interface ThemeSlide {
  imageUrl: string;
  text: string;
}

interface PunchClockTheme {
  id: string;
  name: string;
  background_urls: string[];
  overlay_texts: string[];
  text_color: string;
  text_shadow: boolean;
  text_position: 'overlay' | 'below';
  slide_duration: number;
  start_at: string | null;
  end_at: string | null;
  is_active: boolean;
  is_builtin?: boolean;
}

// Default built-in themes (seeded if not in DB)
const BUILTIN_THEMES: Omit<PunchClockTheme, 'id' | 'start_at' | 'end_at' | 'is_active'>[] = [
  {
    name: "Nature & Random Facts",
    background_urls: ["https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=800&q=80"],
    overlay_texts: ["Did you know? Honey never spoils."],
    text_color: "#FFFFFF",
    text_shadow: false,
    text_position: 'overlay' as const,
    slide_duration: 10,
    is_builtin: true,
  },
  {
    name: "Historical & Wise Quotes",
    background_urls: ["https://images.unsplash.com/photo-1499856871958-5b9627545d1a?w=800&q=80"],
    overlay_texts: ['"The only way to do great work is to love what you do." - Steve Jobs'],
    text_color: "#FFFFFF",
    text_shadow: false,
    text_position: 'overlay' as const,
    slide_duration: 10,
    is_builtin: true,
  },
];

export default function PunchClockCustomization() {
  const { locationId } = useParams();
  // Schedule dates are the STORE's wall clock (not the phone's) — theme wiring fix 2.
  const { timezone: storeTimezone } = useLocationTimezone(locationId);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toast } = useToast();
  const { isAdmin, loading: roleLoading } = useUserRole();

  // Redirect non-admins away
  useEffect(() => {
    if (!roleLoading && !isAdmin) {
      navigate('/dashboard', { replace: true });
    }
  }, [roleLoading, isAdmin, navigate]);
  const fileInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  
  const [locationName, setLocationName] = useState("");
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [birthdayEventsEnabled, setBirthdayEventsEnabled] = useState(true);
  const [birthdaySaving, setBirthdaySaving] = useState(false);
  const [uploading, setUploading] = useState<number | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [previewSlideIndex, setPreviewSlideIndex] = useState(0);

  // Themes list. The store's current theme is ONLY what location_settings saved
  // (punch_clock_background_url) — never "first in list". Settings and themes load together so the
  // Active marker can't race.
  const [themes, setThemes] = useState<PunchClockTheme[]>([]);
  const [themesLoading, setThemesLoading] = useState(true);
  const [savedValue, setSavedValue] = useState<string | null>(null);
  const [savingThemeId, setSavingThemeId] = useState<string | null>(null);
  const activeId = activeThemeId(savedValue, themes);

  // Theme editor state (edit dialog)
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTheme, setEditingTheme] = useState<PunchClockTheme | null>(null);
  
  // Form state for theme editor
  const [formName, setFormName] = useState("");
  const [formSlides, setFormSlides] = useState<ThemeSlide[]>([{ imageUrl: "", text: "" }]);
  const [formTextColor, setFormTextColor] = useState("#FFFFFF");
  const [formTextShadow, setFormTextShadow] = useState(false);
  const [formTextPosition, setFormTextPosition] = useState<'overlay' | 'below'>('overlay');
  const [formSlideDuration, setFormSlideDuration] = useState(10);
  
  // Image crop state
  const [cropDialogOpen, setCropDialogOpen] = useState(false);
  const [cropImageSrc, setCropImageSrc] = useState<string>("");
  const [cropSlideIndex, setCropSlideIndex] = useState<number>(0);

  useEffect(() => {
    if (locationId) {
      fetchLocation();
      loadAll();
    }
  }, [locationId]);

  const fetchLocation = async () => {
    const { data } = await supabase
      .from("locations")
      .select("name")
      .eq("id", locationId)
      .single();
    if (data) setLocationName(data.name);
  };

  const fetchSettings = async () => {
    if (!locationId) return;
    const { data, error } = await supabase
      .from("location_settings")
      .select("id, punch_clock_background_url, birthday_events_enabled")
      .eq("location_id", locationId)
      .maybeSingle();
    if (error) {
      console.error("Error fetching settings:", error);
      return;
    }
    setSettingsId(data?.id ?? null);
    setBirthdayEventsEnabled(data?.birthday_events_enabled ?? true);
    setSavedValue(data?.punch_clock_background_url ?? null);
  };

  const loadAll = async () => {
    setThemesLoading(true);
    try {
      await Promise.all([fetchSettings(), fetchThemes()]);
    } finally {
      setThemesLoading(false);
    }
  };

  const fetchThemes = async () => {
    if (!locationId) return;

    try {
      const { data, error } = await supabase
        .from("punch_clock_templates")
        .select("*, slide_duration")
        .eq("location_id", locationId)
        .order("created_at", { ascending: true });

      if (error) throw error;
      
      let themesData = data || [];
      
      // Check if we need to seed built-in themes (by name)
      const existingNames = themesData.map(t => t.name);
      const missingBuiltins = BUILTIN_THEMES.filter(bt => !existingNames.includes(bt.name));
      
      if (missingBuiltins.length > 0) {
        // Seed missing built-in themes
        const seedPromises = missingBuiltins.map(theme => 
          supabase.from("punch_clock_templates").insert({
            location_id: locationId,
            name: theme.name,
            background_urls: theme.background_urls,
            overlay_texts: theme.overlay_texts,
            text_color: theme.text_color,
            text_shadow: theme.text_shadow,
            // "Always available" = no window at all. A non-null window means a
            // real, deliberately limited schedule that overrides the default.
            start_at: null,
            end_at: null,
            created_by: user?.id,
          }).select().single()
        );
        
        const results = await Promise.all(seedPromises);
        const newThemes = results.map(r => r.data).filter(Boolean) as any[];
        themesData = [...themesData, ...newThemes];
      }
      
      const formattedThemes: PunchClockTheme[] = themesData.map(t => ({
        id: t.id,
        name: t.name,
        background_urls: (t.background_urls as string[]) || [],
        overlay_texts: (t.overlay_texts as string[]) || [],
        text_color: t.text_color || "#FFFFFF",
        text_shadow: (t as any).text_shadow || false,
        text_position: ((t as any).text_position as 'overlay' | 'below') || 'overlay',
        slide_duration: (t as any).slide_duration ?? 10,
        start_at: t.start_at,
        end_at: t.end_at,
        is_active: t.is_active ?? true,
        is_builtin: (t as any).is_builtin || false,
      }));
      
      setThemes(formattedThemes);
      
    } catch (error) {
      console.error("Error fetching themes:", error);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, slideIndex: number) => {
    const file = e.target.files?.[0];
    if (!file || !locationId) return;

    // Read file and open crop dialog
    const reader = new FileReader();
    reader.onload = () => {
      setCropImageSrc(reader.result as string);
      setCropSlideIndex(slideIndex);
      setCropDialogOpen(true);
    };
    reader.readAsDataURL(file);
    
    // Reset file input so same file can be selected again
    e.target.value = '';
  };

  const handleCropComplete = async (croppedBlob: Blob) => {
    if (!locationId) return;
    
    setUploading(cropSlideIndex);
    try {
      const compressedFile = await compressImage(croppedBlob as File, 1920, 1080, 0.85);
      const fileName = `${locationId}/punch-clock-${Date.now()}-${cropSlideIndex}.jpg`;
      
      const { error: uploadError } = await supabase.storage
        .from("organization-branding")
        .upload(fileName, compressedFile, { upsert: true });

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from("organization-branding")
        .getPublicUrl(fileName);

      setFormSlides(prev => {
        const updated = [...prev];
        updated[cropSlideIndex] = { ...updated[cropSlideIndex], imageUrl: urlData.publicUrl };
        return updated;
      });
      toast({ title: "Image uploaded" });
    } catch (error) {
      console.error("Error uploading image:", error);
      toast({ title: "Upload failed", variant: "destructive" });
    } finally {
      setUploading(null);
    }
  };

  const handleEditImage = (slideIndex: number, imageUrl: string) => {
    setCropImageSrc(imageUrl);
    setCropSlideIndex(slideIndex);
    setCropDialogOpen(true);
  };

  // ---- Instant saves (no Apply button). Every save checks the error AND that a row changed, and
  // never says success when it failed. RLS decides who may write.
  const fail = (title: string, description?: string) => toast({ title, description, variant: "destructive" });

  /** Write location_settings fields for this store; true only when a row really changed. */
  const saveSettings = async (fields: Record<string, unknown>): Promise<boolean> => {
    if (!locationId) return false;
    const payload = { ...fields, updated_at: new Date().toISOString() };
    if (settingsId) {
      const { data, error } = await supabase
        .from("location_settings")
        .update(payload)
        .eq("location_id", locationId)
        .select("id");
      if (error) throw error;
      return (data?.length ?? 0) > 0;
    }
    const { data, error } = await supabase
      .from("location_settings")
      .insert({ location_id: locationId, ...payload })
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (data?.id) setSettingsId(data.id);
    return !!data?.id;
  };

  /** Update one theme row's window; true only when the row really changed. */
  const saveThemeWindow = async (themeId: string, start_at: string | null, end_at: string | null): Promise<boolean> => {
    const { data, error } = await supabase
      .from("punch_clock_templates")
      .update({ start_at, end_at })
      .eq("id", themeId)
      .select("id");
    if (error) throw error;
    return (data?.length ?? 0) > 0;
  };

  // Tap a row = make it the store's saved theme. Only Always Active themes can be the saved theme;
  // a scheduled theme is a temporary takeover and never overwrites it (theme wiring fix 2).
  const handleSelectTheme = async (theme: PunchClockTheme) => {
    if (theme.id === activeId || savingThemeId) return;
    if (themeTiming(theme) === "scheduled") {
      toast({ title: "This theme is scheduled", description: "It shows during its dates. Set it to Always Active to make it the store's theme." });
      return;
    }
    setSavingThemeId(theme.id);
    try {
      const ok = await saveSettings({ punch_clock_background_url: theme.id });
      if (!ok) return fail("Couldn't change the theme", "Nothing was saved. You may not have access to this store's settings.");
      setSavedValue(theme.id);
      toast({ title: "Theme updated", description: theme.name + " is now on the punch clock." });
    } catch (error) {
      console.error("Error selecting theme:", error);
      fail("Couldn't change the theme");
    } finally {
      setSavingThemeId(null);
    }
  };

  const handleSetAlways = async (theme: PunchClockTheme) => {
    if (savingThemeId) return;
    setSavingThemeId(theme.id);
    try {
      const ok = await saveThemeWindow(theme.id, null, null);
      if (!ok) return fail("Couldn't change the timing", "Nothing was saved.");
      setThemes(prev => prev.map(t => t.id === theme.id ? { ...t, start_at: null, end_at: null } : t));
      toast({ title: "Set to Always Active" });
    } catch (error) {
      console.error("Error saving timing:", error);
      fail("Couldn't change the timing");
    } finally {
      setSavingThemeId(null);
    }
  };

  // The store's current theme can't be scheduled: when the dates ended there would be nothing to go back to.
  const canSchedule = (theme: PunchClockTheme) => {
    if (theme.id !== activeId) return true;
    toast({ title: "This is the store's current theme", description: "Pick a different theme first, then schedule this one." });
    return false;
  };

  const handleSaveSchedule = async (theme: PunchClockTheme, draft: ScheduleDraft): Promise<boolean> => {
    if (!locationId) return false;
    const win = buildScheduleWindow(draft, storeTimezone);
    if (win.ok === false) {
      fail(win.error);
      return false;
    }
    setSavingThemeId(theme.id);
    try {
      // Block a window that collides with another scheduled theme at this store —
      // overlapping takeovers are ambiguous on the floor.
      const { data: clashes, error: clashError } = await supabase
        .from("punch_clock_templates")
        .select("name, start_at, end_at")
        .eq("location_id", locationId)
        .eq("is_active", true)
        .neq("id", theme.id)
        .not("start_at", "is", null)
        .not("end_at", "is", null)
        .lt("start_at", win.end_at)
        .gt("end_at", win.start_at);
      if (clashError) throw clashError;
      if (clashes && clashes.length > 0) {
        fail('Those dates overlap "' + clashes[0].name + '"', "Pick dates that don't clash, or set the other theme to Always Active.");
        return false;
      }
      const ok = await saveThemeWindow(theme.id, win.start_at, win.end_at);
      if (!ok) {
        fail("Couldn't save the schedule", "Nothing was saved.");
        return false;
      }
      setThemes(prev => prev.map(t => t.id === theme.id ? { ...t, start_at: win.start_at, end_at: win.end_at } : t));
      toast({ title: "Theme scheduled", description: "It shows on the punch clock during its dates, then the store's saved theme comes back." });
      return true;
    } catch (error) {
      console.error("Error saving schedule:", error);
      fail("Couldn't save the schedule");
      return false;
    } finally {
      setSavingThemeId(null);
    }
  };

  // Birthday Events: one store-wide switch, saved on its own.
  const handleBirthdayToggle = async (next: boolean) => {
    const prev = birthdayEventsEnabled;
    setBirthdayEventsEnabled(next);
    setBirthdaySaving(true);
    try {
      const ok = await saveSettings({ birthday_events_enabled: next });
      if (!ok) {
        setBirthdayEventsEnabled(prev);
        return fail("Couldn't save Birthday Events", "Nothing was saved.");
      }
      toast({ title: next ? "Birthday Events on" : "Birthday Events off" });
    } catch (error) {
      console.error("Error saving birthday events:", error);
      setBirthdayEventsEnabled(prev);
      fail("Couldn't save Birthday Events");
    } finally {
      setBirthdaySaving(false);
    }
  };

  const resetForm = () => {
    setFormName("");
    setFormSlides([{ imageUrl: "", text: "" }]);
    setFormTextColor("#FFFFFF");
    setFormTextShadow(false);
    setFormTextPosition('overlay');
    setFormSlideDuration(10);
    setEditingTheme(null);
  };

  const openCreateDialog = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEditDialog = (theme: PunchClockTheme) => {
    setEditingTheme(theme);
    setFormName(theme.name);
    setFormTextColor(theme.text_color);
    setFormTextShadow(theme.text_shadow);
    setFormTextPosition(theme.text_position || 'overlay');
    setFormSlideDuration(theme.slide_duration ?? 10);
    
    const slides: ThemeSlide[] = [];
    const maxLen = Math.max(theme.background_urls.length, theme.overlay_texts.length, 1);
    for (let i = 0; i < maxLen; i++) {
      slides.push({
        imageUrl: theme.background_urls[i] || "",
        text: theme.overlay_texts[i] || "",
      });
    }
    setFormSlides(slides);
    setDialogOpen(true);
  };

  const addSlide = () => {
    if (formSlides.length >= 10) return;
    setFormSlides(prev => [...prev, { imageUrl: "", text: "" }]);
  };

  const removeSlide = (index: number) => {
    if (formSlides.length <= 1) return;
    setFormSlides(prev => prev.filter((_, i) => i !== index));
  };

  const updateSlide = (index: number, field: "imageUrl" | "text", value: string) => {
    setFormSlides(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const handleSaveTheme = async () => {
    if (!locationId || !formName.trim()) {
      toast({ title: "Please enter a theme name", variant: "destructive" });
      return;
    }

    const validSlides = formSlides.filter(s => s.imageUrl || s.text);
    if (validSlides.length === 0) {
      toast({ title: "Please add at least one slide with an image or text", variant: "destructive" });
      return;
    }

    const backgroundUrls = validSlides.map(s => s.imageUrl).filter(Boolean);
    const overlayTexts = validSlides.map(s => s.text);

    try {
      if (editingTheme) {
        const { error } = await supabase
          .from("punch_clock_templates")
          .update({
            name: formName.trim(),
            background_urls: backgroundUrls,
            overlay_texts: overlayTexts,
            text_color: formTextColor,
            text_shadow: formTextShadow,
            text_position: formTextPosition,
            slide_duration: formSlideDuration,
          })
          .eq("id", editingTheme.id);

        if (error) throw error;
        toast({ title: "Theme updated" });
      } else {
        const { error } = await supabase
          .from("punch_clock_templates")
          .insert({
            location_id: locationId,
            name: formName.trim(),
            background_urls: backgroundUrls,
            overlay_texts: overlayTexts,
            text_color: formTextColor,
            text_shadow: formTextShadow,
            text_position: formTextPosition,
            slide_duration: formSlideDuration,
            start_at: null,
            end_at: null,
            created_by: user?.id,
          });

        if (error) throw error;
        toast({ title: "Theme created" });
      }

      setDialogOpen(false);
      resetForm();
      fetchThemes();
    } catch (error) {
      console.error("Error saving theme:", error);
      toast({ title: "Failed to save theme", variant: "destructive" });
    }
  };

  const handleDeleteTheme = async (id: string) => {
    if (!confirm("Delete this theme?")) return;

    try {
      const { data, error } = await supabase
        .from("punch_clock_templates")
        .delete()
        .eq("id", id)
        .select("id");

      if (error) throw error;
      if (!data?.length) {
        toast({ title: "Failed to delete theme", description: "Nothing was deleted.", variant: "destructive" });
        return;
      }
      
      setThemes(prev => prev.filter(t => t.id !== id));
      toast({ title: "Theme deleted" });
      loadAll();
    } catch (error) {
      console.error("Error deleting theme:", error);
      toast({ title: "Failed to delete theme", variant: "destructive" });
    }
  };

  // Get preview data based on current selection
  const getPreviewData = () => {
    const theme = themes.find(t => t.id === activeId);
    if (theme) {
      const validUrls = theme.background_urls.filter(url => url && url.trim() !== "");
      const slideCount = Math.max(validUrls.length, theme.overlay_texts.length, 1);
      const slideIdx = previewSlideIndex % slideCount;
      return {
        backgroundImage: validUrls[slideIdx] || validUrls[0] || null,
        overlayText: theme.overlay_texts[slideIdx] || "",
        textColor: theme.text_color,
        textShadow: theme.text_shadow,
        textPosition: theme.text_position || 'overlay',
        slideDuration: theme.slide_duration ?? 10,
      };
    }
    
    return {
      backgroundImage: null,
      overlayText: null,
      textColor: "#FFFFFF",
      textShadow: false,
      textPosition: 'overlay' as const,
      slideDuration: 10,
    };
  };

  const previewData = getPreviewData();
  
  // Auto-rotate preview slides using the theme's slide duration
  useEffect(() => {
    const durationMs = previewData.slideDuration * 1000;
    const timer = setInterval(() => {
      setPreviewSlideIndex(prev => prev + 1);
    }, durationMs);
    return () => clearInterval(timer);
  }, [previewData.slideDuration]);

  return (
    <Layout>
<DuoPage>
      <div className="[&>*:not(:first-child):not(:nth-child(2))]:mt-6 max-w-3xl mx-auto">
        {/* Header */}
        <PageTitle
          color="purple"
          leading={
            <Button variant="ghost" size="icon" onClick={() => navigate('/settings')}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
          }
          subtitle={<>{locationName} • Customize how the punch clock looks for employees</>}
          action={
            <Button variant="outline" onClick={() => setShowPreview(true)} disabled={!activeId}>
              <Eye className="h-4 w-4 mr-2" />
              Preview
            </Button>
          }
        >Punch clock settings</PageTitle>

        {/* 1. Tablet mode — the tablet sign-in ship's own toggle (org-admin only, audit-logged); this page doesn't own it */}
        <TabletModeToggle locationId={locationId} />

        {/* 2. One merged Themes list */}
        <Card>
          <CardHeader>
            <CardTitle>Themes</CardTitle>
            <CardDescription>Tap a theme to use it on the punch clock</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {themesLoading ? (
              <p className="text-sm text-muted-foreground">Loading themes...</p>
            ) : themes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No themes yet. Create your first theme.</p>
            ) : (
              themes.map((theme) => (
                <PunchClockThemeRow
                  key={theme.id}
                  theme={theme}
                  active={theme.id === activeId}
                  timezone={storeTimezone}
                  busy={savingThemeId !== null}
                  onSelect={() => handleSelectTheme(theme)}
                  onAlways={() => handleSetAlways(theme)}
                  canSchedule={() => canSchedule(theme)}
                  onSaveSchedule={(draft) => handleSaveSchedule(theme, draft)}
                  onEdit={() => openEditDialog(theme)}
                  onDelete={() => handleDeleteTheme(theme.id)}
                />
              ))
            )}

            {/* 3. New theme */}
            <button
              type="button"
              onClick={openCreateDialog}
              className="w-full flex items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary/40 py-3 text-sm font-medium text-primary hover:bg-primary/5 transition-colors"
            >
              <Plus className="h-4 w-4" />
              New theme
            </button>
          </CardContent>
        </Card>

        {/* 4. Birthday Events — store-wide, saved on its own */}
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between p-4 rounded-lg bg-muted/30">
              <div className="flex items-center gap-3">
                <Cake className="h-5 w-5 text-primary" />
                <div>
                  <Label htmlFor="birthday-events">Birthday Events</Label>
                  <p className="text-xs text-muted-foreground">
                    Birthday messages override all themes when active
                  </p>
                </div>
              </div>
              <Switch
                id="birthday-events"
                checked={birthdayEventsEnabled}
                disabled={birthdaySaving}
                onCheckedChange={handleBirthdayToggle}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Preview Dialog */}
      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="max-w-5xl p-0 overflow-hidden" aria-describedby={undefined}>
          <DialogHeader className="sr-only">
            <DialogTitle>Punch Clock Preview</DialogTitle>
          </DialogHeader>
          <div className="grid md:grid-cols-2">
            {/* Left Side - Theme Preview */}
            <div className={`relative min-h-[500px] flex flex-col transition-all duration-500 ${previewData.textPosition === 'below' ? '' : ''}`}>
              {/* Image Area */}
              <div
                className={`bg-cover bg-center transition-all duration-500 ${previewData.textPosition === 'below' ? 'flex-1' : 'absolute inset-0'}`}
                style={{ 
                  backgroundImage: previewData.backgroundImage 
                    ? `url(${previewData.backgroundImage})` 
                    : 'linear-gradient(135deg, hsl(var(--primary)) 0%, hsl(var(--primary)/0.7) 100%)'
                }}
              >
                {previewData.textPosition === 'overlay' && (
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/30 to-transparent" />
                )}
              </div>
              
              {/* Overlay mode content */}
              {previewData.textPosition === 'overlay' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-white p-8 z-10">
                  {previewData.overlayText && (
                    <div 
                      className={`text-4xl font-bold text-center max-w-sm ${previewData.textShadow ? '' : 'drop-shadow-lg'}`}
                      style={{ 
                        color: previewData.textColor,
                        textShadow: previewData.textShadow ? '2px 2px 4px rgba(0,0,0,0.9), -1px -1px 2px rgba(0,0,0,0.5), 0 0 20px rgba(0,0,0,0.8)' : undefined
                      }}
                    >
                      {previewData.overlayText}
                    </div>
                  )}
                </div>
              )}
              
              {/* Below mode content - text pinned under image */}
              {previewData.textPosition === 'below' && previewData.overlayText && (
                <div className="bg-background border-t border-border px-6 py-4">
                  <h2 className="text-2xl font-bold text-foreground text-center">
                    {previewData.overlayText}
                  </h2>
                </div>
              )}
            </div>

            {/* Right Side - Number Pad Preview */}
            <div className="p-8 flex flex-col justify-center bg-card">
              <div className="space-y-6">
                <div>
                  <h3 className="text-xl font-semibold mb-4 text-center">Enter Your PIN</h3>
                  <div className="text-center mb-6">
                    <div className="text-3xl font-mono tracking-widest h-16 flex items-center justify-center border-2 border-primary/20 rounded-lg bg-muted/50">
                      {'••••'}
                    </div>
                  </div>
                </div>
                
                <div className="grid grid-cols-3 gap-3">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                    <Button
                      key={num}
                      variant="outline"
                      size="lg"
                      className="h-14 text-xl font-semibold pointer-events-none"
                    >
                      {num}
                    </Button>
                  ))}
                  <Button
                    variant="ghost"
                    size="lg"
                    className="h-14 text-sm pointer-events-none"
                  >
                    Clear
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    className="h-14 text-xl font-semibold pointer-events-none"
                  >
                    0
                  </Button>
                  <Button
                    variant="ghost"
                    size="lg"
                    className="h-14 text-sm pointer-events-none"
                  >
                    ←
                  </Button>
                </div>

                <Button
                  className="w-full h-12 text-lg pointer-events-none"
                  disabled
                >
                  Enter
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Create/Edit Theme Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <AppDialogContent className="max-w-2xl">
          <AppDialogHeader>
            <DialogTitle>{editingTheme ? "Edit Theme" : "Create Theme"}</DialogTitle>
          </AppDialogHeader>
          <AppDialogBody>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Theme Name *</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g., Holiday Theme, Grand Opening"
              />
            </div>

            {/* Slides */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label>Slides ({formSlides.length}/10)</Label>
                {formSlides.length < 10 && (
                  <Button variant="outline" size="sm" onClick={addSlide}>
                    <Plus className="h-4 w-4 mr-1" />
                    Add Slide
                  </Button>
                )}
              </div>
              
              <div className="space-y-3">
                {formSlides.map((slide, index) => (
                  <div key={index} className="p-3 rounded-lg border bg-muted/20 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">Slide {index + 1}</span>
                      {formSlides.length > 1 && (
                        <Button variant="ghost" size="sm" onClick={() => removeSlide(index)}>
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    
                    {/* Image */}
                    {slide.imageUrl ? (
                      <div className="relative">
                        <div
                          className="w-full h-24 rounded-lg bg-cover bg-center border"
                          style={{ backgroundImage: `url(${slide.imageUrl})` }}
                        />
                        <div className="absolute top-1 right-1 flex gap-1">
                          <Button size="icon-sm"
                            variant="secondary"
                            className=""
                            onClick={() => handleEditImage(index, slide.imageUrl)}
                            title="Crop & Zoom"
                          >
                            <Crop className="h-3 w-3" />
                          </Button>
                          <Button size="icon-sm"
                            variant="destructive"
                            className=""
                            onClick={() => updateSlide(index, "imageUrl", "")}
                          >
                            <X className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className="w-full h-24 rounded-lg border-2 border-dashed border-muted-foreground/30 flex items-center justify-center cursor-pointer hover:border-muted-foreground/50 transition-colors"
                        onClick={() => fileInputRefs.current[index]?.click()}
                      >
                        <div className="text-center text-muted-foreground">
                          {uploading === index ? (
                            <p className="text-sm">Uploading...</p>
                          ) : (
                            <>
                              <Upload className="h-5 w-5 mx-auto mb-1" />
                              <p className="text-xs">Upload image</p>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                    <input
                      ref={el => fileInputRefs.current[index] = el}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e, index)}
                      disabled={uploading !== null}
                    />
                    
                    {/* Text */}
                    <Input
                      value={slide.text}
                      onChange={(e) => updateSlide(index, "text", e.target.value)}
                      placeholder="Text overlay for this slide (optional)"
                      maxLength={300}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Text Color */}
            <div className="space-y-2">
              <Label>Text Color</Label>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={formTextColor}
                  onChange={(e) => setFormTextColor(e.target.value)}
                  className="w-10 h-10 rounded border cursor-pointer"
                />
                <Input
                  value={formTextColor}
                  onChange={(e) => setFormTextColor(e.target.value)}
                  className="w-28"
                />
              </div>
            </div>

            {/* Text Shadow */}
            <div className="flex items-center justify-between p-3 rounded-lg bg-muted/30">
              <div>
                <Label>Text Shadow Outline</Label>
                <p className="text-xs text-muted-foreground">
                  Add shadow outline so text pops off the image
                </p>
              </div>
              <Switch
                checked={formTextShadow}
                onCheckedChange={setFormTextShadow}
              />
            </div>

            {/* Text Position */}
            <div className="space-y-2">
              <Label>Text Position</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={formTextPosition === "overlay" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setFormTextPosition('overlay')}
                >
                  Overlay on Image
                </Button>
                <Button
                  type="button"
                  variant={formTextPosition === "below" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setFormTextPosition('below')}
                >
                  Below Image
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Choose whether text appears on top of the image or in a separate area below it
              </p>
            </div>

            {/* Slide Duration */}
            <div className="space-y-2">
              <Label>Slide Duration</Label>
              <Select 
                value={formSlideDuration.toString()} 
                onValueChange={(v) => setFormSlideDuration(parseInt(v))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="5">5 seconds</SelectItem>
                  <SelectItem value="10">10 seconds (default)</SelectItem>
                  <SelectItem value="15">15 seconds</SelectItem>
                  <SelectItem value="20">20 seconds</SelectItem>
                  <SelectItem value="30">30 seconds</SelectItem>
                  <SelectItem value="45">45 seconds</SelectItem>
                  <SelectItem value="60">1 minute</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                How long each slide displays before transitioning to the next
              </p>
            </div>

          </div>
          </AppDialogBody>
          <AppDialogFooter className="sm:flex-col">
            <div className="flex justify-end gap-2 pt-4">
              <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveTheme}>
                {editingTheme ? "Update Theme" : "Create Theme"}
              </Button>
            </div>
          </AppDialogFooter>
        </AppDialogContent>
      </Dialog>

      {/* Image Crop Dialog */}
      <ImageCropDialog
        open={cropDialogOpen}
        onOpenChange={setCropDialogOpen}
        imageSrc={cropImageSrc}
        onCropComplete={handleCropComplete}
        cropShape="rect"
        aspect={3 / 4}
      />
    </DuoPage>
</Layout>
  );
}
