import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { getSetting, setSetting } from '@/lib/settings';
import { push, type LineMessage } from '@/lib/line';
import { OFFER_QUICK, createLetter, offerMessage } from '@/lib/letter-pdf';
import { DEFAULT_LETTER, LETTER_KEY } from '@/lib/offer-letter';
import { logEvent, LINK_KEYS, calendlyConfigured, recruitLinks, syncCalendly } from '@/lib/recruit-server';

// Admin · recruiting journey settings: the links sent in the welcome step, Calendly status, and a manual Calendly sync.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const db = sbAdmin();
  return NextResponse.json({ links: await recruitLinks(db), calendly: calendlyConfigured(), letter: (await getSetting(db, LETTER_KEY)) || DEFAULT_LETTER, defaultLetter: DEFAULT_LETTER });
}

export async function POST(req: Request) {
  const db = sbAdmin();
  const cron = req.headers.get('x-cron-key'); const key = cron ? await getSetting(db, 'cron_key') : '';
  if (!(cron && key && cron === key) && !(await requireAdmin())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { links?: Record<string, string>; sync?: boolean; letter?: string; testLetter?: string; forUser?: string; sendOffer?: string };
  if (b.sendOffer) {
    // Real stage-4 send (used by a scheduled job): Official Letter PDF + message to the applicant.
    if (!/^U[0-9a-f]{32}$/.test(b.sendOffer)) return NextResponse.json({ error: 'bad id' }, { status: 400 });
    const { data: c } = await db.from('line_users').select('full_name, display_name, status, rate, offer_sent_at').eq('line_user_id', b.sendOffer).maybeSingle();
    if (!c || c.status !== 'offer') return NextResponse.json({ error: 'ผู้สมัครไม่ได้อยู่ขั้น 4 แล้ว' }, { status: 409 });
    if (!c.rate) return NextResponse.json({ error: 'ยังไม่มีเรทราคา' }, { status: 400 });
    if (c.offer_sent_at) return NextResponse.json({ ok: true, already: true });
    const letter = await createLetter(db, b.sendOffer);
    const body = offerMessage(c.full_name || c.display_name || '', letter.url);
    await push(b.sendOffer, [{ type: 'text', text: body, quickReply: OFFER_QUICK } as unknown as LineMessage]);
    const now = new Date().toISOString();
    await db.from('line_users').update({ offer_sent_at: now, offer_answer: null, offer_answered_at: null }).eq('line_user_id', b.sendOffer);
    await db.from('line_messages').insert({ line_user_id: b.sendOffer, role: 'assistant', content: `[แอดมิน] ${body}` });
    await logEvent(db, b.sendOffer, 'ส่ง Official Letter (PDF) · ตั้งเวลาส่ง', letter.no, 'ระบบ (ตั้งเวลา)');
    return NextResponse.json({ ok: true, url: letter.url });
  }
  if (b.testLetter && b.forUser) {
    // Preview an applicant's real letter (their name, type, rate, scope) — sent only to the admin's own LINE.
    if (!/^U[0-9a-f]{32}$/.test(b.testLetter) || !/^U[0-9a-f]{32}$/.test(b.forUser)) return NextResponse.json({ error: 'bad id' }, { status: 400 });
    const { data: c } = await db.from('line_users').select('full_name, display_name, rate').eq('line_user_id', b.forUser).maybeSingle();
    if (!c) return NextResponse.json({ error: 'not found' }, { status: 404 });
    const letter = await createLetter(db, b.forUser, { test: true, preview: true });
    // Exactly what the applicant will get.
    await push(b.testLetter, [{ type: 'text', text: offerMessage(c.full_name || c.display_name || '', letter.url), quickReply: OFFER_QUICK } as unknown as LineMessage]);
    return NextResponse.json({ ok: true, url: letter.url });
  }
  if (b.testLetter) {
    // Send a sample Official Letter to one LINE account (no stage change, answers not saved).
    if (!/^U[0-9a-f]{32}$/.test(b.testLetter)) return NextResponse.json({ error: 'bad id' }, { status: 400 });
    const { data: u } = await db.from('line_users').select('full_name, display_name').eq('line_user_id', b.testLetter).maybeSingle();
    if (!u) return NextResponse.json({ error: 'not found' }, { status: 404 });
    const name = u.full_name || u.display_name || '';
    const letter = await createLetter(db, b.testLetter, { test: true });
    await push(b.testLetter, [{ type: 'text', text: offerMessage(name, letter.url), quickReply: OFFER_QUICK } as unknown as LineMessage]);
    return NextResponse.json({ ok: true, url: letter.url });
  }
  if (b.sync) return NextResponse.json(await syncCalendly(db));
  if (typeof b.letter === 'string') {
    if (!b.letter.includes('{{ชื่อ}}') || !b.letter.includes('{{เรท}}')) return NextResponse.json({ error: 'ต้องมี {{ชื่อ}} และ {{เรท}} ในจดหมาย' }, { status: 400 });
    await setSetting(db, LETTER_KEY, b.letter.slice(0, 8000));
    return NextResponse.json({ ok: true });
  }
  for (const [k, key] of Object.entries(LINK_KEYS)) {
    const v = (b.links?.[k] ?? '').trim();
    if (v && !/^https:\/\/\S+$/.test(v)) return NextResponse.json({ error: 'ลิงก์ต้องขึ้นต้นด้วย https://' }, { status: 400 });
    if (b.links && k in b.links) await setSetting(db, key, v.slice(0, 500));
  }
  return NextResponse.json({ ok: true, links: await recruitLinks(db) });
}
