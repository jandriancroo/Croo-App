import { useState, useMemo, useEffect } from "react";
import { fetchBlueprintCosts } from "@/utils/blueprintCostCalculation";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogHeader } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, X, Loader2, Search, FlaskConical, RefreshCw, AlertCircle, ChevronRight, Pizza, Layers, UtensilsCrossed, Package, Leaf, Copy, Archive } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import PanSizesSection from "./PanSizesSection";
import type { PanSizesConfig } from "./PanSizesSection";
import { TO_OZ, parsePackSizeRecipeBuilder } from "@/utils/legacy/conversionLegacy";
import { useBrandConversions } from "@/hooks/useBrandConversions";


type BlueprintType = "MI" | "CORE" | "BASE" | "PREP" | "INGREDIENT";

const BLUEPRINT_TYPE_OPTIONS: { value: BlueprintType; label: string; description: string; icon: React.ReactNode }[] = [
  { value: "MI", label: "Menu Item", description: "A sellable product (e.g., MD Pepperoni Pizza). Gets mapped to POS items.", icon: <Pizza className="h-5 w-5" /> },
  { value: "CORE", label: "Core Recipe", description: "Toppings + sauce combo that sits on a base (e.g., Pepperoni toppings).", icon: <Layers className="h-5 w-5" /> },
  { value: "BASE", label: "Base Recipe", description: "Dough + packaging foundation (e.g., Base - LG Pizza). Links to physical items.", icon: <Package className="h-5 w-5" /> },
  { value: "PREP", label: "Prep Recipe", description: "Staff-prepped items (e.g., Dough Batch, Red Sauce). Can be counted.", icon: <UtensilsCrossed className="h-5 w-5" /> },
  { value: "INGREDIENT", label: "Ingredient", description: "Raw vendor item reference (e.g., Flour, Pepperoni). No sub-recipes.", icon: <Leaf className="h-5 w-5" /> },
];

const CATALOG_SECTION_OPTIONS = [
  { value: "md_pizza", label: '11" Pizzas' },
  { value: "lg_pizza", label: '14" Pizzas' },
  { value: "half_pizza", label: "Half Pizzas" },
  { value: "detroit", label: "Detroit Pizzas" },
  { value: "salads", label: "Salads" },
  { value: "sides", label: "Sides & Extras" },
  { value: "catering", label: "Catering" },
  { value: "drinks", label: "Drinks" },
  { value: "other", label: "Other" },
];

interface RecipeBuilderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locationId: string;
  editRecipeId?: string | null;
  editBlueprintId?: string | null;
  brandId?: string;
  simulatorMode?: boolean;
}

interface BuilderIngredient {
  type: "vendor_item" | "blueprint";
  ref_id: string;
  /** brand_inventory_templates ID — used for DB writes to recipe_blueprint_ingredients.vendor_item_id */
  brand_item_id?: string;
  quantity: number;
  unit: string;
  displayName?: string;
  unmapped?: boolean;
}

interface DrillStackEntry {
  blueprintId?: string;
  name: string;
  savedIngredients: BuilderIngredient[];
  savedName: string;
  savedYieldQty: string;
  savedYieldUnit: string;
}

/** Combined item for the ingredient search list */
interface SearchableItem {
  id: string;
  name: string;
  item_type: "vendor_item" | "blueprint";
  /** brand_inventory_templates ID for vendor items */
  brand_item_id?: string | null;
  // vendor fields
  cost_per_unit?: number | null;
  pack_size?: string | null;
  pack_quantity?: number | null;
  pack_quantity_override?: number | null;
  count_unit?: string | null;
  count_units_per_case?: number | null;
  // blueprint fields
  yield_qty?: number | null;
  yield_unit?: string | null;
  is_recipe?: boolean;
  recipe_yield_qty?: number | null;
  recipe_yield_unit?: string | null;
  category?: string | null;
  catalog_section?: string | null;
}

const CATEGORY_COLORS: Record<string, { bg: string; text: string }> = {
  MI: { bg: "bg-blue-100 dark:bg-blue-900/30", text: "text-blue-700 dark:text-blue-300" },
  CORE: { bg: "bg-purple-100 dark:bg-purple-900/30", text: "text-purple-700 dark:text-purple-300" },
  BASE: { bg: "bg-emerald-100 dark:bg-emerald-900/30", text: "text-emerald-700 dark:text-emerald-300" },
  PREP: { bg: "bg-amber-100 dark:bg-amber-900/30", text: "text-amber-700 dark:text-amber-300" },
  INGREDIENT: { bg: "bg-gray-100 dark:bg-gray-800/50", text: "text-gray-600 dark:text-gray-400" },
};

const UNIT_OPTIONS = ["oz", "qt", "gal", "lb", "kg", "g", "ea", "tbsp", "tsp", "ml", "cups", "bags", "ct"];

// TO_OZ imported from legacy/conversionLegacy

const UNIT_ALIASES: Record<string, string> = {
  "oz-wt": "oz", "oz-fl": "oz", "fl-oz": "oz", "fl_oz": "oz", "oz_fl": "oz",
  "gram": "g", "grams": "g", "each": "ea", "count": "ea",
  "case": "cs", "cases": "cs", "can": "cn", "cans": "cn",
  "quart": "qt", "quarts": "qt", "gallon": "gal", "gallons": "gal",
  "lbs": "lb", "pound": "lb", "pounds": "lb",
};

const normalizeUnit = (unit: string | null | undefined): string => {
  if (!unit) return "";
  const cleaned = unit.trim().toLowerCase().replace(/\s+/g, "").replace(/_/g, "-");
  if (UNIT_ALIASES[cleaned]) return UNIT_ALIASES[cleaned];
  if (cleaned.startsWith("case")) return "cs";
  if (cleaned.startsWith("pack")) return "cs";
  if (cleaned.includes("ml")) return "ml";
  if (cleaned.includes("oz")) return "oz";
  if (cleaned.includes("gram")) return "g";
  if (cleaned.includes("gallon")) return "gal";
  if (cleaned.includes("lb") || cleaned.includes("pound")) return "lb";
  return cleaned;
};

