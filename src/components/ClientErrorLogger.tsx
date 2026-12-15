import { useEffect } from 'react';
import { useAuth } from '@/lib/auth';
import { installClientErrorLog, logClientEvent, setClientErrorLogUser } from '@/utils/clientErrorLog';
import { setTapSafetyNetListener } from '@/components/TapSafetyNet';

/** Installs the scrubbed, rate-limited freeze / error log (see utils/clientErrorLog.ts). Renders nothing. */
export function ClientErrorLogger() {
  const { user } = useAuth();
  useEffect(() => { setClientErrorLogUser(user?.id ?? null); }, [user?.id]);
  useEffect(() => {
    const off = installClientErrorLog();
    setTapSafetyNetListener((trigger) => {
      logClientEvent('stuck_pointer_cleared', { message: 'body pointer-events:none cleared', trigger });
    });
    return () => { off(); setTapSafetyNetListener(null); };
  }, []);
  return null;
}

export default ClientErrorLogger;
