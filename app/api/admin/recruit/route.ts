import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin';
import { getSetting, setSetting } from '@/lib/settings';
import { push, text } from '@/lib/line';
import { createLetter } from '@/lib/letter-pdf';
import { DEFAULT_LETTER, LETTER_KEY } from '@/lib/offer-letter';
import { LINK_KEYS, calendlyConfigured, recruitLinks, syncCalendly } from '@/lib/recruit-server';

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
  const b = await req.json().catch(() => ({})) as { links?: Record<string, string>; sync?: boolean; letter?: string; testLetter?: string; forUser?: string };
  if (b.testLetter && b.forUser) {
    // Preview an applicant's real letter (their name, type, rate, scope) — sent only to the admin's own LINE.
    if (!/^U[0-9a-f]{32}$/.test(b.testLetter) || !/^U[0-9a-f]{32}$/.test(b.forUser)) return NextResponse.json({ error: 'bad id' }, { status: 400 });
    const { data: c } = await db.from('line_users').select('full_name, display_name, rate').eq('line_user_id', b.forUser).maybeSingle();
    if (!c) return NextResponse.json({ error: 'not found' }, { status: 404 });
    const letter = await createLetter(db, b.forUser, { test: true, preview: true });
    const body = [`[ตัวอย่างก่อนส่งจริง] Official Letter ของคุณ${c.full_name || c.display_name} · เรท ${c.rate ? c.rate.toLocaleString('th-TH') + ' บาท/ชิ้น' : '–'}`,
      `📄 หนังสือข้อเสนอการร่วมงาน HOOSE (PDF)\n${letter.url}`,
      'ยังไม่ได้ส่งถึงผู้สมัคร · ส่งจริงได้ที่แถวขั้น 4 ในหน้า Pipeline'].join('\n\n');
    await push(b.testLetter, [text(body)]);
    return NextResponse.json({ ok: true, url: letter.url });
  }
  if (b.testLetter) {
    // Send a sample Official Letter to one LINE account (no stage change, answers not saved).
    if (!/^U[0-9a-f]{32}$/.test(b.testLetter)) return NextResponse.json({ error: 'bad id' }, { status: 400 });
    const { data: u } = await db.from('line_users').select('full_name, display_name').eq('line_user_id', b.testLetter).maybeSingle();
    if (!u) return NextResponse.json({ error: 'not found' }, { status: 404 });
    const name = u.full_name || u.display_name || '';
    const letter = await createLetter(db, b.testLetter, { test: true });
    const body = [`[ทดสอบ] ขอแสดงความยินดีด้วยค่ะคุณ${name} 🎉 ทีม HOOSE ขอส่งหนังสือแจ้งผลการคัดเลือกและข้อเสนอการร่วมงานให้ท่านพิจารณาค่ะ`,
      `📄 หนังสือข้อเสนอการร่วมงาน HOOSE (PDF)\n${letter.url}`,
      'กรุณาตอบกลับในแชทนี้ว่า "ตกลง" หรือ "ปฏิเสธ" ค่ะ'].join('\n\n');
    await push(b.testLetter, [{ type: 'text', text: body, quickReply: { items: [
      { type: 'action', action: { type: 'message', label: 'ตกลง', text: 'ตกลง' } },
      { type: 'action', action: { type: 'message', label: 'ปฏิเสธ', text: 'ปฏิเสธ' } }] } }]);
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
