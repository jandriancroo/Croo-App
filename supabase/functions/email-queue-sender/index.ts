import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { Resend } from 'https://esm.sh/resend@2.0.0'
import { requireInternalCaller } from '../_shared/callerAuth.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  // Cron / service-to-service only.
  const denied = requireInternalCaller(req, corsHeaders)
  if (denied) return denied

  // Ack the cron tick immediately and drain in the background. Draining inline
  // could exceed the worker wall-clock limit, which the edge surfaced as a 502
  // on every scheduled invocation.
  const work = drainEmailQueue()

  // @ts-ignore — EdgeRuntime.waitUntil is available in the Supabase edge runtime
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime.waitUntil) {
    // @ts-ignore
    EdgeRuntime.waitUntil(work)
  }

  return new Response(JSON.stringify({ accepted: true }), {
    status: 202,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
})

async function drainEmailQueue() {
  const startedAt = Date.now()

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const resendApiKey = Deno.env.get('RESEND_API_KEY')

  if (!resendApiKey) {
    console.error('[email-queue-sender] RESEND_API_KEY not configured')
    return
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey)
  const resend = new Resend(resendApiKey)

  try {
    // Fetch pending emails (oldest first, max 20 per run to stay within limits)
    // Exclude orchestration wrapper rows: those have empty html/to_addresses and are
    // managed by email-batch-sender. Only pick up rows with actual content to deliver.
    const { data: queue, error: queueError } = await supabase
      .from('email_queue')
      .select('*')
      .eq('status', 'pending')
      .lt('retry_count', 3)
      .neq('html', '')
      .not('to_addresses', 'eq', '{}')
      .order('created_at', { ascending: true })
      .limit(20)

    if (queueError) {
      console.error('[email-queue-sender] Queue fetch error:', queueError)
      throw queueError
    }

    if (queue && queue.length > 0) console.log(`[email-queue-sender] Processing ${queue.length} queued emails`)

    let sentCount = 0
    let errorCount = 0

    for (const item of queue || []) {
      // Leave headroom before the runtime kills the worker; the rest rolls to the next tick.
      if (Date.now() - startedAt > 100_000) {
        console.log('[email-queue-sender] Time budget reached — deferring remaining items to next tick')
        break
      }
      try {
        // Filter out bounced email addresses
        const bouncedAddresses = await supabase
          .from('bounced_emails')
          .select('email_address')
          .in('email_address', item.to_addresses)
        
        let recipientList = item.to_addresses
        if (bouncedAddresses.data && bouncedAddresses.data.length > 0) {
          const bounced = new Set(bouncedAddresses.data.map(b => b.email_address))
          recipientList = item.to_addresses.filter((addr: string) => !bounced.has(addr))
          
          if (recipientList.length === 0) {
            console.log(`[email-queue-sender] ⏭️  Skipping - all recipients bounced: ${item.to_addresses.join(', ')}`)
            await supabase
              .from('email_queue')
              .update({ status: 'bounced' })
              .eq('id', item.id)
            continue
          }
        }
        
        const sendOpts: any = {
          from: item.from_address,
          to: recipientList,
          subject: item.subject,
          html: item.html,
        }

        // Support attachments stored in metadata
        if (item.metadata?.attachments && Array.isArray(item.metadata.attachments)) {
          sendOpts.attachments = item.metadata.attachments
        }

        const result = await resend.emails.send(sendOpts)

        if (result.error) {
          throw new Error(result.error.message || 'Resend API error')
        }

        // Mark as sent
        await supabase
          .from('email_queue')
          .update({
            status: 'sent',
            sent_at: new Date().toISOString(),
            metadata: { ...(item.metadata || {}), resend_id: result.data?.id },
          })
          .eq('id', item.id)

        sentCount++
        console.log(`[email-queue-sender] ✅ Sent: ${item.subject} → ${item.to_addresses.join(', ')}`)

      } catch (sendErr: any) {
        errorCount++
        const newRetryCount = item.retry_count + 1
        const errorMsg = sendErr.message || 'Unknown error'
        
        // Detect bounce errors (permanent delivery failures)
        const isBounce = errorMsg.includes('bounced') || 
                        errorMsg.includes('invalid email') ||
                        errorMsg.includes('does not exist') ||
                        errorMsg.includes('undeliverable') ||
                        sendErr.code === 'UNPROCESSABLE_ENTITY'
        
        if (isBounce && item.to_addresses && Array.isArray(item.to_addresses)) {
          await recordBounces(supabase, item.to_addresses, errorMsg)
          
          // Mark as bounced so we don't retry
          await supabase
            .from('email_queue')
            .update({
              status: 'bounced',
              last_error: `Bounced: ${errorMsg}`,
            })
            .eq('id', item.id)
        } else {
          // Transient error - retry up to 3 times
          const newStatus = newRetryCount >= 3 ? 'failed' : 'pending'
          
          console.error(`[email-queue-sender] ❌ Failed (attempt ${newRetryCount}/3): ${item.subject}`, errorMsg)

          await supabase
            .from('email_queue')
            .update({
              retry_count: newRetryCount,
              last_error: errorMsg,
              status: newStatus,
            })
            .eq('id', item.id)
        }
      }

      // Small delay between sends to respect rate limits
      await new Promise(resolve => setTimeout(resolve, 200))
    }

    console.log(`[email-queue-sender] Done: ${sentCount} sent, ${errorCount} errors`)
  } catch (error: any) {
    console.error('[email-queue-sender] Fatal error:', error)
  }

  try {
    await checkInviteDelivery(supabase, resend)
  } catch (err: any) {
    console.error('[email-queue-sender] Delivery check failed:', err?.message || err)
  }
}

