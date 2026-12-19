'use client';
import Link from 'next/link';
import { Fragment, useEffect, useMemo, useState } from 'react';
import AdminShell from '@/components/admin/AdminShell';
import { NOTIFY, ROLE_TH, STATUS_TH, STATUS_CHIP, fmt } from '@/lib/admin-ui';
import { toast } from '@/lib/ui';
import CrewDirectory from '@/components/admin/CrewDirectory';
import { fillLetter } from '@/lib/offer-letter';
import { JOURNEY, alerts, interviewOrder, subStep, teamTurn, thTime } from '@/lib/recruit';

// Stage 4 work types: the short description shows in the dropdown and is the letter's default work scope.
const OFFER_TYPES: Record<string, { label: string; scope: string }> = {
  general: { label: 'ทั่วไป · คลิปสั้น 15–60 วิ, 4 คลิป/สัปดาห์', scope: 'ตัดคลิปสั้น 15–60 วินาที สัปดาห์ละ 4 คลิป ส่งงานภายใน 48 ชั่วโมงหลังได้รับฟุตเทจ แก้ไขได้ 2 ครั้ง' },
  motion: { label: 'Motion Graphic · ตัดต่อ + กราฟิก, ส่งใน 72 ชม.', scope: 'ตัดต่อพร้อม Motion Graphic ตามบรีฟ ส่งงานภายใน 72 ชั่วโมงหลังได้รับบรีฟ แก้ไขได้ 2 ครั้ง' },
};
type U = { line_user_id: string; display_name: string; full_name: string; phone: string; email: string; role: string | null; status: string; position: string; portfolio_url: string; following: boolean; last_seen_at: string; applied_at: string | null; created_at: string; status_changed_at: string | null; needs_attention: boolean; attention_note: string; survey: Record<string, string | string[]>; survey_done_at: string | null; picture_url: string; editor_type: 'general' | 'motion' | null; rate: number | null; bank_name: string | null; bank_account: string | null; note?: string | null;
  profile_id: string | null; clickup_user_id: number | null; interview_booked_at: string | null; interview_at: string | null; interview_done_at: string | null; interview_reminded_at: string | null; no_show_count: number;
  trial_brief: string | null; trial_due_at: string | null; trial_sent_at: string | null; trial_url: string | null; trial_submitted_at: string | null;
  offer_sent_at: string | null; offer_answer: string | null; offer_answered_at: string | null; docs_sent_at: string | null; docs_submitted_at: string | null; docs_verified_at: string | null; welcome_sent_at: string | null; clickup_joined_at: string | null; offer_scope: string | null; interview_join_url: string | null; offer_scope_path: string | null };
