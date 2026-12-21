import { useRef, useState } from "react";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Check, Plus, Minus, Box } from "lucide-react";
import { 
  MetricType, 
  METRIC_CONFIGS, 
  METRIC_GROUPS,
} from "./DashboardWidget";
import { THEME_COLORS, ThemeColorKey, getThemeColorClass } from "@/utils/themeColors";
import { DataTileBuilder } from "./DataTileBuilder";
import { useCanAddDashboardCube } from "@/hooks/useCanAddDashboardCube";

export interface New3DCubeConfig {
  title?: string; // Legacy single title (optional now)
  faceMetrics: MetricType[][]; // Array of faces, each face has up to 5 metrics (4 corners + 1 center)
  faceTitles: string[]; // Title for each face
  numFaces: number;
  accentColor: string;
}

interface Add3DCubeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (config: New3DCubeConfig) => void;
  defaultColorIndex?: number;
}

export function Add3DCubeDialog({
  open,
  onOpenChange,
  onAdd,
  defaultColorIndex = 0,
}: Add3DCubeDialogProps) {
  const canAddCube = useCanAddDashboardCube();
  const [numFaces, setNumFaces] = useState(2);
  const [activeFace, setActiveFace] = useState(0);
  const [faceTitles, setFaceTitles] = useState<string[]>(['', '', '', '']);
  const [accentColor, setAccentColor] = useState<ThemeColorKey>(THEME_COLORS[defaultColorIndex % THEME_COLORS.length].key);
  const [faceMetrics, setFaceMetrics] = useState<MetricType[][]>([[], [], [], []]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingKioskMetric, setPendingKioskMetric] = useState<MetricType | null>(null);
  const [kioskConfirmed, setKioskConfirmed] = useState(false);
  const pendingApply = useRef<(() => void) | null>(null);

  const resetDialog = () => {
    setNumFaces(2);
    setActiveFace(0);
    setFaceTitles(['', '', '', '']);
    setAccentColor(THEME_COLORS[defaultColorIndex % THEME_COLORS.length].key);
    setFaceMetrics([[], [], [], []]);
    setIsSubmitting(false);
    setPendingKioskMetric(null);
    setKioskConfirmed(false);
  };

  const handleClose = (isOpen: boolean) => {
    if (!isOpen) {
      resetDialog();
    }
    onOpenChange(isOpen);
  };

  const isKioskMetric = (m: MetricType) => String(m).startsWith('kiosk_');

  const applyToggle = (metric: MetricType) => {
    const currentFaceMetrics = faceMetrics[activeFace];
    const maxMetrics = 5; // 4 corners + 1 center

    if (currentFaceMetrics.includes(metric)) {
      const updated = [...faceMetrics];
      updated[activeFace] = currentFaceMetrics.filter(m => m !== metric);
      setFaceMetrics(updated);
    } else if (currentFaceMetrics.length < maxMetrics) {
      const updated = [...faceMetrics];
      updated[activeFace] = [...currentFaceMetrics, metric];
      setFaceMetrics(updated);
    }
  };

  const toggleMetric = (metric: MetricType) => {
    const alreadySelected = faceMetrics[activeFace].includes(metric);
    if (!alreadySelected && isKioskMetric(metric) && !kioskConfirmed) {
      setPendingKioskMetric(metric);
      return;
    }
    applyToggle(metric);
  };

  const handleAddCube = async () => {
    if (!canAddCube || isSubmitting) return;
    
    // Get only the faces we're using
    const usedFaces = faceMetrics.slice(0, numFaces);
    const usedTitles = faceTitles.slice(0, numFaces);
    
    // Check that at least one face has metrics
    const hasAnyMetrics = usedFaces.some(face => face.length > 0);
    if (!hasAnyMetrics) return;

    setIsSubmitting(true);
    
    try {
      await onAdd({
        faceMetrics: usedFaces,
        faceTitles: usedTitles,
        numFaces,
        accentColor,
      });
      handleClose(false);
    } catch (error) {
      console.error('Error adding cube:', error);
      setIsSubmitting(false);
    }
  };

  const currentFaceMetrics = faceMetrics[activeFace];
  const usedFaces = faceMetrics.slice(0, numFaces);
  const totalMetrics = usedFaces.reduce((sum, face) => sum + face.length, 0);
  const hasAnyMetrics = totalMetrics > 0;

  // Check if a metric is used on another face
  const isMetricUsedElsewhere = (metric: MetricType) => {
    return faceMetrics.some((face, idx) => idx !== activeFace && idx < numFaces && face.includes(metric));
  };

  if (!canAddCube) return null;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <AppDialogContent className="max-w-md">
        <AppDialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Box className="h-5 w-5" />
            Add 3D Data Cube
          </DialogTitle>
        </AppDialogHeader>
        <AppDialogBody>

        <div className="space-y-5 py-2">
          {/* Build the cube on the tile itself */}
          <DataTileBuilder
            faceMetrics={faceMetrics}
            setFaceMetrics={setFaceMetrics}
            faceTitles={faceTitles}
            setFaceTitles={setFaceTitles}
            numFaces={numFaces}
            setNumFaces={setNumFaces}
            activeFace={activeFace}
            setActiveFace={setActiveFace}
            accentColor={accentColor}
            onAccentColor={setAccentColor}
            confirmMetric={(m, apply) => {
              if (isKioskMetric(m) && !kioskConfirmed) {
                setPendingKioskMetric(m);
                pendingApply.current = apply;
              } else apply();
            }}
          />

          {/* Preview indicator */}
          <div className="flex items-center justify-center gap-2 py-2">
            <div 
              className={`w-12 h-12 rounded-lg flex items-center justify-center text-white font-bold text-lg ${getThemeColorClass(accentColor)}`}
            >
              {totalMetrics}
            </div>
            <div className="text-sm text-muted-foreground">
              <div>Total metrics across {numFaces} face{numFaces > 1 ? 's' : ''}</div>
              <div className="text-xs">
                {numFaces > 1 ? 'Rotates every 10 seconds' : 'Static display'}
              </div>
            </div>
          </div>
        </div>
        </AppDialogBody>
        <AppDialogFooter>
          <Button
            onClick={handleAddCube}
            disabled={!hasAnyMetrics || isSubmitting}
          >
            {isSubmitting ? 'Adding...' : 'Add 3D Cube'}
          </Button>
        </AppDialogFooter>
      </AppDialogContent>

      <AlertDialog open={!!pendingKioskMetric} onOpenChange={(o) => !o && setPendingKioskMetric(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Kiosk metric — confirm</AlertDialogTitle>
            <AlertDialogDescription>
              Only enable kiosk metrics if this store has a customer self-order kiosk in the lobby.
              Otherwise these tiles will show $0 and won't be useful.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingKioskMetric(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingKioskMetric) {
                  setKioskConfirmed(true);
                  pendingApply.current?.();
                  pendingApply.current = null;
                  setPendingKioskMetric(null);
                }
              }}
            >
              Yes, we have a kiosk
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
