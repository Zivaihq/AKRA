// backend/supabase/functions/whop-webhook/index.ts
// Supabase Edge Function for Whop webhooks
// Deploy: supabase functions deploy whop-webhook

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verify } from "https://deno.land/x/hmac@v1.0.0/mod.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-whop-signature',
};

interface WhopWebhookPayload {
  event: string;
  data: {
    membership_id: string;
    plan_id: string;
    user_id: string;
    status: string;
    current_period_start: number;
    current_period_end: number;
    cancel_at_period_end: boolean;
    metadata?: Record<string, string>;
  };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const whopSecret = Deno.env.get('WHOP_WEBHOOK_SECRET');
    if (!whopSecret) {
      throw new Error('WHOP_WEBHOOK_SECRET not configured');
    }

    // Verify signature
    const signature = req.headers.get('x-whop-signature');
    const body = await req.text();
    
    const expectedSignature = await verify(whopSecret, body, 'sha256');
    if (signature !== expectedSignature) {
      console.error('Invalid webhook signature');
      return new Response('Invalid signature', { status: 401, headers: corsHeaders });
    }

    const payload: WhopWebhookPayload = JSON.parse(body);
    console.log(`Whop webhook: ${payload.event}`, payload.data);

    // Initialize Supabase admin client
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    
    if (!supabaseUrl || !serviceKey) {
      throw new Error('Supabase credentials not configured');
    }

    const supabase = createClient(supabaseUrl, serviceKey);

    const { event, data } = payload;
    const { membership_id, plan_id, user_id, status, current_period_start, current_period_end, cancel_at_period_end } = data;

    // Map Whop plan to our plan
    const planMap: Record<string, 'free' | 'ultra'> = {
      [Deno.env.get('WHOP_PLAN_ID_ULTRA') || 'plan_ultra']: 'ultra',
    };
    
    const plan = planMap[plan_id] || 'free';

    switch (event) {
      case 'membership.created':
      case 'membership.updated': {
        // Upsert subscription
        const { error: subError } = await supabase
          .from('subscriptions')
          .upsert({
            user_id,
            whop_membership_id: membership_id,
            whop_plan_id: plan_id,
            status,
            current_period_start: new Date(current_period_start * 1000).toISOString(),
            current_period_end: new Date(current_period_end * 1000).toISOString(),
            cancel_at_period_end,
            updated_at: new Date().toISOString(),
          }, {
            onConflict: 'whop_membership_id',
          });

        if (subError) throw subError;

        // Update user profile plan
        const { error: profileError } = await supabase
          .from('profiles')
          .update({ 
            plan, 
            plan_status: status,
            plan_expires_at: new Date(current_period_end * 1000).toISOString(),
            whop_customer_id: user_id,
            whop_subscription_id: membership_id,
            updated_at: new Date().toISOString(),
          })
          .eq('id', user_id);

        if (profileError) throw profileError;

        // Log audit event
        await supabase
          .from('audit_events')
          .insert({
            user_id,
            event_type: event === 'membership.created' ? 'plan_purchase' : 'plan_renewal',
            metadata: { plan, membership_id, status },
          });

        break;
      }

      case 'membership.cancelled': {
        const { error } = await supabase
          .from('subscriptions')
          .update({ status: 'canceled' })
          .eq('whop_membership_id', membership_id);

        if (error) throw error;

        await supabase
          .from('profiles')
          .update({ 
            plan: 'free',
            plan_status: 'canceled',
            updated_at: new Date().toISOString(),
          })
          .eq('id', user_id);

        await supabase
          .from('audit_events')
          .insert({
            user_id,
            event_type: 'plan_cancel',
            metadata: { plan, membership_id },
          });

        break;
      }

      case 'membership.payment_failed': {
        await supabase
          .from('subscriptions')
          .update({ status: 'past_due' })
          .eq('whop_membership_id', membership_id);

        await supabase
          .from('profiles')
          .update({ plan_status: 'past_due' })
          .eq('id', user_id);

        await supabase
          .from('audit_events')
          .insert({
            user_id,
            event_type: 'payment_failed',
            metadata: { plan, membership_id },
          });

        break;
      }

      case 'membership.refunded': {
        await supabase
          .from('subscriptions')
          .update({ status: 'canceled' })
          .eq('whop_membership_id', membership_id);

        await supabase
          .from('profiles')
          .update({ 
            plan: 'free',
            plan_status: 'canceled',
            updated_at: new Date().toISOString(),
          })
          .eq('id', user_id);

        await supabase
          .from('audit_events')
          .insert({
            user_id,
            event_type: 'refund',
            metadata: { plan, membership_id },
          });

        break;
      }
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Webhook error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});