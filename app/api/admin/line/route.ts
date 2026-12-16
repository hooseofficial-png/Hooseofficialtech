import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { calendlyConfigured } from '@/lib/recruit-server';

// Admin · LINE OA applicants: everyone who added the OA, with funnel counts.
export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { data, error } = await sbAdmin().from('line_users')
    .select('line_user_id, display_name, full_name, phone, email, role, status, position, portfolio_url, following, created_at, last_seen_at, applied_at, status_changed_at, needs_attention, attention_note, survey, survey_done_at, picture_url, editor_type, rate, bank_name, bank_account, profile_id, clickup_user_id, interview_url, interview_booked_at, interview_at, interview_done_at, interview_reminded_at, no_show_count, interview_nudges, interview_nudged_at, note, trial_brief, trial_due_at, trial_sent_at, trial_url, trial_submitted_at, offer_sent_at, offer_answer, offer_answered_at, docs_sent_at, docs_submitted_at, docs_verified_at, welcome_sent_at, clickup_joined_at, offer_scope, interview_join_url, offer_scope_path')
    .order('last_seen_at', { ascending: false }).limit(1000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ users: data, calendly: calendlyConfigured() });
}
