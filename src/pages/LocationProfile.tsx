import { PageTitle } from '@/components/PageTitle';
import { startBuildLawCheck } from '@/lib/laborRules/lawCheck';
import { Layout } from '@/components/Layout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useState, useEffect, useRef } from 'react';
import { useDuo } from '@/hooks/useDuo';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { MapPin, ArrowLeft, Save, Shield, CalendarIcon, X } from 'lucide-react';
import { LocationMap } from '@/components/settings/LocationMap';
import { LaborRulesSection } from '@/components/settings/LaborRulesSection';
import { StoreClosuresSection } from '@/components/settings/StoreClosuresSection';

import { IntegrationsSection } from '@/components/settings/IntegrationsSection';
import { InitiateBillingCard } from '@/components/billing/InitiateBillingCard';
import { ActiveSwitchCard } from '@/components/settings/ActiveSwitchCard';
import { useLocation as useAppLocation } from '@/hooks/useLocation';

import { useAuth } from '@/lib/auth';
import { useUserRole } from '@/hooks/useUserRole';
import { format } from 'date-fns';
import { parseDateOnly, formatDateOnly } from '@/utils/timezoneUtils';
import { getCutoffExample } from '@/utils/timeOffCutoff';


const TIMEZONES = [
  { value: "America/Los_Angeles", label: "Pacific Time (PT)" },
  { value: "America/Denver", label: "Mountain Time (MT)" },
  { value: "America/Chicago", label: "Central Time (CT)" },
  { value: "America/New_York", label: "Eastern Time (ET)" },
  { value: "America/Anchorage", label: "Alaska Time (AKT)" },
  { value: "Pacific/Honolulu", label: "Hawaii Time (HT)" },
  { value: "America/Phoenix", label: "Arizona (no DST)" },
];

const DAYS_OF_WEEK = [
  { value: 1, label: "Monday", short: "Mon" },
  { value: 2, label: "Tuesday", short: "Tue" },
  { value: 3, label: "Wednesday", short: "Wed" },
  { value: 4, label: "Thursday", short: "Thu" },
  { value: 5, label: "Friday", short: "Fri" },
  { value: 6, label: "Saturday", short: "Sat" },
  { value: 0, label: "Sunday", short: "Sun" },
];

interface DayHours {
  day_of_week: number;
  open_time: string;
  close_time: string;
  is_closed: boolean;
}

