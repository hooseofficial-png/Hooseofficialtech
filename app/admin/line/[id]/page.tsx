'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import AdminShell from '@/components/admin/AdminShell';
import { toast } from '@/lib/ui';
import { JOURNEY, alerts, subStep, type RU } from '@/lib/recruit';
import { NOTIFY, ROLE_TH, STATUS_CHIP, STATUS_TH, SURVEY_Q, fmt } from '@/lib/admin-ui';
import { SURVEY_LABEL } from '@/lib/line-cards';

type U = Record<string, string | number | boolean | null | object> & { line_user_id: string; status: string; note: string; memory: string; needs_attention: boolean; attention_note: string; bot_paused?: boolean };
type M = { id: number; role: 'user' | 'assistant'; content: string; created_at: string };
const ACTIONS = ['applied', 'interview', 'onboarding', 'approved', 'rejected', 'active'];

export default function LineApplicant({ params }: { params: { id: string } }) {
  const [u, setU] = useState<U | null>(null); const [msgs, setMsgs] = useState<M[]>([]); const [events, setEvents] = useState<Ev[]>([]);
  const [denied, setDenied] = useState(false); const [missing, setMissing] = useState(false);
  const [note, setNote] = useState(''); const [memory, setMemory] = useState('');
  const [pick, setPick] = useState<string | null>(null); const [notify, setNotify] = useState(''); const [send, setSend] = useState(true);
  const [iv, setIv] = useState(''); const [msg, setMsg] = useState('');
  const [cuMembers, setCuMembers] = useState<{ id: number; username: string; email: string }[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const r = await fetch(`/api/admin/line/${params.id}`);
    if (r.status === 403 || r.status === 401) { setDenied(true); return; }
    if (r.status === 404) { setMissing(true); return; }
    const j = await r.json(); setU(j.user); setMsgs(j.messages); setEvents(j.events || []); setNote(j.user.note || ''); setMemory(j.user.memory || '');
    setIv(j.user.interview_url || (typeof window !== 'undefined' ? localStorage.getItem('hoose_iv') || '' : ''));
  }
  useEffect(() => { load(); }, [params.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const name = u ? String(u.full_name || u.display_name || '') : '';
  function choose(st: string) { setPick(st); setNotify(NOTIFY[st] ? NOTIFY[st](name, u?.role as string | null) : ''); setSend(true); }

  async function save(body: Record<string, unknown>, ok: string) {
    setBusy(true);
    const r = await fetch(`/api/admin/line/${params.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) { toast(j.error || 'บันทึกไม่สำเร็จ'); return; }
    toast(j.sendError ? 'เปลี่ยนสถานะแล้ว แต่ส่งข้อความ LINE ไม่สำเร็จ (โควตาหรือผู้ใช้บล็อก)' : ok);
    setPick(null); load();
  }

  if (denied) return <AdminShell title="รายละเอียด" denied>{null}</AdminShell>;
  if (missing) return <AdminShell title="รายละเอียด"><div className="empty">ไม่พบผู้ใช้นี้ · <Link href="/admin/line">กลับ</Link></div></AdminShell>;
  if (!u) return <AdminShell title="รายละเอียด"><div className="empty">กำลังโหลด…</div></AdminShell>;

  const field = (label: string, v: unknown, href?: string) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
      <span className="mut" style={{ fontSize: 12 }}>{label}</span>
      {v ? (href ? <a href={href} target="_blank" rel="noreferrer" className="ell" style={{ color: 'var(--blue)', fontWeight: 600 }}>{String(v)}</a> : <span className="ell">{String(v)}</span>) : <span className="mut">–</span>}
    </div>);

  return (
    <AdminShell title={name || 'รายละเอียด'} sub={<Link href="/admin/line" className="mut" style={{ fontSize: 13 }}>← รับสมัคร</Link>}>
      <section className="card id-card">
        {u.picture_url ? <img src={String(u.picture_url)} alt="" className="av lg" style={{ objectFit: 'cover' }} /> : <span className="av lg">{(name || '?')[0]}</span>}
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="id-name ell">{name || 'ไม่ทราบชื่อ'}</div>
          <div className="row w" style={{ gap: 8, marginTop: 6 }}>
            <span className={STATUS_CHIP[u.status] || 'chip'}>{STATUS_TH[u.status] || u.status}</span>
            {u.role && <span className="chip o">{ROLE_TH[String(u.role)]}</span>}
            {u.position && <span className="pos-tag">{String(u.position)}</span>}
            {!u.following && <span className="chip o">เลิกติดตาม OA แล้ว</span>}
          </div>
        </div>
      </section>

      {u.needs_attention && (
        <div className="notice" role="status"><span>{/^มีปัญหา/.test(u.attention_note) ? '' : 'รอทีมตอบ: '}{u.attention_note}</span>
          <button className="btn sm" disabled={busy} onClick={() => save({ resolve: true }, 'ปิดเรื่องแล้ว')}>ตอบแล้ว</button></div>
      )}
      <div className="notice" role="status" style={{ background: u.bot_paused ? '#EEF0FF' : undefined }}>
        <span>{u.bot_paused ? 'แอดมินคุยเองอยู่ · น้องฮูสหยุดตอบแชทนี้ (ข้อความใหม่ยังขึ้นที่หน้านี้)' : 'น้องฮูสตอบแชทนี้อัตโนมัติ'}</span>
        <button className={'btn sm' + (u.bot_paused ? ' p' : '')} disabled={busy} onClick={() => save({ bot_paused: !u.bot_paused }, u.bot_paused ? 'ให้น้องฮูสตอบต่อแล้ว' : 'หยุดน้องฮูสแล้ว · แอดมินคุยเองได้เลย')}>
          {u.bot_paused ? 'ให้น้องฮูสตอบต่อ' : 'แอดมินคุยเอง (หยุดน้องฮูส)'}</button></div>
      <section className="card">
        <h2>ใบสมัคร</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          {field('ชื่อ LINE', u.display_name)}
          {field('เบอร์โทร', u.phone, u.phone ? `tel:${u.phone}` : undefined)}
          {field('อีเมล', u.email, u.email ? `mailto:${u.email}` : undefined)}
          {field('ลิงก์ผลงาน', u.portfolio_url, u.portfolio_url ? String(u.portfolio_url) : undefined)}
          {Object.keys(SURVEY_Q).map(k => { const v = (u.survey as unknown as Record<string, string | string[]>)?.[k]; const l = SURVEY_LABEL[k];
            return <div key={k}>{field('แบบสอบถาม · ' + SURVEY_Q[k], Array.isArray(v) ? v.map(x => l[x] || x).join(', ') : v ? l[v] || v : '')}</div>; })}
          {u.interview_url && field('ลิงก์สัมภาษณ์', u.interview_url, String(u.interview_url))}
          {field('ส่งใบสมัคร', u.applied_at ? fmt(String(u.applied_at)) : '')}
          {field('ยินยอม PDPA', u.consent_at ? fmt(String(u.consent_at)) : '')}
          {field('เพิ่ม OA เมื่อ', fmt(String(u.created_at)))}
          {field('เปลี่ยนสถานะล่าสุด', u.status_changed_at ? fmt(String(u.status_changed_at)) : '')}
        </div>
      </section>

      <Journey u={u as unknown as RU} events={events} />

      {u.role === 'editor' && <FormAnswers id={params.id} email={String(u.email || '')} onAttach={load} />}

      <section className="card">
        <h2>เปลี่ยนสถานะ</h2>
        <div className="row w" style={{ gap: 8 }}>
          {ACTIONS.map(st => <button key={st} className={'btn sm' + (pick === st ? ' p' : '')} disabled={busy || u.status === st} onClick={() => choose(st)}>{STATUS_TH[st]}</button>)}
          <button className="btn sm ghost" disabled={busy || u.status === 'blocked'} onClick={() => choose('blocked')}>บล็อก</button>
        </div>
        {pick && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {NOTIFY[pick] && <>
              {pick === 'interview' && <label className="f">ลิงก์นัดคุย (เว้นว่าง = Calendly ของ HOOSE)<input className="in-t" placeholder="https://" value={iv} onChange={e => setIv(e.target.value)} /></label>}
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={send} onChange={e => setSend(e.target.checked)} />ส่งการ์ดแจ้งทาง LINE (นับโควตา push 1 ข้อความ)</label>
              {send && <textarea className="in-t" style={{ height: 96, padding: 10 }} value={notify} onChange={e => setNotify(e.target.value)} />}
            </>}
            <div className="row" style={{ gap: 8 }}>
              <button className="btn p sm" disabled={busy} onClick={() => { if (pick === 'interview') { try { localStorage.setItem('hoose_iv', iv); } catch { /* ignore */ } } save({ status: pick, notify: send && NOTIFY[pick] ? notify : '', ...(pick === 'interview' ? { interview_url: iv } : {}) }, `เปลี่ยนเป็น “${STATUS_TH[pick]}” แล้ว`); }}>ยืนยัน: {STATUS_TH[pick]}</button>
              <button className="btn sm ghost" onClick={() => setPick(null)}>ยกเลิก</button>
            </div>
          </div>
        )}
      </section>

      {u.role === 'editor' && (
        <section className="card">
          <h2>บัญชี ClickUp ✂️</h2>
          <span className="mut" style={{ fontSize: 12 }}>ใช้ assign งานอัตโนมัติเมื่อกดรับงานใน LINE และส่งแจ้งเตือนกำหนดส่ง · ระบบจับคู่จากอีเมลให้เองถ้าตรงกัน</span>
          {cuMembers === null
            ? <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => fetch('/api/admin/clickup-members').then(r => r.json()).then(j => setCuMembers(j.members || []))}>{u.clickup_user_id ? 'เปลี่ยนบัญชี ClickUp' : 'เลือกบัญชี ClickUp'}</button>
            : <select className="in-t" style={{ maxWidth: 360 }} value={String(u.clickup_user_id || '')} onChange={e => save({ clickup_user_id: e.target.value ? Number(e.target.value) : null }, 'ผูกบัญชี ClickUp แล้ว')}>
                <option value="">— ยังไม่ผูก —</option>
                {cuMembers.map(m => <option key={m.id} value={m.id}>{m.username} · {m.email}</option>)}
              </select>}
          {u.clickup_user_id ? <span style={{ fontSize: 13 }}>ผูกแล้ว (ID {String(u.clickup_user_id)})</span> : <span className="mut" style={{ fontSize: 13 }}>ยังไม่ผูก · ถ้าไม่มีในรายการ ให้เชิญเป็น Guest ใน ClickUp ก่อน</span>}
        </section>)}

      <section className="card">
        <h2>ตอบแชท 💬</h2>
        <span className="mut" style={{ fontSize: 12 }}>ส่งข้อความจากทีม HOOSE ถึงคนนี้ทาง LINE (นับโควตา push 1 ข้อความ) · ขึ้นในประวัติแชทด้านล่าง</span>
        <textarea className="in-t" style={{ height: 80, padding: 10 }} value={msg} onChange={e => setMsg(e.target.value)} placeholder="พิมพ์ข้อความ…" />
        <div className="row" style={{ gap: 8 }}>
          <button className="btn p sm" disabled={busy || !msg.trim()} onClick={async () => { await save({ notify: msg, ...(u.needs_attention ? { resolve: true } : {}) }, 'ส่งแล้ว'); setMsg(''); }}>ส่งทาง LINE</button>
          {u.needs_attention && <span className="mut" style={{ fontSize: 12 }}>ส่งแล้วจะปิดเรื่อง “รอทีมตอบ” ให้อัตโนมัติ</span>}
        </div>
      </section>

      <section className="card">
        <h2>โน้ตภายใน</h2>
        <span className="mut" style={{ fontSize: 12 }}>เห็นเฉพาะแอดมิน ผู้สมัครไม่เห็น</span>
        <textarea className="in-t" style={{ height: 80, padding: 10 }} value={note} onChange={e => setNote(e.target.value)} />
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={busy || note === (u.note || '')} onClick={() => save({ note }, 'บันทึกโน้ตแล้ว')}>บันทึกโน้ต</button>
      </section>

      <section className="card">
        <h2>สิ่งที่ผู้ช่วยจำไว้</h2>
        <span className="mut" style={{ fontSize: 12 }}>ผู้ช่วยจดเองระหว่างคุย (1 บรรทัดต่อ 1 เรื่อง) แก้หรือลบได้</span>
        <textarea className="in-t" style={{ height: 90, padding: 10 }} value={memory} onChange={e => setMemory(e.target.value)} />
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={busy || memory === (u.memory || '')} onClick={() => save({ memory }, 'บันทึกแล้ว')}>บันทึก</button>
      </section>

      <section className="card">
        <h2>ประวัติแชท ({msgs.length})</h2>
        {msgs.length === 0 ? <div className="empty">ยังไม่มีข้อความ</div> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 520, overflowY: 'auto' }}>
            {msgs.map(m => (
              <div key={m.id} style={{ alignSelf: m.role === 'user' ? 'flex-start' : 'flex-end', maxWidth: '80%' }}>
                <div style={{ background: m.role === 'user' ? 'var(--soft)' : 'var(--blue)', color: m.role === 'user' ? 'var(--ink)' : '#fff', padding: '8px 12px', borderRadius: 12, fontSize: 14, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.content}</div>
                <div className="mut" style={{ fontSize: 11, marginTop: 2, textAlign: m.role === 'user' ? 'left' : 'right' }}>{m.role === 'user' ? 'ผู้ใช้' : 'HOOSE'} · {fmt(m.created_at)}</div>
              </div>))}
          </div>
        )}
      </section>
    </AdminShell>
  );
}

type FRow = { ts: number; name: string; email: string; portfolio: string; answers: { q: string; a: string }[]; matched: { id: string; name: string } | null };
/** This editor's Google Form answers (from the responses sheet), or pick their response if it wasn't matched. */
function FormAnswers({ id, email, onAttach }: { id: string; email: string; onAttach: () => void }) {
  const [d, setD] = useState<{ ok: boolean; configured: boolean; error: string; rows: FRow[] } | null>(null);
  const [sel, setSel] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { fetch('/api/admin/gform').then(r => r.json()).then(setD); }, [email]);
  if (!d) return null;
  const row = email ? d.rows.find(r => r.email === email.toLowerCase()) : undefined;
  const free = d.rows.filter(r => !r.matched);
  async function attach() {
    setBusy(true);
    const r = await fetch(`/api/admin/line/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form_ts: Number(sel) }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    toast(r.ok ? 'ผูกใบสมัครแล้ว' : (j.error || 'ไม่สำเร็จ')); if (r.ok) onAttach();
  }
  return (
    <section className="card">
      <h2>คำตอบใน Google Form</h2>
      {!d.ok ? <span className="mut">{d.configured ? `อ่านชีตไม่ได้: ${d.error}` : 'ยังไม่ได้เชื่อม Google Sheets · ตั้งค่าที่หน้า รับสมัคร → Pipeline'}</span>
        : row ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            {row.answers.map((x, i) => (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span className="mut" style={{ fontSize: 12 }}>{x.q}</span>
                {/^https?:\/\//.test(x.a) ? <a href={x.a.split(/[\s,]+/)[0]} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)', fontWeight: 600, wordBreak: 'break-all' }}>{x.a}</a> : <span style={{ whiteSpace: 'pre-wrap' }}>{x.a}</span>}
              </div>))}
          </div>
        : <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="mut">ยังไม่ได้ยืนยันอีเมลใน LINE · ถ้ารู้ว่าเป็นใบสมัครไหน เลือกผูกเองได้ (ตรวจชื่อและอีเมลให้ตรงก่อน)</span>
            <div className="row" style={{ gap: 6 }}>
              <select className="in-t" value={sel} onChange={e => setSel(e.target.value)} aria-label="เลือกใบสมัคร">
                <option value="">— เลือกใบสมัคร —</option>
                {free.map(r => <option key={r.ts} value={r.ts}>{(r.name || r.email || 'ไม่ทราบชื่อ') + ' · ' + fmt(new Date(r.ts).toISOString())}</option>)}
              </select>
              <button className="btn p sm" disabled={!sel || busy} onClick={attach}>ใช้ใบสมัครนี้</button>
            </div>
          </div>}
    </section>
  );
}

type Ev = { id: number; kind: string; label: string; detail: string; actor: string; created_at: string };
/** Journey progress (1-7), what's overdue, and the timeline of every step (team, applicant, system). */
function Journey({ u, events }: { u: RU; events: Ev[] }) {
  const at = JOURNEY.findIndex(j => j.key === u.status);
  const a = alerts(u);
  const color: Record<string, string> = { stage: 'var(--blue)', candidate: '#12A150', system: '#8A8AA3', action: 'var(--ink)' };
  return (
    <section className="card" style={{ gap: 10 }}>
      <h2>เส้นทางผู้สมัคร (Employee Journey)</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
        {JOURNEY.map((j, i) => (
          <div key={j.key} title={j.hint} style={{ textAlign: 'center', fontSize: 11 }}>
            <div style={{ height: 6, borderRadius: 6, background: u.status === 'rejected' ? '#E5E5EF' : i < at ? 'var(--blue)' : i === at ? 'var(--blue)' : '#E5E5EF', opacity: i === at ? 1 : i < at ? .45 : 1 }} />
            <span style={{ fontWeight: i === at ? 700 : 400, color: i === at ? 'var(--blue)' : undefined }}>{j.no}. {j.title}</span>
          </div>))}
      </div>
      {at >= 0 && <span className="chip" style={{ alignSelf: 'flex-start' }}>ตอนนี้: {subStep(u)}</span>}
      {a.map(x => <span key={x.text} style={{ fontSize: 13, fontWeight: 600, color: x.level === 'red' ? '#E5484D' : '#B7791F' }}>⚠ {x.text}</span>)}
      {events.length > 0 ? <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 6, borderLeft: '2px solid #E5E5EF', paddingLeft: 12 }}>
        {events.map(e => (
          <li key={e.id} style={{ fontSize: 13 }}>
            <b style={{ color: color[e.kind] || 'var(--ink)' }}>{e.label}</b>
            {e.detail && <span className="mut"> · {e.detail.slice(0, 160)}</span>}
            <div className="mut" style={{ fontSize: 11 }}>{fmt(e.created_at)} · {e.actor}</div>
          </li>))}
      </ol> : <span className="mut" style={{ fontSize: 12 }}>ไทม์ไลน์เริ่มบันทึกตั้งแต่ระบบใหม่ (7 ธ.ค.) · ขั้นก่อนหน้านี้ดูได้จากแชทด้านล่าง</span>}
    </section>);
}
