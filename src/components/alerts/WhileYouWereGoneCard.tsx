import { Link, useNavigate } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { BellRing } from 'lucide-react';
import { useNotificationInbox, formatInboxStamp } from '@/hooks/useNotificationInbox';

/** Newest few unseen alerts (headline + date/time), with a link to the full list. Hidden when nothing is unseen. */
export function WhileYouWereGoneCard() {
  const navigate = useNavigate();
  const { unseen, markSeen } = useNotificationInbox(50);
  if (unseen.length === 0) return null;
  const shown = unseen.slice(0, 4);
  return (
    <Card data-testid="while-you-were-gone">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center gap-2 font-semibold">
          <BellRing className="h-4 w-4" /> While you were gone
        </div>
        <ul className="space-y-2">
          {shown.map(i => (
            <li key={i.id} className="text-sm">
              {i.link_url ? (
                <Link to={i.link_url} onClick={() => markSeen([i.id])} className="font-medium underline-offset-2 hover:underline">{i.headline}</Link>
              ) : (
                <span className="font-medium">{i.headline}</span>
              )}
              <div className="text-xs text-muted-foreground">{formatInboxStamp(i.created_at)}</div>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => navigate('/my-alerts')}>
            See all{unseen.length > shown.length ? ` (${unseen.length})` : ''}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => markSeen()}>Mark all seen</Button>
        </div>
      </CardContent>
    </Card>
  );
}