export default function LocationProfile() {
  const { locationId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const duo = useDuo();
  const routerLocation = useLocation();
  const { user } = useAuth();
  const { isSuperAdmin } = useUserRole();
  const isNew = locationId === 'new';
  const orgId = searchParams.get('org');
  
  const [location, setLocation] = useState<any>(isNew ? { name: '', address: '', location_type: 'standard' } : null);
  const [loading, setLoading] = useState(!isNew);
  const [orgInactive, setOrgInactive] = useState(false);
  const { refetchLocations } = useAppLocation();
  const [saving, setSaving] = useState(false);

  // Settings state (merged from LocationSettingsSection)
  const [timezone, setTimezone] = useState("America/Los_Angeles");
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [blackoutDates, setBlackoutDates] = useState<Date[]>([]);
  const [cutoffEnabled, setCutoffEnabled] = useState(false);
  const [cutoffDaysBefore, setCutoffDaysBefore] = useState(7);
  const [breakCoverageEnabled, setBreakCoverageEnabled] = useState(false);
  const [cutoffTime, setCutoffTime] = useState("17:00");
  const [businessHours, setBusinessHours] = useState<DayHours[]>(
    DAYS_OF_WEEK.map(day => ({
      day_of_week: day.value,
      open_time: "11:00",
      close_time: "22:00",
      is_closed: false,
    }))
  );

  // Scroll to hash section on load
  useEffect(() => {
    if (routerLocation.hash && !loading) {
      const elementId = routerLocation.hash.replace('#', '');
      setTimeout(() => {
        const element = document.getElementById(elementId);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 100);
    }
  }, [routerLocation.hash, loading]);

  useEffect(() => {
    if (locationId && !isNew) {
      fetchLocation();
      fetchLocationSettings();
      fetchBusinessHours();
    }
  }, [locationId, isNew]);

  useEffect(() => {
    if (!isSuperAdmin || !location?.organization_id) return;
    supabase.from('organizations').select('is_active').eq('id', location.organization_id).maybeSingle()
      .then(({ data }) => setOrgInactive(data?.is_active === false));
  }, [isSuperAdmin, location?.organization_id]);

  const fetchLocation = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('locations')
        .select('*')
        .eq('id', locationId)
        .single();

      if (error) throw error;
      setLocation(data);
    } catch (error: any) {
      console.error('Error fetching location:', error);
      toast.error('Failed to load location');
      navigate('/settings');
    } finally {
      setLoading(false);
    }
  };

  // Tracks the store currently on screen so a slow settings reply for a
  // store the user already switched away from is ignored.
  const currentLocationIdRef = useRef(locationId);
  currentLocationIdRef.current = locationId;

  const fetchLocationSettings = async () => {
    if (!locationId) return;
    const requestedLocationId = locationId;
    // Don't show (or let Save write) the previous store's dates while this store loads.
    setSettingsId(null);
    setBlackoutDates([]);
    try {
      const { data, error } = await supabase
        .from("location_settings")
        .select("*")
        .eq("location_id", locationId)
        .maybeSingle();

      if (error) throw error;
      if (currentLocationIdRef.current !== requestedLocationId) return;

      if (data) {
        setSettingsId(data.id);
        setTimezone(data.timezone || "America/Los_Angeles");
        setBlackoutDates(
          data.blackout_dates ? data.blackout_dates.map((d: string) => parseDateOnly(d)) : []
        );
        setCutoffEnabled(!!(data as any).time_off_cutoff_enabled);
        if (typeof (data as any).time_off_cutoff_days_before === "number") setCutoffDaysBefore((data as any).time_off_cutoff_days_before);
        if ((data as any).time_off_cutoff_time) setCutoffTime(String((data as any).time_off_cutoff_time).slice(0, 5));
        setBreakCoverageEnabled(!!(data as any).break_coverage_enabled);
      }
    } catch (error) {
      console.error("Error fetching location settings:", error);
    }
  };

  const fetchBusinessHours = async () => {
    if (!locationId) return;
    try {
      const { data, error } = await supabase
        .from("location_hours")
        .select("*")
        .eq("location_id", locationId)
        .order("day_of_week");

      if (error) throw error;

      if (data && data.length > 0) {
        setBusinessHours(
          DAYS_OF_WEEK.map(day => {
            const existing = data.find(d => d.day_of_week === day.value);
            return existing
              ? {
                  day_of_week: existing.day_of_week,
                  open_time: existing.open_time || "11:00",
                  close_time: existing.close_time || "22:00",
                  is_closed: existing.is_closed,
                }
              : {
                  day_of_week: day.value,
                  open_time: "11:00",
                  close_time: "22:00",
                  is_closed: false,
                };
          })
        );
      }
    } catch (error) {
      console.error("Error fetching business hours:", error);
    }
  };

  const updateDayHours = (dayOfWeek: number, field: keyof DayHours, value: string | boolean) => {
    setBusinessHours(prev =>
      prev.map(day =>
        day.day_of_week === dayOfWeek ? { ...day, [field]: value } : day
      )
    );
  };

  // Geocode address to get coordinates
  const geocodeAddress = async (address: string): Promise<{ lat: number; lng: number } | null> => {
    if (!address.trim()) return null;
    
    try {
      let response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1&countrycodes=us`,
        { headers: { 'User-Agent': 'CrooHQ/1.0' } }
      );
      let data = await response.json();
      
      if (!data || data.length === 0) {
        const simplified = address.replace(/\s*(suite|ste|unit|apt|#)\s*\d+\w*/gi, '').trim();
        response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(simplified)}&limit=1&countrycodes=us`,
          { headers: { 'User-Agent': 'CrooHQ/1.0' } }
        );
        data = await response.json();
      }
      
      if (data && data.length > 0) {
        return {
          lat: parseFloat(data[0].lat),
          lng: parseFloat(data[0].lon),
        };
      }
      return null;
    } catch (error) {
      console.error('Geocoding error:', error);
      return null;
    }
  };

  const handleSave = async () => {
    if (!location || !location.name.trim()) {
      toast.error('Please enter a location name');
      return;
    }

    try {
      setSaving(true);
      
      // Geocode address if provided and coordinates not set
      let coordinates = { lat: location.latitude, lng: location.longitude };
      if (location.address?.trim() && (!location.latitude || !location.longitude)) {
        toast.info('Looking up address coordinates...');
        const geocoded = await geocodeAddress(location.address);
        if (geocoded) {
          coordinates = { lat: geocoded.lat, lng: geocoded.lng };
        }
      }
      
      if (isNew) {
        // Create new location
        const { data: newLocation, error: createError } = await supabase
          .from('locations')
          .insert({
            name: location.name.trim(),
            address: location.address?.trim() || null,
            latitude: coordinates.lat || null,
            longitude: coordinates.lng || null,
            location_type: location.location_type || 'standard',
            organization_id: orgId || null,
            created_by: user?.id,
            store_number: location.store_number?.trim() || null,
          })
          .select()
          .single();

        if (createError) throw createError;

        // Assign current user to the new location
        if (user?.id && newLocation) {
          await supabase.from('user_locations').insert({
            user_id: user.id,
            location_id: newLocation.id,
          });

          // Create default location settings
          await supabase.from('location_settings').insert({
            location_id: newLocation.id,
            timezone: 'America/Los_Angeles',
          });
        }

        // Labor rules: seeded on the server from the state preset for this address.
        if (newLocation) {
          const { error: seedErr } = await supabase.rpc('seed_labor_rules_from_preset' as any, { _location_id: newLocation.id });
          if (seedErr) console.error('Seed labor rules error:', seedErr);
          else startBuildLawCheck(newLocation.id);
        }

        toast.success('Location created successfully');
        navigate(`/location/${newLocation.id}`);
      } else {
        // 1. Save location info
        const { error } = await supabase
          .from('locations')
          .update({
            name: location.name.trim(),
            address: location.address?.trim() || null,
            latitude: coordinates.lat ? parseFloat(String(coordinates.lat)) : null,
            longitude: coordinates.lng ? parseFloat(String(coordinates.lng)) : null,
            store_number: location.store_number?.trim() || null,
            vendor_territory: location.vendor_territory?.trim() || null,
          })
          .eq('id', location.id);

        if (error) throw error;

        // 2. Save location settings (timezone, blackout dates)
        const settingsData = {
          timezone,
          blackout_dates: blackoutDates.map(d => formatDateOnly(d)),
          time_off_cutoff_enabled: cutoffEnabled,
          time_off_cutoff_days_before: cutoffDaysBefore,
          time_off_cutoff_time: cutoffTime,
          break_coverage_enabled: breakCoverageEnabled,
        };

        if (settingsId) {
          const { error: settingsError } = await supabase
            .from("location_settings")
            .update({ ...settingsData, updated_at: new Date().toISOString() })
            .eq("location_id", locationId);
          if (settingsError) throw settingsError;
        } else {
          const { data: newSettings, error: settingsError } = await supabase
            .from("location_settings")
            .insert({ location_id: locationId, ...settingsData })
            .select()
            .single();
          if (settingsError) throw settingsError;
          if (newSettings) setSettingsId(newSettings.id);
        }

        // 3. Save business hours
        for (const dayHours of businessHours) {
          const { error: hoursError } = await supabase
            .from("location_hours")
            .upsert({
              location_id: locationId,
              day_of_week: dayHours.day_of_week,
              open_time: dayHours.is_closed ? null : dayHours.open_time,
              close_time: dayHours.is_closed ? null : dayHours.close_time,
              is_closed: dayHours.is_closed,
              updated_at: new Date().toISOString(),
            }, {
              onConflict: 'location_id,day_of_week',
            });
          if (hoursError) throw hoursError;
        }

        toast.success('Location settings saved');
        fetchLocation();
      }
    } catch (error: any) {
      console.error('Error saving location:', error);
      toast.error(error.message || 'Failed to save location');
    } finally {
      setSaving(false);
    }
  };


  const addBlackoutDate = (date: Date | undefined) => {
    if (!date) return;
    const exists = blackoutDates.some(
      d => format(d, "yyyy-MM-dd") === format(date, "yyyy-MM-dd")
    );
    if (!exists) {
      setBlackoutDates([...blackoutDates, date]);
    }
  };

  const removeBlackoutDate = (dateToRemove: Date) => {
    setBlackoutDates(
      blackoutDates.filter(
        d => format(d, "yyyy-MM-dd") !== format(dateToRemove, "yyyy-MM-dd")
      )
    );
  };

  // Duo: orb's "Save settings".
  useEffect(() => {
    if (!duo.isDuo) return;
    const save = () => { handleSave(); };
    window.addEventListener('location-save', save);
    return () => window.removeEventListener('location-save', save);
  });

  if (loading) {
    return (
      <Layout>
        <div className="flex items-center justify-center h-64">
          <p className="text-muted-foreground">Loading location...</p>
        </div>
      </Layout>
    );
  }

  if (!location && !isNew) {
    return (
      <Layout>
        <div className="flex items-center justify-center h-64">
          <p className="text-muted-foreground">Location not found</p>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className={duo.isDuo ? (duo.isOpen ? 'duo-tasks-page duo-tasks-left space-y-6' : 'duo-tasks-page space-y-6') : "[&>*:not(:first-child):not(:nth-child(2))]:mt-6 w-full overflow-x-hidden"}>
        {/* Header */}
        <PageTitle
          color="blue"
          leading={
            <Button variant="ghost" size="icon" onClick={() => orgId ? navigate(`/organization/${orgId}`) : navigate('/settings')}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
          }
          subtitle={isNew ? 'Create a new location' : 'Manage location settings'}
        >
          {isNew ? 'New Location' : location?.name}
        </PageTitle>

        {/* Map */}
        {!isNew && location?.latitude && location?.longitude && (
          <div className="w-full h-40 sm:h-48 rounded-lg overflow-hidden border shadow-sm">
            <LocationMap 
              lat={parseFloat(location.latitude)} 
              lng={parseFloat(location.longitude)}
              locationName={location.name}
              address={location.address}
            />
          </div>
        )}

        <div className="flex flex-col gap-6 min-w-0">
          {/* Unified Location Settings Card */}
          <Card className={duo.isDuo ? 'duo-profile-card duo-loc-card' : undefined}>
            <CardHeader>
              <CardTitle>Location Settings</CardTitle>
              <CardDescription>
                {isNew ? 'Enter details for the new location' : 'Configure location details, hours, and preferences'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Location Information */}
              <div className="space-y-4">
                <Label className="text-base font-semibold">General Information</Label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="location-name">Location Name</Label>
                    <Input
                      id="location-name"
                      value={location?.name || ''}
                      onChange={(e) => setLocation({...location, name: e.target.value})}
                      placeholder="e.g., Downtown Store"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="store-number">Store Number</Label>
                    <Input
                      id="store-number"
                      value={location?.store_number || ''}
                      onChange={(e) => setLocation({...location, store_number: e.target.value})}
                      placeholder="e.g., 1234"
                    />
                    <p className="text-xs text-muted-foreground">
                      Optional franchise store number
                    </p>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="location-address">Address</Label>
                  <Textarea
                    id="location-address"
                    placeholder="123 Main St, City, State ZIP"
                    value={location?.address || ''}
                    onChange={(e) => setLocation({...location, address: e.target.value})}
                  />
                </div>
                {!isNew && (
                  <div className="space-y-2">
                    <Label htmlFor="vendor-territory">Vendor Territory</Label>
                    <Input
                      id="vendor-territory"
                      placeholder="e.g., PFG-SoCal"
                      value={location?.vendor_territory || ''}
                      onChange={(e) => setLocation({...location, vendor_territory: e.target.value})}
                    />
                    <p className="text-xs text-muted-foreground">
                      Vendor distribution region for SKU health tracking
                    </p>
                  </div>
                )}
                
              </div>

              {/* Timezone - only for existing locations */}
              {!isNew && (
                <>
                  <div className="border-t pt-6 space-y-3">
                    <Label className="text-base font-semibold">Timezone</Label>
                    <Select value={timezone} onValueChange={setTimezone}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TIMEZONES.map((tz) => (
                          <SelectItem key={tz.value} value={tz.value}>
                            {tz.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Business Hours */}
                  <div className="border-t pt-6 space-y-3">
                    <Label className="text-base font-semibold">Business Hours</Label>
                    <p className="text-sm text-muted-foreground">
                      Set opening and closing times for each day of the week
                    </p>
                    <div className="space-y-2">
                      {DAYS_OF_WEEK.map((day) => {
                        const dayHours = businessHours.find(d => d.day_of_week === day.value);
                        return (
                          <div key={day.value} className="flex items-center gap-2 p-2 rounded-lg bg-muted/30">
                            <span className="w-9 shrink-0 text-sm font-medium">{day.short}</span>
                            <Switch variant="regular"
                              checked={!dayHours?.is_closed}
                              onCheckedChange={(checked) => updateDayHours(day.value, 'is_closed', !checked)}
                            />
                            {dayHours?.is_closed ? (
                              <span className="text-xs text-muted-foreground">Closed</span>
                            ) : (
                              <div className="flex items-center gap-1 min-w-0 flex-1">
                                <Input
                                  type="time"
                                  value={dayHours?.open_time || "11:00"}
                                  onChange={(e) => updateDayHours(day.value, 'open_time', e.target.value)}
                                  className="flex-1 min-w-0 h-8 text-xs px-1.5"
                                />
                                <span className="text-muted-foreground text-xs shrink-0">-</span>
                                <Input
                                  type="time"
                                  value={dayHours?.close_time || "22:00"}
                                  onChange={(e) => updateDayHours(day.value, 'close_time', e.target.value)}
                                  className="flex-1 min-w-0 h-8 text-xs px-1.5"
                                />
                              </div>
                            )}
                          </div>

                        );
                      })}
                    </div>
                  </div>

                  {/* Blackout Dates */}
                  <div className="border-t pt-6 space-y-3">
                    <Label className="text-base font-semibold">Blackout Dates</Label>
                    <p className="text-sm text-muted-foreground">
                      Days when employees should not request time off (holidays, busy periods, etc.)
                    </p>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="w-full justify-start">
                          <CalendarIcon className="mr-2 h-4 w-4" />
                          Add Blackout Date
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          onSelect={addBlackoutDate}
                        />
                      </PopoverContent>
                    </Popover>

                    {blackoutDates.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-2">
                        {blackoutDates
                          .sort((a, b) => a.getTime() - b.getTime())
                          .map((date, index) => (
                            <div
                              key={index}
                              className="flex items-center gap-1 bg-destructive/10 text-destructive px-3 py-1 rounded-md"
                            >
                              <span className="text-sm">{format(date, "MMM d, yyyy")}</span>
                              <Button variant="ghost" size="icon-sm"
                                onClick={() => removeBlackoutDate(date)}
                                className="[&_svg]:size-auto hover:bg-destructive/20"
                              >
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>

                  {/* Closures (RC-110) — separate from Blackout Dates; saves on its own */}
                  {!isNew && locationId && <StoreClosuresSection locationId={locationId} />}

                  {/* Time-Off Request Cutoff */}
                  <div className="border-t pt-6 space-y-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <Label className="text-base font-semibold">Time-Off Request Cutoff</Label>
                        <p className="text-sm text-muted-foreground">
                          Auto-deny time-off requests submitted too close to the start of the requested week (Monday). Managers can still approve denied requests in Availability.
                        </p>
                      </div>
                      <Switch variant="regular" checked={cutoffEnabled} onCheckedChange={setCutoffEnabled} />
                    </div>

                    {cutoffEnabled && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div className="space-y-1">
                          <Label className="text-xs">Days Before Week Start</Label>
                          <Input
                            type="number"
                            min={1}
                            max={60}
                            value={cutoffDaysBefore}
                            onChange={(e) => setCutoffDaysBefore(Math.max(1, parseInt(e.target.value, 10) || 1))}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Cutoff Time</Label>
                          <Input type="time" value={cutoffTime} onChange={(e) => setCutoffTime(e.target.value)} />
                        </div>
                        <p className="col-span-2 text-xs text-muted-foreground">
                          {getCutoffExample(cutoffDaysBefore, cutoffTime, timezone)}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Break Coverage Assignments */}
                  <div className="border-t pt-6 space-y-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <Label className="text-base font-semibold">Break Coverage Assignments</Label>
                        <p className="text-sm text-muted-foreground">
                          Lets you schedule break times within shifts and assign a coverer for each break. Used by daycares and any location with pre-arranged break coverage. When off, no break UI appears on the schedule.
                        </p>
                      </div>
                      <Switch variant="regular" checked={breakCoverageEnabled} onCheckedChange={setBreakCoverageEnabled} />
                    </div>
                  </div>
                </>
              )}

              

              {/* Unified Save Button (Duo: orb carries Save settings) */}
              <div className={duo.isDuo ? 'hidden' : 'border-t pt-6'}>
                <Button onClick={handleSave} disabled={saving} className="w-full sm:w-auto">
                  <Save className="h-4 w-4 mr-2" />
                  {saving ? 'Saving...' : isNew ? 'Create Location' : 'Save All Settings'}
                </Button>
              </div>
            </CardContent>
          </Card>


          {(() => {
            const trailing = (
              <>
                {!isNew && isSuperAdmin && location?.name && (
                  <InitiateBillingCard locationId={locationId!} locationName={location.name} />
                )}

                {/* Labor Rules */}
                {!isNew && (
                  <LaborRulesSection locationId={locationId} />
                )}

                {/* Integrations - at bottom, for all existing locations */}
                {!isNew && (
                  <IntegrationsSection locationId={locationId} />
                )}

                {/* Active / Inactive switch — super admin only */}
                {!isNew && isSuperAdmin && location?.id && (
                  <ActiveSwitchCard
                    kind="location"
                    id={location.id}
                    name={location.name}
                    isActive={location.is_active !== false}
                    orgInactive={orgInactive}
                    onChanged={(active) => {
                      setLocation((prev: any) => ({ ...prev, is_active: active }));
                      refetchLocations();
                    }}
                  />
                )}
              </>
            );
            return duo.isDuo && duo.isOpen ? <aside className="duo-tasks-dock duo-loc-dock flex flex-col gap-6">{trailing}</aside> : trailing;
          })()}

        </div>
      </div>
    </Layout>
  );
}
