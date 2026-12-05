import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { getSetting } from '@/lib/settings';

// Diagnostics for the LINE OA + assistant (x-cron-key = app_settings.cron_key). Never returns secrets.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function j(url: string, init: RequestInit = {}) {
  try {
    const r = await fetch(url, init);
    const t = await r.text();
    let body: unknown = t.slice(0, 400);
    try { body = JSON.parse(t); } catch { /* text */ }
    return { status: r.status, body };
  } catch (e) { return { status: 0, body: (e as Error).message }; }
}

export async function GET(req: Request) {
  const key = await getSetting(sbAdmin(), 'cron_key');
  if (!key || req.headers.get('x-cron-key') !== key) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const H = { Authorization: 'Bearer ' + (process.env.LINE_CHANNEL_ACCESS_TOKEN || '') };
  const [info, quota, used, webhook] = await Promise.all([
    j('https://api.line.me/v2/bot/info', { headers: H }),
    j('https://api.line.me/v2/bot/message/quota', { headers: H }),
    j('https://api.line.me/v2/bot/message/quota/consumption', { headers: H }),
    j('https://api.line.me/v2/bot/channel/webhook/endpoint', { headers: H })
  ]);
  const who = new URL(req.url).searchParams.get('user');
  const profile = who && /^U[0-9a-f]{32}$/.test(who) ? await j('https://api.line.me/v2/bot/profile/' + who, { headers: H }) : null;
  const model = process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
  const ai = await j('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY || '', 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: 'user', content: 'ping' }] })
  });
  return NextResponse.json({
    env: { line_secret: !!process.env.LINE_CHANNEL_SECRET, line_token: !!process.env.LINE_CHANNEL_ACCESS_TOKEN, anthropic_key: !!process.env.ANTHROPIC_API_KEY, model, liff: !!(process.env.NEXT_PUBLIC_LIFF_ID || process.env.NEXT_LIFF_ID) },
    user: profile ? { status: profile.status, following: profile.status === 200, name: (profile.body as { displayName?: string })?.displayName } : null,
    line: { info: { status: info.status, name: (info.body as { displayName?: string })?.displayName }, quota, used, webhook },
    ai: { status: ai.status, error: ai.status === 200 ? null : ai.body }
  });
}
