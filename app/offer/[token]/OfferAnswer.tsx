'use client';
import { useState } from 'react';

/** Accept / decline buttons under the offer letter (+ print / save as PDF). */
export default function OfferAnswer({ token, initial }: { token: string; initial: string }) {
  const [ans, setAns] = useState(initial); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  async function send(answer: 'accepted' | 'declined') {
    if (!confirm(answer === 'accepted' ? 'ยืนยันตอบรับข้อเสนอนี้?' : 'ยืนยันปฏิเสธข้อเสนอนี้?')) return;
    setBusy(true); setErr('');
    const r = await fetch(`/api/offer/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answer }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    if (r.ok) setAns(j.answer || answer); else setErr(j.error || 'ไม่สำเร็จ ลองใหม่อีกครั้ง');
  }
  const btn = (bg: string, fg: string) => ({ padding: '12px 22px', borderRadius: 10, border: bg === '#fff' ? '1px solid #D5D5E0' : 'none', background: bg, color: fg, fontWeight: 700, fontSize: 15, cursor: 'pointer' });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
      {ans === 'accepted' && <b style={{ color: '#12A150' }}>✓ ท่านตอบรับข้อเสนอแล้ว ทีมงานจะติดต่อท่านโดยตรงค่ะ</b>}
      {ans === 'declined' && <b style={{ color: '#6B6B85' }}>ท่านปฏิเสธข้อเสนอนี้แล้ว ขอบคุณที่แจ้งให้ทราบค่ะ</b>}
      {ans === 'closed' && <b style={{ color: '#6B6B85' }}>ข้อเสนอนี้ดำเนินการเรียบร้อยแล้ว</b>}
      {(ans === '' || ans === 'talk') && <>
        <span style={{ fontSize: 14 }}>กรุณาเลือกคำตอบของท่าน</span>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button disabled={busy} style={btn('#0D00FF', '#fff')} onClick={() => send('accepted')}>✓ ตอบรับข้อเสนอ</button>
          <button disabled={busy} style={btn('#fff', '#0E0E1A')} onClick={() => send('declined')}>ปฏิเสธ</button>
        </div></>}
      {err && <span style={{ color: '#E5484D', fontSize: 13 }}>{err}</span>}
      <button onClick={() => window.print()} style={{ background: 'none', border: 'none', color: '#0D00FF', fontWeight: 600, cursor: 'pointer', padding: 0 }}>พิมพ์ / บันทึกเป็น PDF</button>
    </div>
  );
}
