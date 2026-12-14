import { Link } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { PageTitle } from '@/components/PageTitle';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useNotificationInbox, formatInboxStamp } from '@/hooks/useNotificationInbox';

/** My Alerts: this person's own list of alerts (headline, date and time, tap through). Separate from the store-wide Alert Feed. */
export default function MyAlerts() {
  const { items, unseen, loading, markSeen } = useNotificationInbox(200);
  return (
    <Layout>
      <PageTitle
        color="red"
        subtitle="Every alert sent to you, including ones held while you were off the clock"
        action={unseen.length > 0 && <Button variant="outline" onClick={() => markSeen()}>Mark all seen</Button>}
      >My Alerts</PageTitle>
      <div className="mt-4 space-y-2">
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading...</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No alerts yet.</p>
        ) : items.map(i => (
          <Card key={i.id} className={i.seen_at ? 'opacity-70' : ''}>
            <CardContent className="p-3 flex items-start justify-between gap-3">
              <div>
                {i.link_url ? (
                  <Link to={i.link_url} onClick={() => markSeen([i.id])} className="text-sm font-medium underline-offset-2 hover:underline">{i.headline}</Link>
                ) : (
                  <span className="text-sm font-medium">{i.headline}</span>
                )}
                <div className="text-xs text-muted-foreground">{formatInboxStamp(i.created_at)}</div>
              </div>
              {!i.seen_at && <Badge variant="secondary">New</Badge>}
            </CardContent>
          </Card>
        ))}
      </div>
    </Layout>
  );
}