const ED_TYPE: Record<string, { label: string; min: number; max: number }> = { general: { label: 'ทั่วไป', min: 300, max: 500 }, motion: { label: 'After Effects Motion', min: 800, max: 1500 } };
const isProblem = (u: { needs_attention: boolean; attention_note: string }) => u.needs_attention && /^มีปัญหา/.test(u.attention_note || '');
const CONFIRM_TEXT = (name: string) => `ได้รับใบสมัครของคุณ${name} เรียบร้อยแล้วค่ะ 🙏 กรุณารอการยืนยันจากทีม HOOSE ภายใน 1-3 วัน ในแชทนี้นะคะ ขอบคุณค่า`;
async function savePerson(id: string, body: Record<string, unknown>) {
  const r = await fetch(`/api/admin/line/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) toast(j.error || 'บันทึกไม่สำเร็จ'); return r.ok;
}

const FUNNEL = ['new', 'applying', 'applied', 'interview', 'trial', 'offer', 'onboarding', 'approved', 'active'];

export default function LineAdmin() {
  const [users, setUsers] = useState<U[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [mode, setMode] = useState<'overview' | 'review' | 'team' | 'crew' | 'all'>('review');
  const [role, setRole] = useState('all'); const [status, setStatus] = useState('all'); const [q, setQ] = useState('');
  const load = () => fetch('/api/admin/line').then(async r => {
    if (r.status === 403 || r.status === 401) { setDenied(true); return; }
    setUsers((await r.json()).users || []);
  });
  useEffect(() => {
    load();
    const f = new URLSearchParams(window.location.search).get('f');
    if (f === 'attention') { setMode('all'); setStatus('attention'); }
    if (new URLSearchParams(window.location.search).get('tab') === 'crew') setMode('crew');
  }, []);
  const byRole = useMemo(() => (users || []).filter(u => role === 'all' || (role === 'none' ? !u.role : u.role === role)), [users, role]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return byRole.filter(u => (status === 'all' || u.status === status || (status === 'attention' && u.needs_attention) || (status === 'problem' && isProblem(u))) &&
      (!s || [u.full_name, u.display_name, u.phone, u.email, u.position].some(x => (x || '').toLowerCase().includes(s))));
  }, [byRole, status, q]);
  const count = (st: string) => byRole.filter(u => u.status === st).length;

  return (
    <AdminShell title="รับสมัคร · LINE OA" denied={denied} sub={<span className="mut" style={{ fontSize: 13 }}>{users ? `${users.length} คนใน LINE OA` : ''}</span>}>
      <div className="seg" role="tablist" style={{ alignSelf: 'flex-start' }}>
        <button className={mode === 'review' ? 'on' : ''} onClick={() => setMode('review')}>Pipeline ({(users || []).filter(u => ['applied', 'interview', 'trial', 'offer', 'onboarding', 'approved'].includes(u.status)).length})</button>
        <button className={mode === 'overview' ? 'on' : ''} onClick={() => setMode('overview')}>สรุปรับสมัคร</button>
        <button className={mode === 'team' ? 'on' : ''} onClick={() => setMode('team')}>ทีมงานตัดต่อ</button>
        <button className={mode === 'crew' ? 'on' : ''} onClick={() => setMode('crew')}>ทีมงานโปรดักชั่น</button>
        <button className={mode === 'all' ? 'on' : ''} onClick={() => setMode('all')}>ทั้งหมด</button>
      </div>
      {mode === 'overview' ? <Overview users={users} go={(m, st) => { setMode(m); if (st) setStatus(st); }} />
      : mode === 'team' ? <Team users={users} />
      : mode === 'crew' ? <CrewDirectory />
      : mode === 'review' ? <Review users={users} reload={load} /> : <>
      <div className="seg" role="group" aria-label="บทบาท" style={{ alignSelf: 'flex-start' }}>
        {[['all', 'ทั้งหมด'], ['editor', 'นักตัดต่อ'], ['crew', 'ทีมโปรดักชัน'], ['manager', 'PM / Producer'], ['none', 'ยังไม่เลือก']].map(([k, l]) =>
          <button key={k} className={role === k ? 'on' : ''} onClick={() => setRole(k)}>{l}</button>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
        {FUNNEL.map(st => (
          <button key={st} className="card" onClick={() => setStatus(status === st ? 'all' : st)}
            style={{ padding: 14, gap: 4, cursor: 'pointer', textAlign: 'left', borderColor: status === st ? 'var(--blue)' : undefined }}>
            <span className="mut" style={{ fontSize: 12 }}>{STATUS_TH[st]}</span>
            <b style={{ fontSize: 24, color: status === st ? 'var(--blue)' : 'var(--ink)' }}>{users ? count(st) : '–'}</b>
          </button>
        ))}
      </div>
      <div className="row w" style={{ gap: 8 }}>
        <input className="in-t" style={{ maxWidth: 320 }} placeholder="ค้นหา ชื่อ เบอร์ อีเมล ตำแหน่ง" value={q} onChange={e => setQ(e.target.value)} />
        <button className={'btn sm' + (status === 'attention' ? ' p' : '')} onClick={() => setStatus(status === 'attention' ? 'all' : 'attention')}>รอแอดมินตอบ ({byRole.filter(u => u.needs_attention).length})</button>
        <button className={'btn sm' + (status === 'problem' ? ' p' : '')} onClick={() => setStatus(status === 'problem' ? 'all' : 'problem')}>มีปัญหา ({byRole.filter(isProblem).length})</button>
        <select className="in-t" style={{ maxWidth: 180 }} value={status} onChange={e => setStatus(e.target.value)} aria-label="สถานะ">
          <option value="all">ทุกสถานะ</option>
          {Object.keys(STATUS_TH).map(s => <option key={s} value={s}>{STATUS_TH[s]}</option>)}
        </select>
      </div>
      <section className="card" style={{ padding: 0 }}>
        {!users ? <div className="empty" style={{ margin: 16 }}>กำลังโหลด…</div> : rows.length === 0 ? <div className="empty" style={{ margin: 16 }}>ไม่มีรายชื่อตามตัวกรองนี้</div> : (
          <div className="tblw"><table className="tbl">
            <thead><tr><th>ชื่อ</th><th>บทบาท</th><th>ตำแหน่ง</th><th>สถานะ</th><th>ติดต่อ</th><th>ล่าสุด</th></tr></thead>
            <tbody>{rows.map(u => (
              <tr key={u.line_user_id}>
                <td><Link href={`/admin/line/${u.line_user_id}`} style={{ fontWeight: 600, color: 'var(--blue)' }}>{u.full_name || u.display_name || 'ไม่ทราบชื่อ'}</Link>
                  {u.full_name && u.display_name && u.full_name !== u.display_name && <div className="mut" style={{ fontSize: 12 }}>LINE: {u.display_name}</div>}
                  {!u.following && <div className="mut" style={{ fontSize: 12 }}>เลิกติดตามแล้ว</div>}
                  {u.needs_attention && <div style={{ fontSize: 12, color: 'var(--blue)', fontWeight: 600 }} className="ell">● {u.attention_note}</div>}</td>
                <td>{u.role ? ROLE_TH[u.role] : <span className="mut">–</span>}</td>
                <td>{u.position || <span className="mut">–</span>}</td>
                <td><span className={STATUS_CHIP[u.status] || 'chip'}>{STATUS_TH[u.status] || u.status}</span></td>
                <td style={{ fontSize: 12 }}>{u.phone || ''}{u.phone && u.email ? <br /> : null}{u.email || ''}{!u.phone && !u.email && <span className="mut">–</span>}</td>
                <td className="mut" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmt(u.last_seen_at)}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </section>
      </>}
    </AdminShell>
  );
}

/** Recruiting journey: 7 stages, each card shows the sub-step, what's overdue, and the one human action that moves it on. */
function Review({ users, reload }: { users: U[] | null; reload: () => void }) {
  const [busy, setBusy] = useState(''); const [over, setOver] = useState(''); const [panel, setPanel] = useState('');
  // Google Form applications not finished in LINE yet (no "เสร็จสิ้น", or not linked to a LINE person).
  const [formAll, setFormRowsNew] = useState<FRow[]>([]);
  const formRowsNew = formAll.filter(r => !r.lost);
  const lostRows = formAll.filter(r => r.lost && !r.matched);
  useEffect(() => { fetch('/api/admin/gform').then(r => r.json()).then(j => setFormRowsNew((j.rows || []).filter((r: FRow) =>
    Date.now() - r.ts < 14 * DAY && (!r.matched || ['new', 'applying'].includes(r.matched.status))))).catch(() => {}); }, [users]);
  /** One human action: move stage and/or a sub-step, optionally with the LINE card. */
  async function act(u: U, body: Record<string, unknown>, label: string, ask?: string) {
    if (ask && !confirm(ask)) return;
    setBusy(u.line_user_id);
    const r = await fetch(`/api/admin/line/${u.line_user_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); setBusy('');
    toast(!r.ok ? (j.error || 'ไม่สำเร็จ') : j.sendError ? `${label} แล้ว แต่ส่ง LINE ไม่สำเร็จ` : body.delay_hours ? `${label} · จะส่งใน LINE อีก ${body.delay_hours} ชม.` : body.notify ? `${label} · ส่งใน LINE แล้ว` : `${label} แล้ว`);
    if (r.ok) reload();
  }
  const nm = (u: U) => u.full_name || u.display_name || 'ผู้สมัคร';
  const move = (u: U, status: string, label: string, extra: Record<string, unknown> = {}, ask?: string) =>
    act(u, { status, notify: NOTIFY[status](nm(u), u.role), ...extra }, label, ask);
  /** "ยืนยันผลงาน": attach this Google Form response to a LINE person, move to ตรวจผลงาน and tell them in LINE. */
  async function confirmForm(r: FRow) {
    const id = r.matched?.id || suggest(r);
    if (!id) return;
    const p = (users || []).find(x => x.line_user_id === id);
    const name = p?.full_name || r.name || p?.display_name || '';
    if (!confirm(`ยืนยันใบสมัครนี้เป็นของ ${name || 'ผู้สมัคร'} และแจ้งในแชท LINE?`)) return;
    setBusy(id);
    const res = await fetch(`/api/admin/line/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ form_ts: r.ts, form_keep: true, status: 'applied', resolve: true, notify: CONFIRM_TEXT(name) }) });
    const j = await res.json().catch(() => ({})); setBusy('');
    toast(!res.ok ? (j.error || 'ไม่สำเร็จ') : j.sendError ? 'ยืนยันแล้ว แต่ส่ง LINE ไม่สำเร็จ' : `ยืนยันผลงานของ ${name} แล้ว · แจ้งใน LINE แล้ว`);
    reload();
  }
  /** "Follow up" on a form with no LINE chat: e-mail them now and move the card to "Lead เสีย". */
  async function followUp(r: FRow) {
    setBusy('f' + r.ts);
    const res = await fetch('/api/admin/gform', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ followup: r.ts }) });
    const j = await res.json().catch(() => ({})); setBusy('');
    if (!res.ok) { toast(j.error || 'ไม่สำเร็จ'); return; }
    toast(j.mailed ? `ส่งอีเมล Follow up ถึง ${r.name || r.email} แล้ว · ย้ายไป Lead เสีย` : `ย้ายไป Lead เสีย · ส่งอีเมลไม่ได้ (${j.mailError})`);
    setFormRowsNew(x => x.map(y => y.ts === r.ts ? { ...y, lost: true, mailed: (y.mailed || 0) + (j.mailed ? 1 : 0) } : y));
  }
  /** "ปฏิเสธ" on a Google Form card: reject the LINE person (if known, with the LINE message) and hide the response. */
  async function rejectForm(r: FRow) {
    const id = r.matched?.id || suggest(r);
    const p = id ? (users || []).find(x => x.line_user_id === id) : undefined;
    const name = p?.full_name || r.name || p?.display_name || 'ผู้สมัคร';
    if (!confirm(id ? `ปฏิเสธใบสมัครของ ${name} และแจ้งทาง LINE?` : `ปฏิเสธใบสมัครของ ${name}? (ไม่พบแชท LINE จึงจะซ่อนการ์ดนี้อย่างเดียว)`)) return;
    setBusy('f' + r.ts);
    let ok = true; let sendErr = '';
    if (id) {
      const res = await fetch(`/api/admin/line/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ form_ts: r.ts, form_keep: true, status: 'rejected', resolve: true, notify: NOTIFY.rejected(name, 'editor') }) });
      const j = await res.json().catch(() => ({})); ok = res.ok; sendErr = j.sendError || (res.ok ? '' : j.error || 'ไม่สำเร็จ');
    }
    if (ok) await fetch('/api/admin/gform', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dismiss: r.ts }) });
    setBusy('');
    toast(!ok ? sendErr : sendErr ? 'ปฏิเสธแล้ว แต่ส่ง LINE ไม่สำเร็จ' : id ? `ปฏิเสธ ${name} · แจ้งใน LINE แล้ว` : `ปฏิเสธ ${name} แล้ว`);
    if (ok) setFormRowsNew(x => x.filter(y => y.ts !== r.ts));
    reload();
  }
  if (!users) return <div className="empty">กำลังโหลด…</div>;
  const candidates = users.filter(u => u.role === 'editor' && ['new', 'applying'].includes(u.status));
  // Suggest the LINE chat with the same phone or (unique) full name as the form.
  const nk = (x: string) => (x || '').toLowerCase().replace(/^\s*(นางสาว|นาง|นาย|น\.ส\.|คุณ|mr\.?|mrs\.?|ms\.?|miss)\s*/i, '').replace(/[\s.]/g, '');
  const dg = (x: string) => (x || '').replace(/\D/g, '').replace(/^66/, '0');
  const suggest = (r: FRow) => {
    const byPhone = dg(r.phone).length >= 9 ? candidates.filter(c => dg(c.phone) === dg(r.phone)) : [];
    if (byPhone.length === 1) return byPhone[0].line_user_id;
    const byName = nk(r.name).length >= 4 ? candidates.filter(c => nk(c.full_name) === nk(r.name)) : [];
    return byName.length === 1 ? byName[0].line_user_id : '';
  };
  const inJourney = users.filter(u => (u.role === 'editor' || u.role === 'crew') && JOURNEY.some(j => j.key === u.status));
  /** Drag & drop: forward = that stage's normal step (with its LINE message) · backward = move only, no message. */
  function dropTo(u: U, to: string) {
    if (u.status === to) return;
    const from = JOURNEY.findIndex(j => j.key === u.status), dest = JOURNEY.findIndex(j => j.key === to);
    const title = JOURNEY[dest].title, name = nm(u);
    if (dest < from || from < 0) {
      if (confirm(`ย้าย ${name} กลับไป "${title}"? (ไม่ส่งข้อความ LINE)`)) act(u, { status: to, step: 'move' }, `ย้ายไป ${title}`);
      return;
    }
    if (to === 'trial') {
      const brief = prompt(`โจทย์ผลงานทดลองสำหรับ ${name} (บรีฟ + ลิงก์ฟุตเทจ) · กำหนดส่ง 3 วัน`, u.trial_brief || '');
      if (!brief?.trim()) return;
      act(u, { status: 'trial', trial_brief: brief, trial_due_at: new Date(Date.now() + 3 * DAY).toISOString(), notify: NOTIFY.trial(name, u.role) }, 'ส่งผลงานทดลอง');
      return;
    }
    move(u, to, `ย้ายไป ${title}`, {}, `ย้าย ${name} ไป "${title}" และส่งข้อความใน LINE?`);
  }
  const trash = users.filter(u => (u.role === 'editor' || u.role === 'crew') && u.status === 'rejected')
    .sort((a, b) => (b.status_changed_at || '').localeCompare(a.status_changed_at || ''));
  const late = inJourney.map(u => ({ u, a: alerts(u) })).filter(x => x.a.length);
  return <>
    {/* Compact summary chips; tap one to open its details below. */}
    <div className="row w" style={{ gap: 8 }}>
      {([['late', 'ต้องทำตอนนี้', late.length, late.length ? '#E5484D' : '#12A150'], ['lost', 'Lead เสีย', lostRows.length, '#6B6B85'], ['trash', '🗑 ถังขยะ', trash.length, '#6B6B85'], ['settings', '⚙ ตั้งค่า', null, 'var(--blue)']] as [string, string, number | null, string][]).map(([k, label, n, c]) => {
        const on = panel === k;
        return <button key={k} onClick={() => setPanel(on ? '' : k)} className="btn sm"
          style={{ gap: 8, borderColor: on ? c : undefined, background: on ? '#F1F0FF' : undefined, fontWeight: 600 }}>
          {label}{n !== null && <span style={{ minWidth: 20, padding: '0 6px', borderRadius: 10, background: c, color: '#fff', fontSize: 12, lineHeight: '20px', textAlign: 'center' }}>{n}</span>}
        </button>;
      })}
    </div>
    {panel === 'late' && <section className="card" style={{ gap: 6, padding: '12px 16px' }}>
      {late.length ? late.map(({ u, a }) => <Link key={u.line_user_id} href={`/admin/line/${u.line_user_id}`} className="between" style={{ fontSize: 13, color: 'var(--ink)', gap: 8 }}>
        <b className="ell">{nm(u)}</b><span className="mut ell">{JOURNEY.find(j => j.key === u.status)?.title} · {a.map(x => x.text).join(' / ')}</span></Link>)
        : <span className="mut" style={{ fontSize: 13 }}>ไม่มีงานค้าง</span>}
    </section>}
    {panel === 'lost' && <section className="card" style={{ gap: 6, padding: '12px 16px' }}>
      <span className="mut" style={{ fontSize: 12 }}>กรอก Google Form แต่ไม่ทักเข้า LINE · กด Follow up เพื่อส่งอีเมลอีกครั้ง</span>
      {lostRows.length ? lostRows.map(r => (
        <div key={r.ts} className="between" style={{ gap: 8, fontSize: 13, flexWrap: 'wrap' }}>
          <span className="ell"><b>{r.name || r.email || 'ไม่ทราบชื่อ'}</b> <span className="mut">· {fmt(new Date(r.ts).toISOString())} · อีเมล {r.mailed || 0} ครั้ง</span></span>
          <span className="row" style={{ gap: 6 }}>
            {/^https?:/.test(r.portfolio) && <a href={r.portfolio} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)', fontWeight: 600, fontSize: 12 }}>ผลงาน</a>}
            <button className="btn sm" disabled={!!busy} onClick={() => followUp(r)}>Follow up</button>
            <button className="btn sm ghost" disabled={!!busy} onClick={() => rejectForm(r)}>ลบ</button>
          </span>
        </div>)) : <span className="mut" style={{ fontSize: 13 }}>ว่าง</span>}
    </section>}
    {panel === 'trash' && <section className="card" style={{ gap: 6, padding: '12px 16px' }}>
      <span className="mut" style={{ fontSize: 12 }}>ผู้สมัครที่ไม่ผ่าน / ปฏิเสธ · กด "กู้คืน" เพื่อย้ายกลับไปขั้นตรวจผลงาน (ไม่ส่งข้อความ)</span>
      {trash.length ? trash.map(u => (
        <div key={u.line_user_id} className="between" style={{ gap: 8, fontSize: 13, flexWrap: 'wrap' }}>
          <Link href={`/admin/line/${u.line_user_id}`} className="ell" style={{ color: 'var(--ink)' }}><b>{nm(u)}</b> <span className="mut">· {fmt(u.status_changed_at)}</span></Link>
          <button className="btn sm ghost" disabled={!!busy} onClick={() => act(u, { status: 'applied', step: 'move' }, 'กู้คืนจากถังขยะ', `กู้คืน ${nm(u)} กลับไปขั้นตรวจผลงาน?`)}>กู้คืน</button>
        </div>)) : <span className="mut" style={{ fontSize: 13 }}>ว่าง</span>}
    </section>}
    {panel === 'settings' && <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}><LetterSettings /><Groups /><RecruitSettings /><FormSheet /><Docs /></div>}
    {/* One table per stage (top → bottom) · drag a row onto another stage to move it. */}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {JOURNEY.map(st => {
        let list = inJourney.filter(u => u.status === st.key);
        list = st.key === 'interview' ? list.sort(interviewOrder)
          : list.sort((a, b) => (a.status_changed_at || a.applied_at || '').localeCompare(b.status_changed_at || b.applied_at || ''));
        const total = list.length;
        if (st.key === 'active') list = list.reverse().slice(0, 8);
        return (
          <section key={st.key} className="card" onDragOver={e => { e.preventDefault(); setOver(st.key); }} onDragLeave={() => setOver(o => o === st.key ? '' : o)}
            onDrop={e => { e.preventDefault(); setOver(''); const id = e.dataTransfer.getData('text/plain'); const u = users.find(x => x.line_user_id === id); if (u) dropTo(u, st.key); }}
            style={{ padding: 0, gap: 0, outline: over === st.key ? '2px dashed var(--blue)' : 'none', background: over === st.key ? '#F1F0FF' : undefined }}>
            <div className="row" style={{ gap: 10, padding: '10px 14px', borderBottom: '1px solid var(--line)' }}>
              <span style={{ width: 24, height: 24, borderRadius: 24, display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 12,
                background: total || (st.key === 'applied' && formRowsNew.length) ? 'var(--blue)' : '#E5E5EF', color: total || (st.key === 'applied' && formRowsNew.length) ? '#fff' : '#8A8AA3' }}>{st.no}</span>
              <b style={{ fontSize: 14 }}>{st.title}</b>
              <span className="mut" style={{ fontSize: 12 }}>{total + (st.key === 'applied' ? formRowsNew.length : 0)} คน</span>
            </div>
            {list.length === 0 && !(st.key === 'applied' && formRowsNew.length) ? <span className="mut" style={{ fontSize: 12, padding: '10px 14px' }}>ว่าง · ลากชื่อมาวางที่นี่ได้</span> :
            <div className="tblw"><table className="tbl" style={{ tableLayout: 'fixed' }}>
              <colgroup><col style={{ width: 36 }} /><col style={{ width: '34%' }} /><col style={{ width: '28%' }} /><col /></colgroup>
              <tbody>
                {st.key === 'applied' && formRowsNew.map(r => {
                  const id = r.matched?.id || suggest(r);
                  return <tr key={'f' + r.ts}>
                    <td className="mut">–</td>
                    <td><b className="ell" style={{ display: 'block' }}>{r.name || r.email || 'ไม่ทราบชื่อ'}</b></td>
                    <td style={{ fontSize: 12 }} className={id ? '' : 'mut'}>{id ? 'รอยืนยันผลงาน' : 'ยังไม่เจอแชท LINE'}</td>
                    <td><div className="row w" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      {id ? <button className="btn p sm" disabled={!!busy} onClick={() => confirmForm(r)}>ผ่าน</button>
                        : <button className="btn sm" disabled={!!busy} onClick={() => followUp(r)}>Follow up</button>}
                      <button className="btn sm ghost" disabled={!!busy} onClick={() => rejectForm(r)}>ไม่ผ่าน</button></div></td>
                  </tr>;
                })}
                {list.map((u, i) => {
                  const grp = (x: U) => x.interview_at ? 'นัดแล้ว' : (x.no_show_count || 0) > 0 ? 'ยังไม่ได้นัดใหม่' : 'ยังไม่นัด';
                  const head = st.key === 'interview' && (i === 0 || grp(list[i - 1]) !== grp(u));
                  return <Fragment key={u.line_user_id}>
                    {head && <tr><td colSpan={4} style={{ background: '#FAFAFD', fontSize: 11, fontWeight: 700, color: 'var(--mut)', padding: '6px 8px' }}>{grp(u)}</td></tr>}
                    <JourneyRow u={u} n={i + 1} busy={!!busy} act={act} move={move} />
                  </Fragment>;
                })}
              </tbody>
            </table></div>}
          </section>);
      })}
    </div>
  </>;
}

