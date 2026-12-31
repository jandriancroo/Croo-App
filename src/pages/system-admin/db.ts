import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

/** The generated database types don't list the System Admin table and functions until
 *  the migration is applied and types regenerate; this is the same client, untyped. */
export const sysDb = supabase as unknown as SupabaseClient;
