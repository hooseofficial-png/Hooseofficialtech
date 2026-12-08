import { NextResponse } from 'next/server';
import { sbAdmin } from '@/lib/supabase/server';
import { push, text, verifyOffer } from '@/lib/line';
import { logEvent } from '@/lib/recruit-server';

// The applicant answers the offer letter: accept / decline. The team is flagged and the applicant gets a LINE confirmation.
export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: { token: string } }) {
  const id = verifyOffer(params.token);
  if (!id) return NextResponse.json({ error: 'ลิงก์ไม่ถูกต้อง' }, { status: 403 });
  const { answer } = await req.json().catch(() => ({})) as { answer?: string };
  if (answer !== 'accepted' && answer !== 'declined') return NextResponse.json({ error: 'bad request' }, { status: 400 });
  const db = sbAdmin();
  const { data: u } = await db.from('line_users').select('full_name, display_name, status, offer_sent_at, offer_answer, rate').eq('line_user_id', id).maybeSingle();
  if (!u || u.status !== 'offer' || !u.offer_sent_at) return NextResponse.json({ error: 'ข้อเสนอนี้ไม่อยู่ในขั้นตอนปัจจุบันแล้ว' }, { status: 409 });
  if (u.offer_answer === 'accepted' || u.offer_answer === 'declined') return NextResponse.json({ ok: true, answer: u.offer_answer });
  const now = new Date().toISOString();
  const yes = answer === 'accepted';
  await db.from('line_users').update({ offer_answer: answer, offer_answered_at: now, needs_attention: true, attention_at: now,
    attention_note: yes ? 'ตอบรับข้อเสนอ (Official Letter) · ทีมติดต่อผู้สมัครโดยตรง' : 'รอแอดมินตอบ: ผู้สมัครปฏิเสธข้อเสนอ' }).eq('line_user_id', id);
  await logEvent(db, id, yes ? 'ตอบรับข้อเสนอ (Official Letter)' : 'ปฏิเสธข้อเสนอ (Official Letter)', u.rate ? `${u.rate} บาท/ชิ้น` : '', 'ผู้สมัคร', 'candidate');
  const name = u.full_name || u.display_name || '';
  const msg = yes ? `ขอบคุณคุณ${name} ที่ตอบรับข้อเสนอค่ะ ทีมงานจะติดต่อท่านโดยตรงเพื่อดำเนินการขั้นต่อไปค่ะ`
    : `ขอบคุณคุณ${name} ที่แจ้งให้ทราบค่ะ ทีมงานได้รับคำตอบแล้ว หากมีข้อสงสัยพิมพ์ในแชทนี้ได้เลยค่ะ`;
  try { await push(id, [text(msg)]); await db.from('line_messages').insert({ line_user_id: id, role: 'assistant', content: msg }); } catch { /* the answer is saved either way */ }
  return NextResponse.json({ ok: true, answer });
}