const toLocalInput = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocalInput = (v: string) => v ? new Date(v).toISOString() : null;

/** One applicant as a table row (drag to move) · forms (time, trial brief, work details) open in a row below. */
/** Team note on a Pipeline row: shows the saved note, click to edit, saved on Enter / leaving the field (Esc cancels). */
function NoteBox({ u }: { u: U }) {
  const [note, setNote] = useState(u.note || ''); const [draft, setDraft] = useState(''); const [edit, setEdit] = useState(false); const [saving, setSaving] = useState(false);
  async function save() {
    const v = draft.trim();
    if (v === note) { setEdit(false); return; }
    setSaving(true);
    const r = await fetch(`/api/admin/line/${u.line_user_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note: v }) });
    setSaving(false);
    if (r.ok) { setNote(v); setEdit(false); toast(v ? 'บันทึกโน้ตแล้ว' : 'ลบโน้ตแล้ว'); } else toast('บันทึกโน้ตไม่สำเร็จ');
  }
  if (edit) return <textarea autoFocus value={draft} disabled={saving} rows={2} placeholder="พิมพ์โน้ต… (Enter = บันทึก, Shift+Enter = ขึ้นบรรทัด)"
    onChange={e => setDraft(e.target.value)} onBlur={save}
    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === 'Escape') setEdit(false); }}
    style={{ width: 240, fontSize: 12, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--blue)', fontFamily: 'inherit', resize: 'vertical' }} />;
  return <button type="button" title="กดเพื่อแก้ไขโน้ต" onClick={() => { setDraft(note); setEdit(true); }}
    style={{ maxWidth: 240, textAlign: 'left', fontSize: 12, padding: '6px 10px', borderRadius: 8, border: '1px dashed #C9C9D6', background: note ? '#FFFBEA' : 'transparent', color: note ? 'var(--ink)' : '#8A8AA0', cursor: 'text', whiteSpace: 'pre-wrap', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as const }}>
    {note ? '📝 ' + note : '+ เพิ่มโน้ต'}</button>;
}

function JourneyRow({ u, n, busy, act, move }: { u: U; n: number; busy: boolean;
  act: (u: U, body: Record<string, unknown>, label: string, ask?: string) => void;
  move: (u: U, status: string, label: string, extra?: Record<string, unknown>, ask?: string) => void }) {
  const name = u.full_name || u.display_name || 'ไม่ทราบชื่อ';
  const a = alerts(u);
  const needOffer = u.status === 'offer' && (!u.offer_sent_at || u.offer_answer === 'talk');
  const [form, setForm] = useState<'' | 'time' | 'trial' | 'offer'>(needOffer ? 'offer' : '');
  const [iv, setIv] = useState(toLocalInput(u.interview_at)); const [meet, setMeet] = useState(u.interview_join_url || '');
  const [brief, setBrief] = useState(u.trial_brief || '');
  const [due, setDue] = useState(toLocalInput(u.trial_due_at) || toLocalInput(new Date(Date.now() + 3 * DAY).toISOString()));
  const [scope, setScope] = useState(u.offer_scope || ''); const [rate, setRate] = useState(u.rate ? String(u.rate) : ''); const [pdf, setPdf] = useState('');
  const [etype, setEtype] = useState<string>(u.editor_type || 'general');
  const [more, setMore] = useState(false); // scope text + PDF are optional: the letter template already covers them
  async function uploadScope(f?: File) {
    if (!f) return;
    const fd = new FormData(); fd.append('file', f);
    const r = await fetch(`/api/admin/line/${u.line_user_id}/scope`, { method: 'POST', body: fd });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setPdf(f.name); toast(r.ok ? 'แนบ PDF แล้ว' : j.error || 'อัปโหลดไม่สำเร็จ');
  }
  const B = (label: string, onClick: () => void, primary = false, disabled = false) =>
    <button className={'btn sm' + (primary ? ' p' : '')} style={{ whiteSpace: 'nowrap' }} disabled={busy || disabled} onClick={onClick}>{label}</button>;
  const no = (label = 'ไม่ผ่าน') => <button className="btn sm ghost" disabled={busy} onClick={() => move(u, 'rejected', label, {}, `${label} และแจ้ง ${name} ทาง LINE?`)}>{label}</button>;
  const sendTrial = () => {
    if (!brief.trim()) { toast('ใส่โจทย์งานทดลองก่อน'); return; }
    act(u, { step: 'trial_resend', trial_brief: brief, trial_due_at: fromLocalInput(due), notify: NOTIFY.trial(name, u.role) }, 'ส่งผลงานทดลอง');
    setForm('');
  };
  const [open, setOpen] = useState(false);
  const when = u.status === 'interview' ? (u.interview_at ? 'นัด ' + thTime(u.interview_at) : 'ยังไม่นัดเวลา') : 'เข้าขั้นนี้ ' + fmt(u.status === 'applied' ? u.applied_at : u.status_changed_at);
  const expand = (f: typeof form) => { setOpen(true); setForm(f); };
  // "ผ่าน" = this stage's next step (opens a form when the step needs input).
  const pass = () => {
    if (u.status === 'applied') move(u, 'interview', 'ผ่าน → นัดสัมภาษณ์', {}, `${name} ผ่านการตรวจผลงาน · ส่งการ์ดนัดสัมภาษณ์ทาง LINE?`);
    else if (u.status === 'interview') act(u, { status: 'trial', step: 'talked' }, 'คุยแล้ว → ผลงานทดลอง');
    else if (u.status === 'trial') move(u, 'offer', 'ผ่านผลงานทดลอง', {}, `${name} ผ่านผลงานทดลอง · แจ้งว่าทีมจะติดต่อภายใน 3 วัน?`);
    else if (u.status === 'offer') { if (u.offer_answer === 'accepted') move(u, 'onboarding', 'ส่งเอกสาร', {}, `${name} ตอบรับแล้ว · ส่งเอกสารทาง LINE?`); else expand('offer'); }
    else if (u.status === 'onboarding') move(u, 'approved', 'ยืนยันตัวตน · ส่งการ์ดต้อนรับ', {}, `เอกสารของ ${name} ครบ ยืนยันตัวตน และส่งการ์ดต้อนรับ?`);
    else if (u.status === 'approved') move(u, 'active', 'พร้อมรับงาน', {}, `เพิ่ม ${name} เข้า ClickUp แล้ว และแจ้งว่าพร้อมรับงาน?`);
  };
  const noShow = u.status === 'interview' && !!u.interview_at && t0(u.interview_at) < Date.now();
  const lnk = (href: string, label: string) => <a href={href} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)', fontWeight: 600 }}>{label}</a>;
  const noShowBtn = () => B('ไม่มาตามนัด', () => act(u, { step: 'no_show', notify: NOTIFY.no_show(name) }, 'ส่งลิงก์นัดใหม่', `${name} ไม่มาตามนัด · ส่งลิงก์นัดใหม่ทาง LINE?`));
  return <>
    <tr draggable onDragStart={e => { e.dataTransfer.setData('text/plain', u.line_user_id); e.dataTransfer.effectAllowed = 'move'; }}
      onClick={() => setOpen(!open)} style={{ cursor: 'pointer', background: a.length ? '#FFF6F6' : open ? '#FAFAFD' : undefined }}>
      <td style={{ color: 'var(--blue)', fontWeight: 700 }}>{n}</td>
      <td><span className="row" style={{ gap: 8, minWidth: 0 }}>
        {u.picture_url ? <img src={u.picture_url} alt="" className="av" style={{ objectFit: 'cover', width: 26, height: 26, flex: '0 0 26px' }} /> : <span className="av" style={{ width: 26, height: 26, flex: '0 0 26px' }}>{name[0]}</span>}
        <b className="ell">{name}</b></span></td>
      <td style={{ fontSize: 12 }}>{a.length ? <span style={{ color: '#E5484D', fontWeight: 600 }}>{a[0].text}</span> : subStep(u)}</td>
      <td onClick={e => e.stopPropagation()}><div className="row w" style={{ gap: 6, justifyContent: 'flex-end' }}>
        {u.status === 'interview' ? <>{B('คุยแล้ว', pass, true)}{noShow && noShowBtn()}<button className="btn sm ghost" disabled={busy} onClick={() => move(u, 'rejected', 'ไม่ผ่าน', { delay_hours: 6 }, `ไม่ผ่าน และแจ้ง ${name} ทาง LINE ในอีก 6 ชั่วโมง?`)}>ไม่ผ่าน</button></>
          : u.status === 'trial' ? (
            !u.trial_sent_at ? <>{B('ส่งผลงานทดลอง', () => expand('trial'), true)}<NoteBox u={u} /></>
            : !u.trial_submitted_at ? B('รอการตอบกลับ', () => act(u, { step: 'trial_received' }, 'ได้รับผลงานทดลอง'))
            : <>{B('ผ่าน', pass, true)}{no('ไม่ผ่าน')}</>)
          : u.status === 'offer' ? <>
            {B('ตกลง', () => move(u, 'onboarding', 'ตกลง → ส่งเอกสาร', { notify: 'เอกสารสำหรับขั้นตอนถัดไปค่ะ' }, `${name} ตกลงแล้ว · ไปขั้นเอกสารและส่งเอกสารทาง LINE?`), true)}
            <button className="btn sm ghost" disabled={busy} onClick={() => act(u, { status: 'rejected', step: 'move' }, 'ย้ายไปถังขยะ', `${name} ปฏิเสธ · ย้ายไปถังขยะ (ไม่ส่งข้อความ)?`)}>ปฏิเสธ</button></>
          : u.status !== 'active' && <>{B('ผ่าน', pass, true)}{no('ไม่ผ่าน')}</>}</div></td>
    </tr>
    {open && <tr><td /><td colSpan={3} style={{ background: '#FAFAFD' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
        <div className="row w" style={{ gap: 12 }}>
          <span className="mut">{when}</span>
          <Link href={`/admin/line/${u.line_user_id}`} style={{ color: 'var(--blue)', fontWeight: 600 }}>รายละเอียด + แชท</Link>
          {u.portfolio_url && lnk(u.portfolio_url, 'ผลงาน')}
          {u.trial_url && lnk(u.trial_url, 'งานทดลอง')}
          {u.status === 'interview' && u.interview_join_url && lnk(u.interview_join_url, 'Google Meet')}
          {u.status === 'offer' && u.offer_sent_at && <span className="mut">ส่งรายละเอียดแล้ว · {u.rate?.toLocaleString('th-TH')} บาท/ชิ้น</span>}
        </div>
        <div className="row w" style={{ gap: 6 }}>
          {u.status === 'interview' && B(u.interview_at ? 'แก้เวลา / Meet' : 'ใส่เวลานัด', () => setForm(form === 'time' ? '' : 'time'))}
          {u.status === 'interview' && !noShow && !!u.interview_at && noShowBtn()}
          {u.status === 'offer' && B(u.offer_sent_at ? 'แก้ / ส่งรายละเอียดใหม่' : 'กรอกรายละเอียดงาน', () => setForm(form === 'offer' ? '' : 'offer'))}
          {u.status === 'onboarding' && B('ขอเอกสารเพิ่ม', () => act(u, { step: 'docs_more', notify: NOTIFY.docs_more(name) }, 'ขอเอกสารเพิ่ม', `ขอเอกสารเพิ่มจาก ${name}?`))}
          {u.status === 'approved' && B('ส่งการ์ดต้อนรับซ้ำ', () => act(u, { step: 'welcome_resend', notify: NOTIFY.approved(name, u.role) }, 'ส่งการ์ดต้อนรับซ้ำ'))}
        </div>
        {form === 'time' && <div className="row w" style={{ gap: 6 }}>
          <input type="datetime-local" className="in-t" style={{ maxWidth: 220 }} value={iv} onChange={e => setIv(e.target.value)} />
          <input className="in-t" style={{ maxWidth: 320 }} placeholder="ลิงก์ Google Meet" value={meet} onChange={e => setMeet(e.target.value)} />
          {B('บันทึก', () => { act(u, { interview_at: fromLocalInput(iv), interview_join_url: meet, step: 'interview_time' }, 'บันทึกเวลานัด'); setForm(''); }, true, !iv)}</div>}
        {form === 'trial' && <div className="row w" style={{ gap: 6, alignItems: 'flex-start' }}>
          <textarea className="in-t" rows={2} style={{ flex: '1 1 320px' }} value={brief} onChange={e => setBrief(e.target.value)} placeholder="โจทย์ผลงานทดลอง + ลิงก์ฟุตเทจ" />
          <input type="datetime-local" className="in-t" style={{ maxWidth: 220 }} value={due} onChange={e => setDue(e.target.value)} title="กำหนดส่ง" />
          {B('ส่งโจทย์ทาง LINE', sendTrial, true)}</div>}
        {form === 'offer' && <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 720 }}>
          <div className="row w" style={{ gap: 8, alignItems: 'center' }}>
            <select className="in-t" style={{ flex: '1 1 280px', height: 40 }} value={etype} onChange={e => setEtype(e.target.value)} title="ประเภทงาน">
              {Object.entries(OFFER_TYPES).map(([k, o]) => <option key={k} value={k}>{o.label}</option>)}</select>
            <div className="row" style={{ gap: 6, alignItems: 'center', flex: '0 1 200px' }}>
              <input className="in-t" style={{ width: 120, height: 40 }} inputMode="numeric" value={rate} onChange={e => setRate(e.target.value.replace(/\D/g, ''))} placeholder="เรท" />
              <span className="mut">บาท/ชิ้น</span></div>
            {B(u.offer_sent_at ? 'ส่ง Official Letter ใหม่' : 'ส่ง Official Letter', () => {
              const sc = scope.trim() || OFFER_TYPES[etype]?.scope || '';
              act(u, { step: u.offer_sent_at ? 'offer_resend' : 'offer_send', offer_scope: sc, rate: Number(rate), editor_type: etype, notify: NOTIFY.offer_send(name) }, 'ส่ง Official Letter',
                `ส่ง Official Letter ถึงคุณ${name} ทาง LINE · ${OFFER_TYPES[etype]?.label.split(' · ')[0]} · เรท ${Number(rate).toLocaleString('th-TH')} บาท/ชิ้น?`);
            }, true, !rate)}
          </div>
          <div className="row w" style={{ gap: 10, alignItems: 'center' }}>
            <span className="mut">ใช้ Template Official Letter · ชื่อในจดหมาย: คุณ{name}</span>
            <button type="button" className="btn sm ghost" onClick={() => setMore(!more)}>{more ? 'ซ่อนรายละเอียดเพิ่มเติม' : 'ปรับรายละเอียด / แนบ PDF'}</button>
          </div>
          {more && <div className="row w" style={{ gap: 8, alignItems: 'flex-start' }}>
            <textarea className="in-t" rows={2} style={{ flex: '1 1 360px' }} value={scope} onChange={e => setScope(e.target.value)} placeholder={OFFER_TYPES[etype]?.scope} />
            <label className="btn sm ghost" style={{ cursor: 'pointer' }}>{pdf || u.offer_scope_path ? '✓ PDF แนบแล้ว' : '+ แนบ PDF'}<input type="file" accept="application/pdf" hidden onChange={e => uploadScope(e.target.files?.[0])} /></label>
          </div>}
        </div>}
      </div>
    </td></tr>}
  </>;
}
const t0 = (s: string) => +new Date(s);

/** Official offer letter template (stage 4): edit text, see it filled with sample data. */
function LetterSettings() {
  const [d, setD] = useState<{ letter: string; defaultLetter: string } | null>(null); const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { fetch('/api/admin/recruit').then(r => r.json()).then(j => setD({ letter: j.letter, defaultLetter: j.defaultLetter })).catch(() => {}); }, []);
  if (!d) return null;
  async function save() {
    setBusy(true);
    const r = await fetch('/api/admin/recruit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ letter: d!.letter }) });
    const j = await r.json().catch(() => ({})); setBusy(false); toast(r.ok ? 'บันทึกจดหมายแล้ว' : j.error || 'บันทึกไม่สำเร็จ');
  }
  return (
    <section className="card" style={{ gap: 8, padding: '14px 16px' }}>
      <div className="between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div><b style={{ fontSize: 14 }}>Official Letter · ข้อเสนอการร่วมงาน (ขั้น 4)</b>
          <div className="mut" style={{ fontSize: 12 }}>ระบบเติมชื่อ ประเภท เรท และรูปแบบงานให้อัตโนมัติ · ผู้สมัครกดตอบรับ / ปฏิเสธ ในหนังสือได้</div></div>
        <button className="btn sm" onClick={() => setOpen(!open)}>{open ? 'ปิด' : 'แก้ไขจดหมาย'}</button>
      </div>
      {open && <>
        <span className="mut" style={{ fontSize: 12 }}>ช่องที่เติมอัตโนมัติ: {'{{ชื่อ}} {{ประเภท}} {{เรท}} {{รูปแบบงาน}} {{วันที่}} {{เลขที่}} {{กำหนดตอบ}}'}</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 10 }}>
          <textarea className="in-t" rows={18} value={d.letter} onChange={e => setD({ ...d, letter: e.target.value })} style={{ fontSize: 13, lineHeight: 1.6 }} />
          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.7, background: '#fff', border: '1px solid var(--line)', borderRadius: 8, padding: 14, maxHeight: 420, overflow: 'auto' }}>
            {fillLetter(d.letter, { name: 'สมชาย ตัวอย่าง', editor_type: 'general', rate: 500, scope: 'ตัดคลิปสั้น 15–60 วินาที สัปดาห์ละ 4 คลิป ส่งภายใน 48 ชม.' })}</div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn p sm" disabled={busy} onClick={save}>บันทึก</button>
          <button className="btn sm ghost" onClick={() => setD({ ...d, letter: d.defaultLetter })}>ใช้ฉบับเริ่มต้น</button>
          <button className="btn sm ghost" disabled={busy} onClick={async () => {
            const id = prompt('ส่งตัวอย่างไปที่ LINE ID ไหน? (U… จากหน้ารายคน)'); if (!id) return;
            const r = await fetch('/api/admin/recruit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ testLetter: id.trim() }) });
            toast(r.ok ? 'ส่งตัวอย่างทาง LINE แล้ว' : 'ส่งไม่สำเร็จ'); }}>ส่งทดสอบทาง LINE</button>
        </div></>}
    </section>);
}

/** LINE groups the bot is in: what each gets in the 09:00 summary, and a "send now" test. */
function Groups() {
  type G = { group_id: string; name: string; kind: string; active: boolean; last_summary_at: string | null };
  const [gs, setGs] = useState<G[] | null>(null); const [busy, setBusy] = useState('');
  const load = () => fetch('/api/admin/groups').then(r => r.json()).then(j => setGs(j.groups || [])).catch(() => setGs([]));
  useEffect(() => { load(); }, []);
  async function setKind(g: G, kind: string) {
    await fetch('/api/admin/groups', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ group_id: g.group_id, kind }) });
    toast('บันทึกแล้ว'); load();
  }
  async function send(g: G) {
    setBusy(g.group_id);
    const r = await fetch('/api/admin/groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ group_id: g.group_id }) });
    const j = await r.json().catch(() => ({})); setBusy('');
    toast(j.sent ? 'ส่งสรุปเข้ากลุ่มแล้ว' : (j.errors || []).join(' / ') || 'ยังไม่ได้เลือกประเภทกลุ่ม'); load();
  }
  return (
    <section className="card" style={{ gap: 8, padding: '14px 16px' }}>
      <b style={{ fontSize: 14 }}>ไลน์กลุ่ม · สรุปงานทุกวัน 09:00</b>
      <span className="mut" style={{ fontSize: 12 }}>เชิญ LINE OA เข้ากลุ่ม แล้วเลือกว่ากลุ่มนี้รับสรุปอะไร · บอทไม่ตอบแชทในกลุ่ม</span>
      {!gs ? <span className="mut" style={{ fontSize: 12 }}>กำลังโหลด…</span> : !gs.filter(g => g.active).length
        ? <span className="mut" style={{ fontSize: 12 }}>ยังไม่มีกลุ่ม · เปิด "Allow bot to join group chats" ใน LINE Official Account Manager แล้วเชิญบอทเข้ากลุ่ม</span>
        : gs.filter(g => g.active).map(g => (
          <div key={g.group_id} className="row w" style={{ gap: 8, fontSize: 13 }}>
            <b className="ell" style={{ minWidth: 140 }}>{g.name || 'กลุ่ม ' + g.group_id.slice(-6)}</b>
            <select className="in-t" style={{ maxWidth: 200 }} value={g.kind} onChange={e => setKind(g, e.target.value)}>
              <option value="">ไม่ส่งสรุป</option><option value="editing">งานตัดต่อ (ClickUp)</option><option value="production">งานโปรดักชัน</option><option value="both">ทั้งสองอย่าง</option>
            </select>
            <button className="btn sm ghost" disabled={!g.kind || busy === g.group_id} onClick={() => send(g)}>ส่งสรุปตอนนี้</button>
            <button className="btn sm ghost" disabled={busy === g.group_id} onClick={async () => {
              const r = await fetch('/api/admin/groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ group_id: g.group_id, hello: true }) });
              toast(r.ok ? 'ทักทายในกลุ่มแล้ว' : 'ส่งไม่สำเร็จ'); }}>ทักทาย</button>
            {g.last_summary_at && <span className="mut" style={{ fontSize: 11 }}>ส่งล่าสุด {fmt(g.last_summary_at)}</span>}
          </div>))}
    </section>);
}

/** Links sent in the welcome step + Calendly connection. */
function RecruitSettings() {
  const [d, setD] = useState<{ links: Record<string, string>; calendly: boolean } | null>(null);
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { fetch('/api/admin/recruit').then(r => r.json()).then(setD).catch(() => {}); }, []);
  if (!d) return null;
  const L: [string, string][] = [['tutorial', 'วิดีโอวิธีรับงานใน ClickUp'], ['policy', 'นโยบายการทำงาน'], ['call', 'ลิงก์นัดคุยแนะนำ ClickUp (Calendly)'], ['clickup', 'ลิงก์เชิญเข้า ClickUp Workspace (ใช้ภายใน)']];
  const missing = L.filter(([k]) => k !== 'clickup' && !d.links[k]).map(([, l]) => l);
  async function save() {
    setBusy(true);
    const r = await fetch('/api/admin/recruit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ links: d!.links }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    toast(r.ok ? 'บันทึกแล้ว' : j.error || 'บันทึกไม่สำเร็จ'); if (r.ok) setOpen(false);
  }
  async function sync() {
    setBusy(true);
    const r = await fetch('/api/admin/recruit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sync: true }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    toast(j.error ? 'Calendly: ' + j.error : `ดึงจาก Calendly แล้ว · อัปเดต ${j.updated} คน`); if (!j.error) location.reload();
  }
  return (
    <section className="card" style={{ gap: 8, padding: '14px 16px' }}>
      <div className="between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div><b style={{ fontSize: 14 }}>ตั้งค่าขั้นตอนรับสมัคร</b>
          <div className="mut" style={{ fontSize: 12 }}>
            Calendly: {d.calendly ? 'เชื่อมแล้ว · ดึงเวลานัดทุก 5 นาที' : 'ยังไม่เชื่อม (ใส่ CALENDLY_TOKEN ใน Vercel) · ใส่เวลานัดเองในการ์ดได้'}
            {missing.length > 0 && <> · <span style={{ color: '#B7791F', fontWeight: 600 }}>ยังไม่ใส่: {missing.join(', ')}</span></>}
          </div></div>
        <div className="row" style={{ gap: 6 }}>
          {d.calendly && <button className="btn sm ghost" disabled={busy} onClick={sync}>ดึงจาก Calendly ตอนนี้</button>}
          <button className="btn sm" onClick={() => setOpen(!open)}>{open ? 'ปิด' : 'ลิงก์การ์ดต้อนรับ'}</button>
        </div>
      </div>
      {open && <div style={{ display: 'grid', gap: 8 }}>
        {L.map(([k, l]) => <label key={k} className="f" style={{ fontSize: 12 }}>{l}
          <input className="in-t" placeholder="https://" value={d.links[k] || ''} onChange={e => setD({ ...d, links: { ...d.links, [k]: e.target.value } })} /></label>)}
        <button className="btn p sm" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={save}>บันทึก</button>
      </div>}
    </section>);
}

/** "ข้อมูลไม่ครบ: …" chip (nothing when complete). */
function Missing({ list }: { list: (string | false)[] }) {
  const m = list.filter(Boolean) as string[];
  if (!m.length) return null;
  return <span className="chip o" style={{ alignSelf: 'flex-start', fontSize: 11, whiteSpace: 'normal' }}>ข้อมูลไม่ครบ: {m.join(', ')}</span>;
}
type FRow = { lost?: boolean; mailed?: number; ts: number; name: string; email: string; phone: string; portfolio: string; matched: { id: string; name: string; status: string } | null };
/** Editor applications read from the Google Form responses sheet (read only) + one-time setup. */
function FormSheet() {
  const [d, setD] = useState<{ configured: boolean; ok: boolean; error: string; url: string; script: string; rows: FRow[] } | null>(null);
  const [setup, setSetup] = useState(false); const [url, setUrl] = useState(''); const [busy, setBusy] = useState(false);
  const load = () => fetch('/api/admin/gform').then(r => r.json()).then(j => { setD(j); setUrl(j.url || ''); });
  useEffect(() => { load(); }, []);
  async function save() {
    setBusy(true);
    const r = await fetch('/api/admin/gform', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    toast(!r.ok ? (j.error || 'บันทึกไม่สำเร็จ') : j.ok ? `เชื่อมแล้ว · พบ ${j.count} ใบสมัคร` : `บันทึกแล้ว แต่อ่านชีตไม่ได้: ${j.error}`);
    if (r.ok && j.ok) setSetup(false);
    load();
  }
  if (!d) return null;
  const open = setup || !d.ok;
  return (
    <section className="card" style={{ gap: 10, padding: '14px 16px' }}>
      <div className="between" style={{ gap: 10, flexWrap: 'wrap' }}>
        <div><b style={{ fontSize: 14 }}>ใบสมัครนักตัดต่อจาก Google Form</b>
          <div className="mut" style={{ fontSize: 12 }}>{d.ok ? `เชื่อม Google Sheets แล้ว · ผู้สมัครพิมพ์ “เสร็จสิ้น” แล้วระบบดึงใบสมัครมาใส่ให้เอง` : d.configured ? `อ่านชีตไม่ได้: ${d.error}` : 'ยังไม่ได้เชื่อม · ทำครั้งเดียวตามขั้นตอนด้านล่าง'}</div></div>
        {d.ok && <button className="btn sm ghost" onClick={() => setSetup(!setup)}>{setup ? 'ปิด' : 'ตั้งค่า'}</button>}
      </div>
      {d.ok && !setup && (d.rows.length ? <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {d.rows.slice(0, 8).map(r => (
          <div key={r.ts} className="between" style={{ gap: 8, fontSize: 13 }}>
            <span className="ell" style={{ minWidth: 0 }}><b>{r.name || r.email || 'ไม่ทราบชื่อ'}</b> <span className="mut">· {fmt(new Date(r.ts).toISOString())}</span></span>
            <span className="row" style={{ gap: 10, flexShrink: 0 }}>
              {r.portfolio && /^https?:/.test(r.portfolio) && <a href={r.portfolio} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)', fontWeight: 600, fontSize: 12 }}>▶ ผลงาน</a>}
              {r.matched ? <Link href={`/admin/line/${r.matched.id}`} className="chip">LINE · {r.matched.name}</Link> : <span className="chip o">ยังไม่ผูก LINE</span>}
            </span>
          </div>))}
      </div> : <span className="mut" style={{ fontSize: 12 }}>ยังไม่มีใบสมัคร</span>)}
      {open && (
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
          <li>เปิด <b>script.google.com</b> ด้วยบัญชีเจ้าของชีตคำตอบ → <b>โปรเจ็กต์ใหม่</b> (แยกจากสคริปต์อื่นของชีต)</li>
          <li>วางโค้ดนี้แทนโค้ดตัวอย่าง แล้วกดบันทึก
            <textarea readOnly className="in-t" value={d.script} style={{ height: 120, padding: 8, fontFamily: 'monospace', fontSize: 11, marginTop: 6 }} onFocus={e => e.target.select()} />
            <button className="btn sm" style={{ marginTop: 6 }} onClick={() => { navigator.clipboard?.writeText(d.script); toast('คัดลอกโค้ดแล้ว'); }}>คัดลอกโค้ด</button></li>
          <li>กด <b>ทำให้ใช้งานได้ (Deploy) → การทำให้ใช้งานได้รายการใหม่ → เว็บแอป</b> · เรียกใช้ในฐานะ: <b>ฉัน</b> · ผู้มีสิทธิ์เข้าถึง: <b>ทุกคน</b> → อนุญาตสิทธิ์</li>
          <li>ด้านบนของ Apps Script เลือกฟังก์ชัน <b>hooseSetup</b> แล้วกด <b>เรียกใช้ (Run)</b> 1 ครั้ง → อนุญาตสิทธิ์ (เปิด trigger: ส่งฟอร์มเมื่อไหร่ ผลงานขึ้นหน้านี้ทันที)</li>
          <li>คัดลอก <b>URL ของเว็บแอป</b> (ลงท้ายด้วย /exec) มาวางที่นี่
            <div className="row" style={{ gap: 6, marginTop: 6 }}>
              <input className="in-t" placeholder="https://script.google.com/macros/s/…/exec" value={url} onChange={e => setUrl(e.target.value)} />
              <button className="btn p sm" disabled={busy} onClick={save}>{busy ? 'กำลังเชื่อม…' : 'เชื่อม'}</button>
            </div></li>
          <li className="mut" style={{ fontSize: 12 }}>สคริปต์อ่านอย่างเดียว ไม่แก้ชีต · ต้องมีรหัสในโค้ดจึงจะอ่านได้ · แก้โค้ดแล้วต้อง Deploy เวอร์ชันใหม่</li>
        </ol>)}
    </section>
  );
}

/** PDFs sent with the "คุยเสร็จ · ส่งเอกสาร" step. */
function Docs() {
  const [docs, setDocs] = useState<{ id: string; name: string; audience: string; active: boolean }[] | null>(null);
  const [aud, setAud] = useState('all'); const [busy, setBusy] = useState(false);
  const load = () => fetch('/api/admin/docs').then(r => r.json()).then(j => setDocs(j.docs || []));
  useEffect(() => { load(); }, []);
  async function upload(f: File | undefined) {
    if (!f) return; setBusy(true);
    const fd = new FormData(); fd.append('file', f); fd.append('audience', aud);
    const r = await fetch('/api/admin/docs', { method: 'POST', body: fd }); const j = await r.json().catch(() => ({})); setBusy(false);
    toast(r.ok ? 'อัปโหลดแล้ว' : (j.error || 'อัปโหลดไม่สำเร็จ')); load();
  }
  const patch = async (body: Record<string, unknown>) => { await fetch('/api/admin/docs', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); load(); };
  const AUD: Record<string, string> = { all: 'ทุกคน', editor: 'นักตัดต่อ', crew: 'ทีมโปรดักชัน' };
  return (
    <section className="card" style={{ gap: 10, padding: '14px 16px' }}>
      <div className="between" style={{ gap: 10, flexWrap: 'wrap' }}>
        <div><b style={{ fontSize: 14 }}>เอกสารที่ส่งในขั้น “เอกสาร + ยืนยันตัวตน”</b><div className="mut" style={{ fontSize: 12 }}>PDF (ไม่เกิน 4 MB) ส่งเป็นปุ่มเปิดไฟล์ในการ์ด LINE พร้อมแบบฟอร์มข้อมูล · ลิงก์ใช้ได้ 60 วัน</div></div>
        <div className="row" style={{ gap: 6 }}>
          <select className="in-t" style={{ width: 140 }} value={aud} onChange={e => setAud(e.target.value)} aria-label="ส่งให้ใคร">{Object.entries(AUD).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <label className="btn sm p" style={{ cursor: 'pointer' }}>{busy ? 'กำลังอัปโหลด…' : '+ อัปโหลด PDF'}<input type="file" accept="application/pdf" hidden onChange={e => upload(e.target.files?.[0])} /></label>
        </div>
      </div>
      {docs && docs.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {docs.map(d => (
          <div key={d.id} className="between" style={{ gap: 8, fontSize: 13 }}>
            <span className="ell" style={{ opacity: d.active ? 1 : .5 }}>📄 {d.name} <span className="mut">· {AUD[d.audience]}</span></span>
            <span className="row" style={{ gap: 6 }}>
              <button className="btn sm ghost" onClick={() => patch({ id: d.id, active: !d.active })}>{d.active ? 'ปิดใช้' : 'เปิดใช้'}</button>
              <button className="btn sm ghost" onClick={() => confirm('ลบเอกสารนี้?') && patch({ id: d.id, remove: true })}>ลบ</button>
            </span>
          </div>))}
      </div>}
      {docs && !docs.length && <span className="mut" style={{ fontSize: 12 }}>ยังไม่มีเอกสาร · ถ้าไม่อัปโหลด การ์ดจะส่งเฉพาะแบบฟอร์มข้อมูล</span>}
    </section>
  );
}

const DAY = 86400000;
const since = (iso: string | null | undefined, days: number) => !!iso && Date.now() - new Date(iso).getTime() < days * DAY;

/** Overview: what needs doing now, this week's numbers, and an 8-week trend. */
function Overview({ users, go }: { users: U[] | null; go: (m: 'review' | 'all' | 'team', status?: string) => void }) {
  if (!users) return <div className="empty">กำลังโหลด…</div>;
  const applicants = users.filter(u => u.role === 'editor' || u.role === 'crew');
  const waiting = applicants.filter(u => u.status === 'applied');
  const oldest = waiting.reduce<string | null>((m, u) => !u.applied_at ? m : !m || u.applied_at < m ? u.applied_at : m, null);
  const attention = users.filter(u => u.needs_attention);
  const decided = applicants.filter(u => ['approved', 'active', 'rejected', 'interview'].includes(u.status));
  const passed = applicants.filter(u => ['approved', 'active', 'interview'].includes(u.status));
  const stuck = applicants.filter(u => u.status === 'applying' && !since(u.last_seen_at, 3));
  const byRole = (r: string) => {
    const a = applicants.filter(u => u.role === r);
    return { total: a.length, waiting: a.filter(u => u.status === 'applied').length, team: a.filter(u => ['approved', 'active'].includes(u.status)).length };
  };
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const end = Date.now() - i * 7 * DAY, start = end - 7 * DAY;
    const inWeek = (iso: string | null) => !!iso && +new Date(iso) >= start && +new Date(iso) < end;
    return { label: i === 0 ? 'สัปดาห์นี้' : `${i} สัปดาห์ก่อน`, follows: users.filter(u => inWeek(u.created_at)).length, applied: applicants.filter(u => inWeek(u.applied_at)).length };
  }).reverse();
  const max = Math.max(1, ...weeks.map(w => Math.max(w.follows, w.applied)));
  const tile = (label: string, value: string | number, sub: string, onClick?: () => void, hot = false) => (
    <button className="card" onClick={onClick} disabled={!onClick}
      style={{ padding: 14, gap: 4, textAlign: 'left', cursor: onClick ? 'pointer' : 'default', borderColor: hot ? 'var(--blue)' : undefined }}>
      <span className="mut" style={{ fontSize: 12 }}>{label}</span>
      <b style={{ fontSize: 26, color: hot ? 'var(--blue)' : 'var(--ink)' }}>{value}</b>
      <span className="mut" style={{ fontSize: 12 }}>{sub}</span>
    </button>);
  return (
    <>
      <h2 style={{ margin: 0 }}>ต้องทำตอนนี้</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        {tile('รอตรวจผลงาน', waiting.length, oldest ? `เก่าสุดส่งเมื่อ ${fmt(oldest)}` : 'ไม่มีค้าง', () => go('review'), waiting.length > 0)}
        {tile('รอแอดมินตอบ', attention.length, 'คำถามที่น้องฮูสส่งต่อ', () => go('all', 'attention'), attention.length > 0)}
        {tile('สมัครค้างกลางทาง', stuck.length, 'เลือกบทบาทแล้วแต่ไม่ส่งผลงาน > 3 วัน', () => go('all', 'applying'))}
      </div>
      <h2 style={{ margin: '8px 0 0' }}>7 วันที่ผ่านมา</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
        {tile('เพิ่มเพื่อนใหม่', users.filter(u => since(u.created_at, 7)).length, 'คน')}
        {tile('ส่งผลงาน', applicants.filter(u => since(u.applied_at, 7)).length, 'ใบสมัคร')}
        {tile('ยืนยันแล้ว', applicants.filter(u => ['approved', 'active'].includes(u.status) && since(u.status_changed_at, 7)).length, 'คน')}
        {tile('อัตราผ่าน (ทั้งหมด)', decided.length ? Math.round(passed.length / decided.length * 100) + '%' : '–', `${passed.length} จาก ${decided.length} ที่ตัดสินแล้ว`)}
      </div>
      <section className="card">
        <h2>แยกตามบทบาท</h2>
        <div className="tblw"><table className="tbl">
          <thead><tr><th>บทบาท</th><th>ทั้งหมด</th><th>รอตรวจ</th><th>ทีมงานที่ผ่านแล้ว</th></tr></thead>
          <tbody>{(['editor', 'crew'] as const).map(r => { const x = byRole(r); return (
            <tr key={r}><td>{ROLE_TH[r]}</td><td>{x.total}</td><td>{x.waiting}</td><td><b>{x.team}</b></td></tr>); })}</tbody>
        </table></div>
      </section>
      <section className="card">
        <div className="between"><h2>8 สัปดาห์ล่าสุด</h2>
          <span className="row" style={{ gap: 12, fontSize: 12 }}><span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: 'var(--blue-bg)', marginRight: 4 }} />เพิ่มเพื่อน</span><span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: 'var(--blue)', marginRight: 4 }} />ส่งผลงาน</span></span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 8, alignItems: 'end', height: 140 }}>
          {weeks.map(w => (
            <div key={w.label} title={`${w.label}: เพิ่มเพื่อน ${w.follows} · ส่งผลงาน ${w.applied}`} style={{ display: 'flex', gap: 3, alignItems: 'flex-end', height: '100%', justifyContent: 'center' }}>
              <div style={{ width: '40%', height: `${w.follows / max * 100}%`, minHeight: 2, background: 'var(--blue-bg)', borderRadius: '4px 4px 0 0' }} />
              <div style={{ width: '40%', height: `${w.applied / max * 100}%`, minHeight: 2, background: 'var(--blue)', borderRadius: '4px 4px 0 0' }} />
            </div>))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 8 }}>
          {weeks.map((w, i) => <span key={w.label} className="mut" style={{ fontSize: 10, textAlign: 'center' }}>{i === 7 ? 'นี้' : `-${7 - i}`}</span>)}
        </div>
      </section>
    </>
  );
}

/** Team roster: people who passed, searchable by position, with contact and portfolio. */
function Team({ users }: { users: U[] | null }) {
  const [q, setQ] = useState(''); const [role, setRole] = useState('editor');
  if (!users) return <div className="empty">กำลังโหลด…</div>;
  const s = q.trim().toLowerCase();
  const team = users.filter(u => ['approved', 'active'].includes(u.status) && (role === 'all' || u.role === role) &&
    (!s || [u.full_name, u.display_name, u.position, u.phone, u.email].some(x => (x || '').toLowerCase().includes(s))));
  return (
    <>
      <div className="row w" style={{ gap: 8 }}>
        <div className="seg">{[['editor', 'นักตัดต่อ'], ['crew', 'ทีมโปรดักชัน'], ['all', 'ทั้งหมด']].map(([k, l]) => <button key={k} className={role === k ? 'on' : ''} onClick={() => setRole(k)}>{l}</button>)}</div>
        <input className="in-t" style={{ maxWidth: 280 }} placeholder="ค้นหาชื่อ อีเมล เบอร์" value={q} onChange={e => setQ(e.target.value)} />
        <span className="mut" style={{ fontSize: 12 }}>ทีมงานที่ผ่านการคัดเลือกแล้ว · กรอกเลขบัญชีและราคาหลังผ่านจริง · แก้ในตารางแล้วบันทึกอัตโนมัติ · เห็นเฉพาะแอดมิน</span>
      </div>
      {team.length === 0 ? <div className="empty">ยังไม่มีทีมงานที่ผ่านการคัดเลือก{s ? 'ตามคำค้นนี้' : ''}</div> : (
        <section className="card" style={{ padding: 0 }}><div className="tblw"><table className="tbl">
          <thead><tr><th>ทีมงาน</th><th>อีเมล</th><th>ประเภท / ราคา (บาท)</th><th>ธนาคาร</th><th>เลขบัญชี</th><th>สถานะ</th></tr></thead>
          <tbody>{team.map(u => <TeamRow key={u.line_user_id} u={u} />)}</tbody>
        </table></div></section>
      )}
    </>
  );
}

function TeamRow({ u }: { u: U }) {
  const [bank, setBank] = useState(u.bank_name || ''); const [acc, setAcc] = useState(u.bank_account || '');
  const name = u.full_name || u.display_name || 'ไม่ทราบชื่อ';
  const save = (body: Record<string, unknown>) => savePerson(u.line_user_id, body).then(ok => ok && toast('บันทึกแล้ว'));
  return (
    <tr>
      <td><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        {u.picture_url ? <img src={u.picture_url} alt="" className="av" style={{ objectFit: 'cover', width: 36, height: 36 }} /> : <span className="av" style={{ width: 36, height: 36 }}>{name[0]}</span>}
        <div><Link href={`/admin/line/${u.line_user_id}`} style={{ fontWeight: 600, color: 'var(--blue)' }}>{name}</Link>
          <div className="mut" style={{ fontSize: 12 }}>{u.role ? ROLE_TH[u.role] : ''}{u.phone ? ' · ' + u.phone : ''}</div></div></div></td>
      <td style={{ fontSize: 13 }}>{u.email || <span className="mut">–</span>}</td>
      <td>{u.role === 'editor' ? <EditorPrice u={u} /> : <span className="mut">–</span>}</td>
      <td><input className="in-t" style={{ minWidth: 120, fontSize: 13 }} placeholder="เช่น กสิกรไทย" value={bank} onChange={e => setBank(e.target.value)} onBlur={() => bank !== (u.bank_name || '') && save({ bank_name: bank })} aria-label={'ธนาคารของ ' + name} /></td>
      <td><input className="in-t" style={{ minWidth: 140, fontSize: 13 }} inputMode="numeric" placeholder="xxx-x-xxxxx-x" value={acc} onChange={e => setAcc(e.target.value)} onBlur={() => acc !== (u.bank_account || '') && save({ bank_account: acc })} aria-label={'เลขบัญชีของ ' + name} /></td>
      <td><span className={STATUS_CHIP[u.status]}>{STATUS_TH[u.status]}</span></td>
    </tr>);
}

/** Editor type (ทั่วไป 300-500 · After Effects Motion 800-1,500) and the agreed price per piece. */
function EditorPrice({ u, reload }: { u: U; reload?: () => void }) {
  const [type, setType] = useState(u.editor_type || ''); const [rate, setRate] = useState(u.rate ? String(u.rate) : '');
  const t = type ? ED_TYPE[type] : null; const n = Number(rate);
  const out = !!(t && rate && (n < t.min || n > t.max));
  async function saveType(v: string) {
    setType(v);
    const def = v ? ED_TYPE[v].min : null;
    const keep = rate && v && Number(rate) >= ED_TYPE[v].min && Number(rate) <= ED_TYPE[v].max;
    if (!keep) setRate(def ? String(def) : '');
    if (await savePerson(u.line_user_id, { editor_type: v || null, ...(keep ? {} : { rate: def }) })) { toast('บันทึกประเภทแล้ว'); reload?.(); }
  }
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <select className="in-t" style={{ fontSize: 12, padding: '5px 8px', width: 'auto' }} value={type} onChange={e => saveType(e.target.value)} aria-label="ประเภทนักตัดต่อ">
        <option value="">ประเภท…</option>
        <option value="general">ทั่วไป (300-500)</option>
        <option value="motion">AE Motion (800-1,500)</option>
      </select>
      {type && <input className="in-t" style={{ fontSize: 12, padding: '5px 8px', width: 84, borderColor: out ? 'var(--blue)' : undefined }} inputMode="numeric" value={rate}
        onChange={e => setRate(e.target.value.replace(/\D/g, ''))} onBlur={() => rate !== String(u.rate ?? '') && savePerson(u.line_user_id, { rate: rate ? Number(rate) : null }).then(ok => ok && toast('บันทึกราคาแล้ว'))}
        aria-label="ราคาต่อชิ้น (บาท)" title={t ? `ช่วงราคา ${t.min.toLocaleString()}-${t.max.toLocaleString()} บาท` : ''} />}
      {out && <span className="mut" style={{ fontSize: 11 }}>นอกช่วง {t!.min}-{t!.max.toLocaleString()}</span>}
    </div>);
}