const parseCansPerCase = (packSize: string | null): number | null => {
  if (!packSize) return null;
  const canMatch = packSize.match(/^(\d+)\s*\/\s*#(\d+\.?\d*)\s*([A-Za-z]+)$/);
  if (canMatch) return parseInt(canMatch[1]);
  return null;
};

const CAN_SIZES: Record<string, number> = { "10": 106, "5": 56, "2.5": 26 };

// parsePackSize moved to legacy/conversionLegacy as parsePackSizeRecipeBuilder
const parsePackSize = parsePackSizeRecipeBuilder;

/** Get effective units-per-case considering pack_quantity_override */
const getEffectiveUnitsPerCase = (item: { pack_quantity_override?: number | null; count_units_per_case?: number | null; count_unit?: string | null; pack_size?: string | null }): { upc: number | null; unit: string } => {
  const override = item.pack_quantity_override;
  if (override && override > 0) {
    return { upc: override, unit: "ea" };
  }
  let upc = item.count_units_per_case ?? null;
  let unit = normalizeUnit(item.count_unit);
  if ((!upc || !unit) && item.pack_size) {
    const parsed = parsePackSize(item.pack_size as string);
    if (parsed) { if (!upc) upc = parsed.count; if (!unit) unit = normalizeUnit(parsed.unit); }
  }
  return { upc, unit: unit || "ea" };
};

const convertYield = (qty: number, fromUnit: string, toUnit: string): number => {
  const fromFactor = TO_OZ[fromUnit] ?? 1;
  const toFactor = TO_OZ[toUnit] ?? 1;
  return (qty * fromFactor) / toFactor;
};

const formatIngredientCost = (cost: number): string => {
  if (!Number.isFinite(cost)) return "$0.00";
  if (cost > 0 && cost < 0.01) return `$${cost.toFixed(3)}`;
  return `$${cost.toFixed(2)}`;
};

/** Classify an ingredient name into a pizza-build sort group */
const getIngredientSortGroup = (name: string): number => {
  const n = name.toLowerCase();
  // 0 = Dough
  if (n.includes("dough") || n.includes("flour") || n.includes("yeast") || n.includes("pizza base") || n.includes("md pizza") || n.includes("lg pizza") || n.includes("detroit pizza")) return 0;
  // 1 = Sauce
  if (n.includes("sauce") || n.includes("pesto") || n.includes("drizzle") || n.includes("white sauce") || n.includes("balsamic") || n.includes("bbq") || n.includes("buffalo") || n.includes("ranch") || n.includes("oil") && (n.includes("olive") || n.includes("canola"))) return 1;
  // 2 = Cheese
  if (n.includes("cheese") || n.includes("mozzarella") || n.includes("parmesan") || n.includes("ricotta") || n.includes("feta") || n.includes("gorgonzola") || n.includes("vegan cheese") || n.includes("goat cheese") || n.includes("cheddar")) return 2;
  // 3 = Meats
  if (n.includes("pepperoni") || n.includes("sausage") || n.includes("bacon") || n.includes("ham") || n.includes("chicken") || n.includes("meatball") || n.includes("salami") || n.includes("turkey") || n.includes("chorizo") || n.includes("anchov") || n.includes("hot link") || n.includes("steak")) return 3;
  // 4 = Veggies
  if (n.includes("pepper") || n.includes("onion") || n.includes("mushroom") || n.includes("olive") || n.includes("tomato") || n.includes("spinach") || n.includes("artichoke") || n.includes("arugula") || n.includes("basil") || n.includes("garlic") || n.includes("jalap") || n.includes("pineapple") || n.includes("corn") || n.includes("lettuce") || n.includes("romaine") || n.includes("squash") || n.includes("zucchini") || n.includes("roasted red") || n.includes("banana pepper") || n.includes("oregano") || n.includes("cilantro") || n.includes("green chile")) return 4;
  // 5 = Others
  return 5;
};

/** Merge duplicate ingredients (sum quantities) and sort by pizza-build order then alphabetically */
const dedupeAndSortIngredients = (
  ings: BuilderIngredient[],
  vendorItems: any[] | undefined,
  blueprints: any[] | undefined,
): BuilderIngredient[] => {
  const merged = new Map<string, BuilderIngredient>();
  for (const ing of ings) {
    const key = `${ing.type}:${ing.ref_id}`;
    const existing = merged.get(key);
    if (existing) {
      existing.quantity += ing.quantity;
    } else {
      merged.set(key, { ...ing });
    }
  }

  const getName = (ing: BuilderIngredient): string => {
    if (ing.displayName) return ing.displayName.toLowerCase();
    if (ing.type === "blueprint") {
      return (blueprints?.find((b: any) => b.id === ing.ref_id)?.name || "").toLowerCase();
    }
    const v = vendorItems?.find((v: any) => v.id === ing.ref_id);
    return (v?.name || ing.displayName || "").toLowerCase();
  };

  return Array.from(merged.values()).sort((a, b) => {
    const nameA = getName(a);
    const nameB = getName(b);
    const groupA = getIngredientSortGroup(nameA);
    const groupB = getIngredientSortGroup(nameB);
    if (groupA !== groupB) return groupA - groupB;
    return nameA.localeCompare(nameB);
  });
};

const RecipeBuilderDialog = ({ open, onOpenChange, locationId, editRecipeId, editBlueprintId, brandId, simulatorMode }: RecipeBuilderDialogProps) => {
  const queryClient = useQueryClient();
  const [recipeName, setRecipeName] = useState("");
  const [category, setCategory] = useState("");
  const [yieldQty, setYieldQty] = useState("");
  const [yieldUnit, setYieldUnit] = useState("oz");
  const [yieldManuallyEdited, setYieldManuallyEdited] = useState(false);
  const [ingredients, setIngredients] = useState<BuilderIngredient[]>([]);
  const [addingIngredient, setAddingIngredient] = useState(false);
  const [ingredientSearch, setIngredientSearch] = useState("");
  const [selectedItem, setSelectedItem] = useState<SearchableItem | null>(null);
  const [ingredientQty, setIngredientQty] = useState("");
  const [ingredientUnit, setIngredientUnit] = useState("oz");
  const [countable, setCountable] = useState(true);
  const [panSizesConfig, setPanSizesConfig] = useState<PanSizesConfig | null>(null);
  const [suggestedPrice, setSuggestedPrice] = useState("");
  const [drillStack, setDrillStack] = useState<DrillStackEntry[]>([]);
  const [drillBlueprintId, setDrillBlueprintId] = useState<string | null>(null);
  const [blueprintType, setBlueprintType] = useState<BlueprintType | null>(null);
  const [catalogSection, setCatalogSection] = useState("");

  const isCreating = !editBlueprintId && !editRecipeId;
  const isBlueprint = !!editBlueprintId || !editRecipeId;

  // Pipeline 1 — brand-level item conversions (authoritative pack data)
  const { conversionMap } = useBrandConversions(brandId);

  // ========== DATA FETCHING ==========

  // Fetch vendor items (non-recipe inventory_items)
  const { data: vendorItems } = useQuery({
    queryKey: ["vendor-items-for-recipe", locationId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory_items")
        .select("id, name, unit, cost_per_unit, blended_price, pack_size, pack_quantity, pack_quantity_override, count_unit, count_units_per_case, is_recipe, recipe_yield_qty, recipe_yield_unit, brand_item_id")
        .eq("location_id", locationId)
        .eq("is_active", true)
        .not("brand_item_id", "is", null)
        .order("name");
      if (error) throw error;
      return data || [];
    },
    enabled: open,
  });

  // Fetch brand templates for name resolution fallback (when no local item exists)
  const { data: brandTemplates } = useQuery({
    queryKey: ["brand-templates-for-recipe", locationId],
    queryFn: async () => {
      const { resolveBrandId } = await import("@/utils/resolveBrandId");
      const brandId = await resolveBrandId(locationId);
      if (!brandId) return [];
      // A0: No status filter — include archived templates so recipe ingredient
      // names still resolve when a brand template is archived (prevents
      // "ingredient-xxxx" garbage names in the recipe builder).
      const { data, error } = await supabase
        .from("brand_inventory_templates")
        .select("id, product_name")
        .eq("brand_id", brandId);
      if (error) throw error;
      return data || [];
    },
    enabled: open,
  });

  // Fetch other blueprints (for sub-recipe selection)
  const { data: otherBlueprints } = useQuery({
    queryKey: ["blueprints-for-recipe", locationId, editBlueprintId],
    queryFn: async () => {
      const { fetchBlueprintsForLocation } = await import("@/utils/resolveBrandId");
      const allData = await fetchBlueprintsForLocation(locationId, "id, name, yield_qty, yield_unit, category, catalog_section");
      let results = (allData || []) as unknown as { id: string; name: string; yield_qty: number | null; yield_unit: string | null; category: string | null; catalog_section: string | null }[];
      if (editBlueprintId) {
        results = results.filter(r => r.id !== editBlueprintId);
      }
      return results;
    },
    enabled: open,
  });

  // Build combined searchable items list
  const searchableItems = useMemo((): SearchableItem[] => {
    const items: SearchableItem[] = [];

    // Vendor items (including legacy recipes in inventory_items)
    vendorItems?.forEach(v => {
      // Skip the item being edited (legacy mode)
      if (editRecipeId && v.id === editRecipeId) return;
      items.push({
        id: v.id,
        name: v.name,
        item_type: "vendor_item",
        brand_item_id: v.brand_item_id,
        cost_per_unit: v.cost_per_unit,
        pack_size: v.pack_size,
        pack_quantity: (v as any).pack_quantity,
        pack_quantity_override: (v as any).pack_quantity_override,
        count_unit: v.count_unit,
        count_units_per_case: v.count_units_per_case,
        is_recipe: v.is_recipe,
        recipe_yield_qty: v.recipe_yield_qty,
        recipe_yield_unit: v.recipe_yield_unit,
      });
    });

    // Other blueprints (only in blueprint mode)
    if (isBlueprint) {
      otherBlueprints?.forEach(bp => {
        items.push({
          id: bp.id,
          name: bp.name,
          item_type: "blueprint",
          yield_qty: bp.yield_qty,
          yield_unit: bp.yield_unit,
          category: bp.category,
          catalog_section: (bp as any).catalog_section,
        });
      });
    }

    return items;
  }, [vendorItems, otherBlueprints, editRecipeId, isBlueprint]);

  // Fetch existing blueprint data if editing
  const { data: existingBlueprint } = useQuery({
    queryKey: ["blueprint-detail", editBlueprintId],
    queryFn: async () => {
      if (!editBlueprintId) return null;
      const { data: bp, error: bpErr } = await supabase
        .from("recipe_blueprints" as any)
        .select("id, name, category, yield_qty, yield_unit, produces_item_id, source")
        .eq("id", editBlueprintId)
        .single();
      if (bpErr) throw bpErr;

      const { data: ings, error: ingErr } = await supabase
        .from("recipe_blueprint_ingredients" as any)
        .select("id, ingredient_type, vendor_item_id, sub_blueprint_id, quantity, unit, source_name")
        .eq("blueprint_id", editBlueprintId);
      if (ingErr) throw ingErr;

      // Check if blueprint produces a countable item
      let producedItem: any = null;
      if ((bp as any)?.produces_item_id) {
        const { data: item } = await supabase
          .from("inventory_items")
          .select("id, countable, pan_sizes, storage_location_id")
          .eq("id", (bp as any).produces_item_id)
          .single();
        producedItem = item;
      }

      return {
        blueprint: bp as any,
        ingredients: (ings || []) as any[],
        producedItem,
      };
    },
    enabled: open && !!editBlueprintId,
  });

  // Fetch legacy recipe data (inventory_items mode)
  const { data: existingRecipe } = useQuery({
    queryKey: ["recipe-detail", editRecipeId],
    queryFn: async () => {
      if (!editRecipeId) return null;
      const { data: item } = await supabase
        .from("inventory_items")
        .select("id, name, recipe_yield_qty, recipe_yield_unit, countable, pan_sizes, source")
        .eq("id", editRecipeId)
        .single();
      const { data: ings } = await supabase
        .from("inventory_recipe_ingredients")
        .select("ingredient_item_id, quantity, unit")
        .eq("recipe_item_id", editRecipeId);
      return { item, ingredients: ings || [] };
    },
    enabled: open && !!editRecipeId && !editBlueprintId,
  });

  // Fetch drilled-into blueprint data
  const { data: drilledBlueprint } = useQuery({
    queryKey: ["drilled-blueprint-detail", drillBlueprintId],
    queryFn: async () => {
      if (!drillBlueprintId) return null;
      const { data: bp, error: bpErr } = await supabase
        .from("recipe_blueprints" as any)
        .select("id, name, category, yield_qty, yield_unit")
        .eq("id", drillBlueprintId)
        .single();
      if (bpErr) throw bpErr;

      const { data: ings, error: ingErr } = await supabase
        .from("recipe_blueprint_ingredients" as any)
        .select("id, ingredient_type, vendor_item_id, sub_blueprint_id, quantity, unit, source_name")
        .eq("blueprint_id", drillBlueprintId);
      if (ingErr) throw ingErr;

      return { blueprint: bp as any, ingredients: (ings || []) as any[] };
    },
    enabled: open && !!drillBlueprintId,
  });

  // Populate form when drilling into a blueprint sub-recipe
  useEffect(() => {
    if (drilledBlueprint?.blueprint && drillBlueprintId) {
      const bp = drilledBlueprint.blueprint;
      setRecipeName(bp.name || "");
      setYieldQty(bp.yield_qty?.toString() || "");
      setYieldUnit(normalizeUnit(bp.yield_unit) || "oz");
      setYieldManuallyEdited(true);
      setIngredients(dedupeAndSortIngredients(drilledBlueprint.ingredients.map((i: any) => {
        const isBp = i.ingredient_type === "blueprint";
        const brandTemplateId = isBp ? null : i.vendor_item_id;
        const localItem = !isBp ? vendorItems?.find((v: any) => v.brand_item_id === brandTemplateId) : null;
        const refId = isBp ? i.sub_blueprint_id : (localItem?.id || brandTemplateId);
        const name = isBp
          ? otherBlueprints?.find((b: any) => b.id === i.sub_blueprint_id)?.name
          : (localItem?.name || brandTemplates?.find((t: any) => t.id === brandTemplateId)?.product_name);
        return {
          type: isBp ? "blueprint" as const : "vendor_item" as const,
          ref_id: refId || i.id,
          brand_item_id: brandTemplateId || undefined,
          quantity: Number(i.quantity),
          unit: normalizeUnit(i.unit) || "oz",
          displayName: name || i.source_name || undefined,
          unmapped: !refId,
        };
      }), vendorItems, otherBlueprints));
    }
  }, [drilledBlueprint, drillBlueprintId, vendorItems, otherBlueprints, brandTemplates]);

  // ========== AUTO-YIELD CALCULATION ==========

  const autoYield = useMemo(() => {
    if (ingredients.length === 0) return 0;
    let totalOz = 0;
    for (const ing of ingredients) {
      const ingUnit = normalizeUnit(ing.unit);
      if (ing.type === "blueprint") {
        const bp = otherBlueprints?.find(b => b.id === ing.ref_id);
        const bpYieldUnit = normalizeUnit(bp?.yield_unit) || "oz";
        totalOz += ing.quantity * (TO_OZ[bpYieldUnit] ?? 1);
      } else {
        const item = vendorItems?.find(i => i.id === ing.ref_id);
        if (ingUnit === "cn") {
          const canMatch = item?.pack_size?.match(/^(\d+)\s*\/\s*#(\d+\.?\d*)\s*([A-Za-z]+)$/);
          const ozPerCan = canMatch ? (CAN_SIZES[canMatch[2]] || 1) : 1;
          totalOz += ing.quantity * ozPerCan;
        } else if (ingUnit === "cs") {
          const parsed = item?.pack_size ? parsePackSize(item.pack_size) : null;
          const upc = item?.count_units_per_case || parsed?.count || 1;
          const nativeUnit = normalizeUnit(item?.count_unit || parsed?.unit || "oz") || "oz";
          totalOz += upc * (TO_OZ[nativeUnit] ?? 1);
        } else {
          totalOz += ing.quantity * (TO_OZ[ingUnit] ?? 1);
        }
      }
    }
    const toFactor = TO_OZ[yieldUnit] ?? 1;
    return totalOz / toFactor;
  }, [ingredients, yieldUnit, vendorItems, otherBlueprints]);

  const prevAutoYield = useState({ val: 0 });
  if (!yieldManuallyEdited && autoYield > 0 && autoYield !== prevAutoYield[0].val) {
    prevAutoYield[0].val = autoYield;
    const rounded = parseFloat(autoYield.toFixed(2));
    if (yieldQty !== rounded.toString()) {
      setYieldQty(rounded.toString());
    }
  }

  // ========== POPULATE FORM ON EDIT ==========

  // Blueprint edit
  useEffect(() => {
    if (existingBlueprint?.blueprint) {
      const bp = existingBlueprint.blueprint;
      setRecipeName(bp.name || "");
      setCategory(bp.category || "");
      setYieldQty(bp.yield_qty?.toString() || "");
      setYieldUnit(normalizeUnit(bp.yield_unit) || "oz");
      setYieldManuallyEdited(true);
      setCountable(!!existingBlueprint.producedItem);
      setPanSizesConfig(existingBlueprint.producedItem?.pan_sizes || null);
      setIngredients(dedupeAndSortIngredients(existingBlueprint.ingredients.map((i: any) => {
        const isBlueprintIng = i.ingredient_type === "blueprint";
        const brandTemplateId = isBlueprintIng ? null : i.vendor_item_id;
        const localItem = !isBlueprintIng ? vendorItems?.find((v: any) => v.brand_item_id === brandTemplateId) : null;
        const refId = isBlueprintIng ? i.sub_blueprint_id : (localItem?.id || brandTemplateId);
        const bpName = isBlueprintIng
          ? otherBlueprints?.find((b: any) => b.id === i.sub_blueprint_id)?.name
          : (localItem?.name || brandTemplates?.find((t: any) => t.id === brandTemplateId)?.product_name);
        return {
          type: isBlueprintIng ? "blueprint" as const : "vendor_item" as const,
          ref_id: refId || i.id,
          brand_item_id: brandTemplateId || undefined,
          quantity: Number(i.quantity),
          unit: normalizeUnit(i.unit) || "oz",
          displayName: bpName || i.source_name || undefined,
          unmapped: !refId,
        };
      }), vendorItems, otherBlueprints));
    }
  }, [existingBlueprint, vendorItems, otherBlueprints, brandTemplates]);

  // Legacy recipe edit (inventory_items)
  useEffect(() => {
    if (existingRecipe?.item && !editBlueprintId) {
      setRecipeName(existingRecipe.item.name);
      setYieldQty(existingRecipe.item.recipe_yield_qty?.toString() || "");
      setYieldUnit(normalizeUnit(existingRecipe.item.recipe_yield_unit) || "oz");
      setYieldManuallyEdited(true);
      setCountable((existingRecipe.item as any).countable !== false);
      setPanSizesConfig(existingRecipe.item.pan_sizes ? (existingRecipe.item.pan_sizes as unknown as PanSizesConfig) : null);
      setIngredients(dedupeAndSortIngredients(existingRecipe.ingredients.map(i => ({
        type: "vendor_item" as const,
        ref_id: i.ingredient_item_id,
        quantity: Number(i.quantity),
        unit: normalizeUnit(i.unit) || "oz",
      })), vendorItems, otherBlueprints));
    }
  }, [existingRecipe, editBlueprintId]);

  // ========== COST CALCULATION ==========

  // Fetch blueprint costs for sub-recipe costing
  const blueprintIngIds = useMemo(() => 
    ingredients.filter(i => i.type === "blueprint").map(i => i.ref_id),
    [ingredients]
  );

  const { data: blueprintCostsMap } = useQuery({
    queryKey: ["blueprint-costs", locationId],
    queryFn: () => fetchBlueprintCosts(locationId),
    staleTime: 0,
    enabled: open && blueprintIngIds.length > 0,
  });

  const recipeCostResult = useMemo(() => {
    if (ingredients.length === 0) return null;
    let total = 0;
    let allHaveCost = true;
    const missingItems: string[] = [];

    for (const ing of ingredients) {
      if (ing.type === "blueprint") {
        const subCost = blueprintCostsMap?.get(ing.ref_id);
        const subBp = otherBlueprints?.find(b => b.id === ing.ref_id);
        if (subCost && subCost.batchCost > 0) {
          const subYield = subBp?.yield_qty || 1;
          const subYieldUnit = normalizeUnit(subBp?.yield_unit) || "ea";
          const ingUnit = normalizeUnit(ing.unit);
          if (TO_OZ[ingUnit] && TO_OZ[subYieldUnit] && subYieldUnit !== "ea" && ingUnit !== "ea") {
            const ingInYieldUnits = (ing.quantity * (TO_OZ[ingUnit] ?? 1)) / (TO_OZ[subYieldUnit] ?? 1);
            total += (ingInYieldUnits / subYield) * subCost.batchCost;
          } else {
            total += (ing.quantity / subYield) * subCost.batchCost;
          }
          if (subCost.isPartial) {
            allHaveCost = false;
            missingItems.push(ing.displayName || subBp?.name || ing.ref_id);
          }
        } else {
          allHaveCost = false;
          missingItems.push(ing.displayName || ing.ref_id);
        }
        continue;
      }

      const item = vendorItems?.find(i => i.id === ing.ref_id);
      const ingUnit = normalizeUnit(ing.unit);
      if (!item) { allHaveCost = false; missingItems.push(ing.ref_id); continue; }
      const caseCost = item.blended_price ?? item.cost_per_unit ?? null;
      if (caseCost == null || caseCost <= 0) continue;

      if (item.is_recipe) {
        const recipeYieldUnit = normalizeUnit(item.recipe_yield_unit) || "oz";
        const yieldQtyVal = item.recipe_yield_qty || 0;
        if (yieldQtyVal > 0) {
          const ingOz = ing.quantity * (TO_OZ[ingUnit] ?? 1);
          const yieldOz = yieldQtyVal * (TO_OZ[recipeYieldUnit] ?? 1);
          total += (ingOz / yieldOz) * caseCost;
        } else {
          allHaveCost = false;
          missingItems.push(item.name);
        }
        continue;
      }

      // Pipeline 1 lookup — item.brand_item_id is the brand template id = conversionMap key
      const brandConversion = item.brand_item_id ? conversionMap.get(item.brand_item_id) : undefined;
      const eff = getEffectiveUnitsPerCase(item);
      const nativeUnit = normalizeUnit(brandConversion?.canonical_unit || item.count_unit || "") || eff.unit;
      const upc = brandConversion
        ? (brandConversion.outer_qty * (brandConversion.canonical_qty_per_inner ?? 1))
        : eff.upc;

      if (ingUnit === "cs") {
        total += ing.quantity * caseCost;
      } else if (ingUnit === "cn") {
        const cpc = parseCansPerCase(item.pack_size);
        if (cpc && cpc > 0) { total += (ing.quantity / cpc) * caseCost; }
        else { allHaveCost = false; missingItems.push(item.name); }
      } else if (ingUnit === nativeUnit && upc && upc > 0) {
        total += (ing.quantity / upc) * caseCost;
      } else if (upc && upc > 0 && TO_OZ[ingUnit] && TO_OZ[nativeUnit]) {
        const ingInNative = (ing.quantity * TO_OZ[ingUnit]) / TO_OZ[nativeUnit];
        total += (ingInNative / upc) * caseCost;
      } else {
        allHaveCost = false;
        missingItems.push(item.name);
      }
    }

    return { total, allHaveCost, missingItems };
  }, [ingredients, vendorItems, blueprintCostsMap, otherBlueprints, conversionMap]);

  const recipeCost = recipeCostResult?.total ?? null;

  const costPerYieldUnit = useMemo(() => {
    if (recipeCost === null || !yieldQty || parseFloat(yieldQty) <= 0) return null;
    return recipeCost / parseFloat(yieldQty);
  }, [recipeCost, yieldQty]);

  // ========== SAVE MUTATION ==========

  // Recipe costs come only from the server calculator (apply_recipe_costs).
  // This dialog never writes cost_per_unit / count_units_per_case / count_unit.
  const refreshServerRecipeCosts = async () => {
    const { resolveBrandId } = await import("@/utils/resolveBrandId");
    const bId = brandId || (locationId ? await resolveBrandId(locationId) : null);
    if (!bId) return;
    const { error } = await supabase.rpc("apply_recipe_costs" as any, { _brand_id: bId } as any);
    if (error) {
      console.warn("[RecipeBuilder] apply_recipe_costs failed", error);
      throw new Error("Recipe saved, but its price could not be recalculated. Try saving again.");
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!recipeName.trim()) throw new Error("Name required");
      if (!yieldQty || parseFloat(yieldQty) <= 0) throw new Error("Yield required");
      if (ingredients.length === 0 && blueprintType !== "INGREDIENT" && blueprintType !== "MI") throw new Error("Add at least one ingredient");

      // === LEGACY RECIPE MODE (inventory_items) ===
      if (editRecipeId && !editBlueprintId) {
                const { error: itemErr } = await supabase
          .from("inventory_items")
          .update({
            name: recipeName.trim(),
            recipe_yield_qty: parseFloat(yieldQty),
            recipe_yield_unit: yieldUnit,
            countable,
            pan_sizes: panSizesConfig as any,
          } as any)
          .eq("id", editRecipeId);
        if (itemErr) throw itemErr;

        await supabase.from("inventory_recipe_ingredients").delete().eq("recipe_item_id", editRecipeId);
        const { error: ingErr } = await supabase
          .from("inventory_recipe_ingredients")
          .insert(ingredients.filter(i => i.type === "vendor_item").map(ing => ({
            recipe_item_id: editRecipeId,
            ingredient_item_id: ing.ref_id,
            quantity: ing.quantity,
            unit: normalizeUnit(ing.unit) || ing.unit,
          })));
        if (ingErr) throw ingErr;
        await refreshServerRecipeCosts();
        return;
      }

      // === BLUEPRINT MODE (new architecture) ===
      
      if (editBlueprintId) {
        // Update existing blueprint
        const { error: bpErr } = await supabase
          .from("recipe_blueprints" as any)
          .update({
            name: recipeName.trim(),
            category: category || null,
            yield_qty: parseFloat(yieldQty),
            yield_unit: yieldUnit,
          } as any)
          .eq("id", editBlueprintId);
        if (bpErr) throw bpErr;

        // Delete + re-insert ingredients
        await supabase.from("recipe_blueprint_ingredients" as any).delete().eq("blueprint_id", editBlueprintId);
        const ingInserts = ingredients.map(ing => ({
          blueprint_id: editBlueprintId,
          ingredient_type: ing.type,
          vendor_item_id: ing.type === "vendor_item" ? (ing.brand_item_id || vendorItems?.find(v => v.id === ing.ref_id)?.brand_item_id || ing.ref_id) : null,
          sub_blueprint_id: ing.type === "blueprint" ? ing.ref_id : null,
          quantity: ing.quantity,
          unit: normalizeUnit(ing.unit) || ing.unit,
        }));
        if (ingInserts.length > 0) {
          const { error: ingErr } = await supabase.from("recipe_blueprint_ingredients" as any).insert(ingInserts);
          if (ingErr) throw ingErr;
        }

        // Handle produced item (countable)
        const existingProducesId = existingBlueprint?.blueprint?.produces_item_id;
        if (countable) {
          if (existingProducesId) {
            await supabase.from("inventory_items").update({
              name: recipeName.trim(),
              recipe_yield_qty: parseFloat(yieldQty),
              recipe_yield_unit: yieldUnit,
              pan_sizes: panSizesConfig as any,
            } as any).eq("id", existingProducesId);
          } else {
            // Use heal RPC to create brand template + linked local item with brand_item_id set
            const { data: healed, error: healErr } = await supabase.rpc(
              "heal_orphan_blueprint" as any,
              { _blueprint_id: editBlueprintId, _target_location_id: locationId } as any
            );
            if (healErr) throw healErr;
            const newItemId = (healed as any)?.produces_item_id;
            if (!newItemId) throw new Error("Failed to create countable item");
            // Apply countable-specific fields the RPC doesn't set
            await supabase.from("inventory_items").update({
              pan_sizes: panSizesConfig as any,
            } as any).eq("id", newItemId);
          }
        } else if (existingProducesId) {
          await supabase.from("inventory_items").update({ is_active: false } as any).eq("id", existingProducesId);
          await supabase.from("recipe_blueprints" as any).update({ produces_item_id: null } as any).eq("id", editBlueprintId);
        }
      } else {
        // Create new blueprint
        const effectiveCategory = blueprintType || category || "PREP";
        const { data: newBp, error: bpErr } = await supabase
          .from("recipe_blueprints" as any)
          .insert({
            ...(brandId ? { brand_id: brandId } : { location_id: locationId }),
            name: recipeName.trim(),
            category: effectiveCategory,
            yield_qty: parseFloat(yieldQty),
            yield_unit: yieldUnit,
            source: simulatorMode ? "simulator" : "manual",
            ...(catalogSection ? { catalog_section: catalogSection } : {}),
          } as any)
          .select("id").single();
        if (bpErr || !newBp) throw bpErr || new Error("Failed to create blueprint");

        const blueprintId = (newBp as any).id;

        const ingInserts = ingredients.map(ing => ({
          blueprint_id: blueprintId,
          ingredient_type: ing.type,
          vendor_item_id: ing.type === "vendor_item" ? (ing.brand_item_id || vendorItems?.find(v => v.id === ing.ref_id)?.brand_item_id || ing.ref_id) : null,
          sub_blueprint_id: ing.type === "blueprint" ? ing.ref_id : null,
          quantity: ing.quantity,
          unit: normalizeUnit(ing.unit) || ing.unit,
        }));
        if (ingInserts.length > 0) {
          const { error: ingErr } = await supabase.from("recipe_blueprint_ingredients" as any).insert(ingInserts);
          if (ingErr) throw ingErr;
        }

        if (countable) {
          // Use heal RPC to create brand template + linked local item with brand_item_id set
          const { data: healed, error: healErr } = await supabase.rpc(
            "heal_orphan_blueprint" as any,
            { _blueprint_id: blueprintId, _target_location_id: locationId } as any
          );
          if (healErr) throw healErr;
          const newItemId = (healed as any)?.produces_item_id;
          if (!newItemId) throw new Error("Failed to create countable item");
          // Apply countable-specific fields the RPC doesn't set
          await supabase.from("inventory_items").update({
            pan_sizes: panSizesConfig as any,
          } as any).eq("id", newItemId);
        }
      }
      await refreshServerRecipeCosts();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory-items", locationId] });
      queryClient.invalidateQueries({ queryKey: ["inventory-items-usage", locationId] });
      queryClient.invalidateQueries({ queryKey: ["vendor-items-for-recipe", locationId] });
      queryClient.invalidateQueries({ queryKey: ["blueprints-for-recipe", locationId] });
      queryClient.invalidateQueries({ queryKey: ["blueprint-recipes", locationId] });
      queryClient.invalidateQueries({ queryKey: ["blueprint-costs", locationId] });
      queryClient.invalidateQueries({ queryKey: ["recipe-catalog-blueprints", locationId] });
      queryClient.invalidateQueries({ queryKey: ["recipe-genius-blueprints", locationId] });
      queryClient.invalidateQueries({ queryKey: ["menu-pricing-blueprints", locationId] });
      queryClient.invalidateQueries({ queryKey: ["menu-pricing-costs", locationId] });
      queryClient.invalidateQueries({ queryKey: ["recipe-genius-costs", locationId] });
      if (editBlueprintId) {
        queryClient.invalidateQueries({ queryKey: ["blueprint-detail", editBlueprintId] });
      }
      toast.success(editBlueprintId || editRecipeId ? "Recipe updated" : "Recipe created");
      resetForm();
      onOpenChange(false);
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to save recipe");
    },
  });

  // ========== DUPLICATE MUTATION ==========
  const duplicateMutation = useMutation({
    mutationFn: async () => {
      if (!editBlueprintId || !existingBlueprint) throw new Error("No blueprint to duplicate");
      const bp = existingBlueprint.blueprint;
      
      // Create new blueprint as copy
      const { data: newBp, error: bpErr } = await supabase
        .from("recipe_blueprints" as any)
        .insert({
          location_id: locationId,
          name: `${bp.name} (Copy)`,
          category: bp.category || "PREP",
          yield_qty: bp.yield_qty,
          yield_unit: bp.yield_unit,
          source: "manual",
        } as any)
        .select("id").single();
      if (bpErr || !newBp) throw bpErr || new Error("Failed to duplicate");

      const newId = (newBp as any).id;

      // Copy all ingredients
      if (existingBlueprint.ingredients.length > 0) {
        const ingInserts = existingBlueprint.ingredients.map((i: any) => ({
          blueprint_id: newId,
          ingredient_type: i.ingredient_type,
          vendor_item_id: i.vendor_item_id,
          sub_blueprint_id: i.sub_blueprint_id,
          quantity: i.quantity,
          unit: i.unit,
          source_name: i.source_name,
        }));
        const { error: ingErr } = await supabase.from("recipe_blueprint_ingredients" as any).insert(ingInserts);
        if (ingErr) throw ingErr;
      }

      return newId;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipe-catalog-blueprints", locationId] });
      queryClient.invalidateQueries({ queryKey: ["blueprints-for-recipe", locationId] });
      toast.success("Recipe duplicated — now editing the copy");
      // Close current and reopen with new blueprint
      resetForm();
      onOpenChange(false);
      // Small delay to let dialog close, then reopen with the copy
      setTimeout(() => {
        // We signal the parent by re-opening with the new ID
        // For now, just close — user can find and edit the copy in the catalog
      }, 100);
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to duplicate");
    },
  });

  // ========== ARCHIVE MUTATION ==========
  const archiveMutation = useMutation({
    mutationFn: async () => {
      if (!editBlueprintId) throw new Error("No blueprint to archive");
      const { error } = await supabase
        .from("recipe_blueprints" as any)
        .update({ is_active: false } as any)
        .eq("id", editBlueprintId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recipe-catalog-blueprints"] });
      queryClient.invalidateQueries({ queryKey: ["archived-recipe-blueprints"] });
      queryClient.invalidateQueries({ queryKey: ["blueprints-for-recipe"] });
      toast.success("Recipe archived");
      resetForm();
      onOpenChange(false);
    },
    onError: (err: any) => toast.error(err?.message || "Failed to archive"),
  });

  // ========== HELPERS ==========

  const resetForm = () => {
    setRecipeName("");
    setCategory("");
    setYieldQty("");
    setYieldUnit("oz");
    setYieldManuallyEdited(false);
    setIngredients([]);
    setAddingIngredient(false);
    setIngredientSearch("");
    setSelectedItem(null);
    setIngredientQty("");
    setIngredientUnit("oz");
    setCountable(true);
    setPanSizesConfig(null);
    setSuggestedPrice("");
    setDrillStack([]);
    setDrillBlueprintId(null);
    setBlueprintType(simulatorMode ? "MI" : null);
    setCatalogSection("");
    
  };

  const addIngredient = () => {
    if (!selectedItem || !ingredientQty || parseFloat(ingredientQty) <= 0) {
      toast.error("Select an item and enter a quantity");
      return;
    }
    if (ingredients.some(i => i.ref_id === selectedItem.id)) {
      toast.error("Item already in recipe");
      return;
    }
    setIngredients(prev => [...prev, {
      type: selectedItem.item_type,
      ref_id: selectedItem.id,
      brand_item_id: selectedItem.brand_item_id || undefined,
      quantity: parseFloat(ingredientQty),
      unit: normalizeUnit(ingredientUnit) || ingredientUnit,
    }]);
    setSelectedItem(null);
    setIngredientQty("");
    setIngredientSearch("");
    setAddingIngredient(false);
  };

  const removeIngredient = (index: number) => {
    setIngredients(prev => prev.filter((_, i) => i !== index));
  };

  const getItemName = (ing: BuilderIngredient) => {
    if (ing.type === "blueprint") {
      const name = otherBlueprints?.find(b => b.id === ing.ref_id)?.name || ing.displayName;
      return name || `ingredient-${ing.ref_id.slice(0, 6)}`;
    }
    const item = vendorItems?.find(i => i.id === ing.ref_id);
    const name = item?.name || ing.displayName;
    return name || `ingredient-${ing.ref_id.slice(0, 6)}`;
  };

  const filteredItems = useMemo(() => {
    const search = ingredientSearch.toLowerCase().trim();
    return searchableItems
      .filter(i => !ingredients.some(ing => ing.ref_id === i.id))
      .filter(i => !search || i.name.toLowerCase().includes(search));
  }, [searchableItems, ingredientSearch, ingredients]);

  // Drill into a blueprint sub-recipe
  const drillIntoSubRecipe = (subRecipeId: string) => {
    const entry: DrillStackEntry = {
      blueprintId: editBlueprintId || drillBlueprintId || undefined,
      name: recipeName,
      savedIngredients: [...ingredients],
      savedName: recipeName,
      savedYieldQty: yieldQty,
      savedYieldUnit: yieldUnit,
    };
    setDrillStack(prev => [...prev, entry]);
    setDrillBlueprintId(subRecipeId);
  };

  // Navigate back up the drill stack
  const drillBack = (index?: number) => {
    if (drillStack.length === 0) return;
    if (index !== undefined) {
      const entry = drillStack[index];
      setDrillStack(prev => prev.slice(0, index));
      setIngredients(entry.savedIngredients);
      setRecipeName(entry.savedName);
      setYieldQty(entry.savedYieldQty);
      setYieldUnit(entry.savedYieldUnit);
      setDrillBlueprintId(entry.blueprintId || null);
    } else {
      const prev = drillStack[drillStack.length - 1];
      setDrillStack(s => s.slice(0, -1));
      setIngredients(prev.savedIngredients);
      setRecipeName(prev.savedName);
      setYieldQty(prev.savedYieldQty);
      setYieldUnit(prev.savedYieldUnit);
      setDrillBlueprintId(prev.blueprintId || null);
    }
  };

  const isDrilledDown = drillStack.length > 0;

  // ========== RENDER ==========

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) resetForm(); onOpenChange(o); }}>
      <AppDialogContent className="max-w-md">
        <AppDialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5" />
            {editBlueprintId || editRecipeId
              ? "Edit Recipe"
              : blueprintType
                ? `New ${BLUEPRINT_TYPE_OPTIONS.find(o => o.value === blueprintType)?.label || "Recipe"}`
                : "New Product"}
            {editBlueprintId && !isDrilledDown && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs gap-1 ml-auto"
                disabled={duplicateMutation.isPending}
                onClick={() => duplicateMutation.mutate()}
              >
                <Copy className="h-3 w-3" />
                {duplicateMutation.isPending ? "Duplicating..." : "Duplicate"}
              </Button>
            )}
            {editBlueprintId && existingBlueprint?.blueprint?.source === "r365_import" && (
              <Badge variant="outline" className="bg-blue-500/10 text-blue-600 border-blue-500/30 text-[10px]">
                <RefreshCw className="h-3 w-3 mr-1" />R365 Synced
              </Badge>
            )}
            {!editBlueprintId && existingRecipe?.item && (existingRecipe.item as any).source === "r365_import" && (
              <Badge variant="outline" className="bg-blue-500/10 text-blue-600 border-blue-500/30 text-[10px] ml-auto">
                <RefreshCw className="h-3 w-3 mr-1" />R365 Synced
              </Badge>
            )}
          </DialogTitle>
          {/* Breadcrumb navigation for drilled-down sub-recipes */}
          {isDrilledDown && (
            <div className="flex items-center gap-1 flex-wrap text-xs mt-1">
              {drillStack.map((entry, i) => (
                <span key={entry.blueprintId || i} className="flex items-center gap-1">
                  <button
                    type="button"
                    className="text-primary hover:underline font-medium"
                    onClick={() => drillBack(i)}
                  >
                    {entry.name}
                  </button>
                  <ChevronRight className="h-3 w-3 text-muted-foreground" />
                </span>
              ))}
              <span className="font-semibold text-foreground">{recipeName}</span>
              <span className="text-muted-foreground ml-1">(read-only view)</span>
            </div>
          )}
        </AppDialogHeader>
        <AppDialogBody>

        {/* ========== TYPE SELECTION STEP ========== */}
        {isCreating && !blueprintType && !simulatorMode ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">What are you creating?</p>
            {BLUEPRINT_TYPE_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                className="w-full flex items-start gap-3 p-3 rounded-lg border border-border/50 hover:border-primary/50 hover:bg-accent/50 transition-all text-left"
                onClick={() => {
                  setBlueprintType(opt.value);
                  setCategory(opt.value);
                  if (opt.value === "MI" || opt.value === "CORE") {
                    setCountable(false);
                  } else if (opt.value === "BASE") {
                    setCountable(true);
                  } else if (opt.value === "PREP") {
                    setCountable(true);
                  } else {
                    setCountable(false);
                  }
                }}
              >
                <div className="p-2 rounded-md bg-muted text-muted-foreground">
                  {opt.icon}
                </div>
                <div className="min-w-0">
                  <p className="font-medium text-sm">{opt.label}</p>
                  <p className="text-xs text-muted-foreground">{opt.description}</p>
                </div>
              </button>
            ))}
          </div>
        ) : (
        <div className="space-y-4">
          {/* Back to type selection when creating (not in simulator) */}
          {isCreating && blueprintType && !simulatorMode && (
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1"
              onClick={() => { setBlueprintType(null); resetForm(); }}
            >
              ← Change type
            </button>
          )}

          {/* Catalog Section for MI (not in simulator mode) */}
          {blueprintType === "MI" && !simulatorMode && (
            <div className="space-y-2">
              <Label>Catalog Section</Label>
              <Select value={catalogSection} onValueChange={setCatalogSection}>
                <SelectTrigger><SelectValue placeholder="Where does this appear?" /></SelectTrigger>
                <SelectContent>
                  {CATALOG_SECTION_OPTIONS.map(s => (
                    <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Recipe Name */}
          <div className="space-y-2">
            <Label>Recipe Name</Label>
            <Input placeholder={
              blueprintType === "MI" ? "e.g., MD Pepperoni Pizza" :
              blueprintType === "CORE" ? "e.g., MD Pepperoni" :
              blueprintType === "BASE" ? "e.g., Base - LG Pizza" :
              blueprintType === "INGREDIENT" ? "e.g., Pepperoni (vendor item ref)" :
              "e.g., Dough Batch, Red Sauce"
            } value={recipeName}
              onChange={(e) => setRecipeName(e.target.value)} autoFocus disabled={isDrilledDown} />
          </div>

          {/* Yield */}
          <div className="space-y-2">
            <Label>Recipe Yield (one batch makes...)</Label>
            <div className="flex items-center gap-2">
              <Input type="number" step="0.1" placeholder="auto from ingredients" value={yieldQty}
                onChange={(e) => { setYieldQty(e.target.value); setYieldManuallyEdited(true); }} className="flex-1" />
              <Select value={yieldUnit} onValueChange={(newUnit) => {
                if (yieldQty && parseFloat(yieldQty) > 0) {
                  const converted = convertYield(parseFloat(yieldQty), yieldUnit, newUnit);
                  setYieldQty(parseFloat(converted.toFixed(2)).toString());
                }
                setYieldUnit(newUnit);
              }}>
                <SelectTrigger className="w-24"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {UNIT_OPTIONS.map(u => (<SelectItem key={u} value={u}>{u}</SelectItem>))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">
              {yieldManuallyEdited ? "Manually set — " : "Auto-calculated from ingredients — "}
              <button type="button" className="underline" onClick={() => {
                setYieldManuallyEdited(false);
                const rounded = parseFloat(autoYield.toFixed(2));
                setYieldQty(rounded > 0 ? rounded.toString() : "");
              }}>
                {yieldManuallyEdited ? "reset to auto" : "edit manually"}
              </button>
            </p>
          </div>

          {/* Ingredients List */}
          <div className="space-y-2">
            <Label>Ingredients</Label>
            {ingredients.length > 0 ? (
              <div className="space-y-1 border rounded-md p-2">
                {(() => {
                  // Pre-compute costs for sorting
                  const computeIngCost = (ing: BuilderIngredient): number | null => {
                    let ingCost: number | null = null;
                    if (ing.type === "vendor_item") {
                      const item = vendorItems?.find(i => i.id === ing.ref_id);
                      const caseCost = item?.blended_price ?? item?.cost_per_unit ?? null;
                      if (caseCost != null && caseCost > 0) {
                        const ingUnit = normalizeUnit(ing.unit);
                        if (item!.is_recipe) {
                          const ryu = normalizeUnit(item!.recipe_yield_unit) || "oz";
                          const yqv = item!.recipe_yield_qty || 0;
                          if (yqv > 0) {
                            ingCost = ((ing.quantity * (TO_OZ[ingUnit] ?? 1)) / (yqv * (TO_OZ[ryu] ?? 1))) * caseCost;
                          }
                        } else {
                          const brandConv = item!.brand_item_id ? conversionMap.get(item!.brand_item_id) : undefined;
                          const effLegacy = getEffectiveUnitsPerCase(item!);
                          const upc = brandConv
                            ? (brandConv.outer_qty * (brandConv.canonical_qty_per_inner ?? 1))
                            : effLegacy.upc;
                          const nu = normalizeUnit(brandConv?.canonical_unit || item!.count_unit || "") || effLegacy.unit;
                          if (ingUnit === "cs") ingCost = ing.quantity * caseCost;
                          else if (ingUnit === "cn") {
                            const cpc = parseCansPerCase(item!.pack_size);
                            if (cpc && cpc > 0) ingCost = (ing.quantity / cpc) * caseCost;
                          } else if (ingUnit === nu && upc && upc > 0) {
                            ingCost = (ing.quantity / upc) * caseCost;
                          } else if (upc && upc > 0 && TO_OZ[ingUnit] && TO_OZ[nu]) {
                            ingCost = ((ing.quantity * TO_OZ[ingUnit]) / TO_OZ[nu] / upc) * caseCost;
                          }
                        }
                      }
                    } else if (ing.type === "blueprint") {
                      const subCost = blueprintCostsMap?.get(ing.ref_id);
                      const subBp = otherBlueprints?.find(b => b.id === ing.ref_id);
                      if (subCost && subCost.batchCost > 0) {
                        const subYield = subBp?.yield_qty || 1;
                        const subYieldUnit = normalizeUnit(subBp?.yield_unit) || "oz";
                        const ingUnit = normalizeUnit(ing.unit);
                        const costPerYieldUnit = subCost.batchCost / subYield;
                        if (ingUnit && subYieldUnit && ingUnit !== subYieldUnit
                            && ingUnit !== "ea" && subYieldUnit !== "ea"
                            && TO_OZ[ingUnit] && TO_OZ[subYieldUnit]) {
                          const ingInYieldUnits = (ing.quantity * TO_OZ[ingUnit]) / TO_OZ[subYieldUnit];
                          ingCost = costPerYieldUnit * ingInYieldUnits;
                        } else {
                          ingCost = costPerYieldUnit * ing.quantity;
                        }
                      }
                    }
                    return ingCost;
                  };

                  // Build indexed list with costs for sorting
                  const indexed = ingredients.map((ing, idx) => ({ ing, idx, cost: computeIngCost(ing) }));
                  const hasCost = indexed.filter(i => i.cost !== null && i.cost > 0);
                  const noCost = indexed.filter(i => i.cost === null || i.cost === 0);

                  return [...hasCost, ...noCost].map(({ ing, idx: ingIdx, cost: ingCost }) => {
                    const displayName = getItemName(ing);
                    const isMissingCost = ingCost === null || ingCost === 0;

                    return (
                      <div key={`${ing.ref_id}-${ingIdx}`} className={`flex items-center justify-between py-1.5 px-2 rounded text-sm ${
                        ing.unmapped ? "bg-amber-500/10 border border-amber-500/20" 
                        : isMissingCost ? "bg-destructive/5 border border-destructive/20" 
                        : "bg-muted/50"
                      }`}>
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {ing.type === "blueprint" && (
                            <button
                              type="button"
                              className="flex-shrink-0 p-0.5 rounded hover:bg-primary/10 transition-colors"
                              title="Drill into sub-recipe"
                              onClick={() => drillIntoSubRecipe(ing.ref_id)}
                            >
                              <FlaskConical className="h-3 w-3 text-primary" />
                            </button>
                          )}
                          {ing.unmapped && ing.type !== "blueprint" && <AlertCircle className="h-3 w-3 text-amber-500 flex-shrink-0" />}
                          {isMissingCost && !ing.unmapped && ing.type !== "blueprint" && <AlertCircle className="h-3 w-3 text-destructive flex-shrink-0" />}
                          {ing.type === "blueprint" ? (
                            <>
                              <button
                                type="button"
                                className={`font-medium truncate text-left text-primary hover:underline ${ing.unmapped ? "text-amber-700 dark:text-amber-400" : ""}`}
                                onClick={() => drillIntoSubRecipe(ing.ref_id)}
                              >
                                {displayName}
                                <ChevronRight className="h-3 w-3 inline ml-0.5 opacity-50" />
                              </button>
                              {(() => {
                                const bp = otherBlueprints?.find(b => b.id === ing.ref_id);
                                const cat = bp?.category?.toUpperCase();
                                const colors = cat ? CATEGORY_COLORS[cat] : null;
                                return colors ? (
                                  <span className={`px-1 py-0.5 rounded text-[9px] font-semibold flex-shrink-0 ${colors.bg} ${colors.text}`}>
                                    {cat}
                                  </span>
                                ) : null;
                              })()}
                            </>
                          ) : (
                            <span className={`font-medium truncate ${ing.unmapped ? "text-amber-700 dark:text-amber-400" : isMissingCost ? "text-destructive" : ""}`}>
                              {displayName}
                              {ing.unmapped && <span className="text-[10px] ml-1 font-normal opacity-70">(needs mapping)</span>}
                              {isMissingCost && !ing.unmapped && <span className="text-[10px] ml-1 font-normal opacity-70">(no cost)</span>}
                            </span>
                          )}
                          <span className="text-muted-foreground font-mono text-xs flex-shrink-0">
                            {ing.quantity} {ing.unit}
                            {ingCost !== null && ingCost > 0 && <span className="ml-1">· {formatIngredientCost(ingCost)}</span>}
                          </span>
                        </div>
                        {!isDrilledDown && (
                          <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive flex-shrink-0"
                            onClick={() => removeIngredient(ingIdx)}>
                            <X className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground italic py-2">No ingredients added yet</p>
            )}

            {/* Add ingredient form — hidden when viewing sub-recipe */}
            {!isDrilledDown && addingIngredient ? (
              <div className="border rounded-md p-3 space-y-2 bg-muted/30">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input placeholder="Search items & recipes..." value={ingredientSearch}
                    onChange={(e) => setIngredientSearch(e.target.value)} className="h-8 pl-8 text-xs" />
                </div>
                {filteredItems.length > 0 && (
                  <div className="max-h-32 overflow-y-auto border rounded-md">
                    {filteredItems.slice(0, 20).map(item => (
                      <button key={item.id} type="button"
                        className={`w-full text-left text-xs py-1.5 px-2 hover:bg-accent ${selectedItem?.id === item.id ? "bg-accent font-medium" : ""}`}
                        onClick={() => {
                          setSelectedItem(item);
                          if (item.item_type === "blueprint") {
                            setIngredientUnit(normalizeUnit(item.yield_unit || "oz") || "oz");
                          } else if (item.is_recipe) {
                            setIngredientUnit(normalizeUnit(item.recipe_yield_unit || item.count_unit || "oz") || "oz");
                          } else {
                            const eff = getEffectiveUnitsPerCase(item);
                            const isCan = parseCansPerCase(item.pack_size || null) !== null;
                            setIngredientUnit(isCan ? "cn" : eff.unit);
                          }
                        }}
                      >
                        {item.item_type === "blueprint" && <FlaskConical className="h-3 w-3 inline mr-1 text-primary" />}
                        {item.is_recipe && item.item_type === "vendor_item" && <FlaskConical className="h-3 w-3 inline mr-1 text-muted-foreground" />}
                        {item.name}
                        {item.item_type === "blueprint" && item.category && (
                          (() => {
                            const cat = item.category.toUpperCase();
                            const colors = CATEGORY_COLORS[cat];
                            return colors ? (
                              <span className={`ml-1.5 px-1 py-0.5 rounded text-[9px] font-semibold ${colors.bg} ${colors.text}`}>
                                {cat}
                              </span>
                            ) : null;
                          })()
                        )}
                        {item.item_type === "blueprint" && item.catalog_section && (
                          <span className="text-muted-foreground ml-1 text-[9px] italic">
                            {CATALOG_SECTION_OPTIONS.find(s => s.value === item.catalog_section)?.label || item.catalog_section}
                          </span>
                        )}
                        {item.item_type === "blueprint" && (
                          <span className="text-muted-foreground ml-1.5 text-[10px]">
                            {item.yield_qty} {item.yield_unit || "ea"}
                          </span>
                        )}
                        {item.item_type === "vendor_item" && !item.is_recipe && (
                          <span className="text-muted-foreground ml-2">
                            {item.cost_per_unit ? `$${item.cost_per_unit.toFixed(2)}/cs` : ""}
                            {(() => {
                              const eff = getEffectiveUnitsPerCase(item);
                              const cpc = parseCansPerCase(item.pack_size || null);
                              return cpc ? ` · ${cpc} cn/cs` : eff.upc ? ` · ${eff.upc} ${eff.unit}/cs` : "";
                            })()}
                          </span>
                        )}
                        {item.item_type === "vendor_item" && item.is_recipe && (
                          <span className="text-muted-foreground ml-2">
                            {item.cost_per_unit != null ? `$${item.cost_per_unit.toFixed(2)}/batch` : ""}
                            {` · ${item.recipe_yield_qty || 0} ${item.recipe_yield_unit || "oz"}/batch`}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
                {selectedItem && (() => {
                  let unitOptions: string[];
                  if (selectedItem.item_type === "blueprint") {
                    const bpUnit = normalizeUnit(selectedItem.yield_unit) || "oz";
                    unitOptions = Array.from(new Set([bpUnit, "oz", "qt", "gal"]));
                  } else if (selectedItem.is_recipe) {
                    const ryu = normalizeUnit(selectedItem.recipe_yield_unit) || "oz";
                    unitOptions = Array.from(new Set([ryu, "oz", "qt", "gal"]));
                  } else {
                    const eff = getEffectiveUnitsPerCase(selectedItem);
                    const isCan = parseCansPerCase(selectedItem.pack_size || null) !== null;
                    unitOptions = Array.from(new Set([...(isCan ? ["cn"] : []), eff.unit, "cs", "oz", "tbsp", "tsp"]));
                  }
                  return (
                    <div className="flex items-center gap-2">
                      <Input type="number" step="0.1" placeholder="Qty" value={ingredientQty}
                        onChange={(e) => setIngredientQty(e.target.value)} className="h-8 w-20 text-xs" autoFocus />
                      <Select value={ingredientUnit} onValueChange={setIngredientUnit}>
                        <SelectTrigger className="h-8 w-20 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {unitOptions.map(u => (
                            <SelectItem key={u} value={u} className="text-xs">
                              {u === "cs" ? "cs (case)" : u === "cn" ? "cn (can)" : u}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button size="sm" className="h-8 text-xs" onClick={addIngredient}>Add</Button>
                      <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => {
                        setAddingIngredient(false); setSelectedItem(null); setIngredientSearch("");
                      }}>Cancel</Button>
                    </div>
                  );
                })()}
              </div>
            ) : !isDrilledDown ? (
              <Button variant="outline" size="sm" className="text-xs" onClick={() => setAddingIngredient(true)}>
                <Plus className="h-3 w-3 mr-1" />Add Ingredient
              </Button>
            ) : null}
          </div>

          {/* Cost Summary */}
          {ingredients.length > 0 && (
            <div className="border rounded-md p-3 bg-muted/30 space-y-2">
              <p className="text-xs font-medium">Recipe Cost</p>
              {recipeCost !== null && recipeCost > 0 ? (
                <>
                  <p className="text-sm font-mono">
                    {costPerYieldUnit !== null && costPerYieldUnit !== recipeCost ? (
                      <>Batch cost: <span className="font-semibold">${recipeCost.toFixed(2)}</span></>
                    ) : (
                      <>Cost per unit: <span className="font-semibold">${recipeCost.toFixed(2)}</span></>
                    )}
                  </p>
                  {costPerYieldUnit !== null && costPerYieldUnit !== recipeCost && (
                    <p className="text-xs text-muted-foreground font-mono">= ${costPerYieldUnit.toFixed(4)}/{yieldUnit}</p>
                  )}
                  {recipeCostResult && !recipeCostResult.allHaveCost && (() => {
                    // A1: differentiate cause when this recipe exists in the engine result.
                    const engineResult = editBlueprintId ? blueprintCostsMap?.get(editBlueprintId) : undefined;
                    const archived = engineResult?.archivedItems.length || 0;
                    const unpriced = engineResult?.unpricedItems.length || 0;
                    const missing = engineResult?.missingItems.length || recipeCostResult.missingItems.length;
                    const parts: string[] = [];
                    if (archived > 0) parts.push(`${archived} archived (brand discontinued)`);
                    if (unpriced > 0) parts.push(`${unpriced} unpriced (no vendor cost)`);
                    if (missing > 0) parts.push(`${missing} missing cost data`);
                    return (
                      <p className="text-xs text-muted-foreground italic">
                        ⚠ Partial — {parts.join(" • ")}
                      </p>
                    );
                  })()}
                  <div className="border-t border-border/40 pt-2 mt-2">
                    <Label className="text-xs text-muted-foreground">Menu Price</Label>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="relative w-28">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">$</span>
                        <Input type="number" step="0.01" min="0" placeholder="0.00" value={suggestedPrice}
                          onChange={(e) => setSuggestedPrice(e.target.value)} className="h-8 pl-6 text-xs font-mono" />
                      </div>
                      {suggestedPrice && parseFloat(suggestedPrice) > 0 && recipeCost > 0 && (
                        <Badge variant="outline" className={`font-mono text-xs ${
                          (recipeCost / parseFloat(suggestedPrice)) * 100 <= 20 ? "border-green-500/50 text-green-600 dark:text-green-400" :
                          (recipeCost / parseFloat(suggestedPrice)) * 100 <= 25 ? "border-yellow-500/50 text-yellow-600 dark:text-yellow-400" :
                          "border-red-500/50 text-red-600 dark:text-red-400"
                        }`}>
                          {((recipeCost / parseFloat(suggestedPrice)) * 100).toFixed(1)}% food cost
                        </Badge>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-xs text-muted-foreground italic">No ingredient cost data available</p>
              )}
            </div>
          )}

          {/* Countable toggle */}
          {!isDrilledDown && (
            <div className="flex items-center justify-between py-2">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">Show in inventory count</Label>
                <p className="text-xs text-muted-foreground">
                  {countable ? "This recipe will appear as a countable item" : "Hidden from counting (used as ingredient only)"}
                </p>
              </div>
              <Switch checked={countable} onCheckedChange={setCountable} />
            </div>
          )}

          {/* Pan Sizes */}
          {!isDrilledDown && countable && (
            <PanSizesSection value={panSizesConfig} onChange={setPanSizesConfig} />
          )}

          {/* Actions */}
          <div className="flex gap-2">
            {isDrilledDown ? (
              <Button variant="outline" className="flex-1" onClick={() => drillBack()}>
                ← Back to {drillStack[drillStack.length - 1]?.name || "parent"}
              </Button>
            ) : (
              <>
                {editBlueprintId && (
                  <Button
                    variant="outline"
                    className="shrink-0 gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => {
                      if (confirm("Archive this recipe? It will be moved to the Archived tab in the Brand Catalog and can be restored later.")) {
                        archiveMutation.mutate();
                      }
                    }}
                    disabled={archiveMutation.isPending}
                  >
                    {archiveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
                    Archive
                  </Button>
                )}
                <Button variant="outline" className="flex-1" onClick={() => { resetForm(); onOpenChange(false); }}>Cancel</Button>
                <Button className="flex-1" onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending || !recipeName.trim()}>
                  {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> :
                    (editBlueprintId || editRecipeId) ? "Update Recipe" : `Create ${blueprintType === "MI" ? "Menu Item" : blueprintType === "INGREDIENT" ? "Ingredient" : "Recipe"}`}
                </Button>
              </>
            )}
          </div>
        </div>
        )}
        </AppDialogBody>
      </AppDialogContent>
    </Dialog>
  );
};

export default RecipeBuilderDialog;