// Record each address in bounced_emails (shared by the send-error and delivery-check paths).
async function recordBounces(supabase: any, addresses: string[], reason: string) {
  for (const email of addresses) {
    const { error: bounceError } = await supabase
      .from('bounced_emails')
      .upsert({
        email_address: email,
        bounce_reason: reason,
        bounced_at: new Date().toISOString(),
        bounce_count: 1,
      }, { onConflict: 'email_address' })
    if (!bounceError) {
      console.log(`[email-queue-sender] 🚫 Marked as bounced: ${email}`)
    }
  }
}

// Read-only follow-up on recent invite emails: ask Resend what happened. Never resends.
async function checkInviteDelivery(supabase: any, resend: any) {
  const now = Date.now()
  const since = new Date(now - 72 * 3600_000).toISOString()
  const staleBefore = now - 10 * 60_000
  const { data: rows, error } = await supabase
    .from('email_queue')
    .select('id, to_addresses, metadata')
    .in('source', ['invite', 'resend_invite'])
    .eq('status', 'sent')
    .gt('sent_at', since)
    .not('metadata->>resend_id', 'is', null)
    .order('sent_at', { ascending: false })
    .limit(100)
  if (error) throw error
  const due = (rows || []).filter((r: any) => {
    const c = r.metadata?.delivery_checked_at
    return !c || new Date(c).getTime() < staleBefore
  }).slice(0, 25)

  for (const row of due) {
    try {
      const res = await resend.emails.get(row.metadata.resend_id)
      if (res?.error) { console.warn(`[email-queue-sender] Delivery check skipped for ${row.id}`); continue }
      const lastEvent = res?.data?.last_event
      const metadata = { ...(row.metadata || {}), delivery_checked_at: new Date().toISOString() }
      const update: Record<string, unknown> = { metadata }
      if (lastEvent === 'bounced') {
        update.status = 'bounced'
        update.last_error = 'Bounced (Resend)'
        await recordBounces(supabase, row.to_addresses || [], 'Bounced (Resend)')
      } else if (lastEvent === 'complained') {
        update.status = 'complained'
        for (const email of row.to_addresses || []) {
          await supabase.from('suppressed_emails')
            .upsert({ email, reason: 'complaint' }, { onConflict: 'email', ignoreDuplicates: true })
        }
      } else if (lastEvent === 'delivered') {
        metadata.delivery_status = 'delivered'
      }
      await supabase.from('email_queue').update(update).eq('id', row.id)
    } catch (err: any) {
      console.warn(`[email-queue-sender] Delivery check error for ${row.id}:`, err?.message || 'unknown')
    }
  }

}
