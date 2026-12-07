'use client';
import Link from 'next/link';
import { Fragment, useEffect, useMemo, useState } from 'react';
import AdminShell from '@/components/admin/AdminShell';
import { NOTIFY, ROLE_TH, STATUS_TH, STATUS_CHIP, fmt } from '@/lib/admin-ui';
import { toast } from '@/lib/ui';
import { JOURNEY, alerts, interviewOrder, subStep, teamTurn, thTime } from '@/lib/recruit';

type U = { line_user_id: string; display_name: string; full_name: string; phone: string; email: string; role: string | null; status: string; position: string; portfolio_url: string; following: boolean; last_seen_at: string; applied_at: string | null; created_at: string; status_changed_at: string | null; needs_attention: boolean; attention_note: string; survey: Record<string, string | string[]>; survey_done_at: string | null; picture_url: string; editor_type: 'general' | 'motion' | null; rate: number | null; bank_name: string | null; bank_account: string | null;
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
  const [mode, setMode] = useState<'overview' | 'review' | 'team' | 'all'>('review');
  const [role, setRole] = useState('all'); const [status, setStatus] = useState('all'); const [q, setQ] = useState('');
  const load = () => fetch('/api/admin/line').then(async r => {
    if (r.status === 403 || r.status === 401) { setDenied(true); return; }
    setUsers((await r.json()).users || []);
  });
  useEffect(() => {
    load();
    const f = new URLSearchParams(window.location.search).get('f');
    if (f === 'attention') { setMode('all'); setStatus('attention'); }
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
        <button className={mode === 'team' ? 'on' : ''} onClick={() => setMode('team')}>ทีมงาน</button>
        <button className={mode === 'all' ? 'on' : ''} onClick={() => setMode('all')}>ทั้งหมด</button>
      </div>
      {mode === 'overview' ? <Overview users={users} go={(m, st) => { setMode(m); if (st) setStatus(st); }} />
      : mode === 'team' ? <Team users={users} />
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
        <button className={'btn sm' + (status === 'attention' ? ' p' : '')} onClick={() => setStatus(status === 'attention' ? 'all' : 'attention')}>รอทีมตอบ ({byRole.filter(u => u.needs_attention).length})</button>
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
                  {u.needs_attention && <div style={{ fontSize: 12, color: 'var(--blue)', fontWeight: 600 }} className="ell">● {isProblem(u) ? '' : 'รอทีมตอบ: '}{u.attention_note}</div>}</td>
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
    toast(!r.ok ? (j.error || 'ไม่สำเร็จ') : j.sendError ? `${label} แล้ว แต่ส่ง LINE ไม่สำเร็จ` : body.notify ? `${label} · ส่งใน LINE แล้ว` : `${label} แล้ว`);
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
  const late = inJourney.map(u => ({ u, a: alerts(u) })).filter(x => x.a.length);
  return <>
    {/* Summary strip: 3 tiles in one row; tap one to open its details below. */}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
      {([['late', 'ต้องทำตอนนี้', late.length, late.length ? '#E5484D' : '#12A150', late.length ? 'งานของทีมที่เลยเวลา' : 'ไม่มีงานค้าง', '!'],
         ['lost', 'Lead เสีย', lostRows.length, '#8A8AA3', 'กรอกฟอร์ม แต่ไม่ทัก LINE', '↺'],
         ['settings', 'ตั้งค่า', null, 'var(--blue)', 'Form · เอกสาร · ลิงก์ · Calendly', '⚙']] as [string, string, number | null, string, string, string][]).map(([k, label, n, c, sub, icon]) => {
        const on = panel === k;
        return (
          <button key={k} onClick={() => setPanel(on ? '' : k)} className="card"
            style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer', textAlign: 'left', borderColor: on ? c : undefined, boxShadow: on ? `0 0 0 2px ${c}22` : undefined }}>
            <span style={{ width: 44, height: 44, flex: '0 0 44px', borderRadius: 12, background: c + '18', color: c, display: 'grid', placeItems: 'center', fontSize: 20, fontWeight: 800 }}>{icon}</span>
            <span style={{ minWidth: 0, flex: 1 }}>
              <b style={{ display: 'block', fontSize: 14 }}>{label}</b>
              <span className="mut ell" style={{ display: 'block', fontSize: 12 }}>{sub}</span>
            </span>
            {n !== null && <span style={{ fontSize: 28, fontWeight: 800, color: c, lineHeight: 1 }}>{n}</span>}
            <span className="mut" style={{ fontSize: 12 }}>{on ? '▲' : '▼'}</span>
          </button>);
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
    {panel === 'settings' && <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}><RecruitSettings /><FormSheet /><Docs /></div>}
    {/* One row per stage (top → bottom) · drag a card onto another row to move it. */}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {JOURNEY.map(st => {
        let list = inJourney.filter(u => u.status === st.key);
        list = st.key === 'interview' ? list.sort(interviewOrder)
          : list.sort((a, b) => (a.status_changed_at || a.applied_at || '').localeCompare(b.status_changed_at || b.applied_at || ''));
        const total = list.length;
        if (st.key === 'active') list = list.reverse().slice(0, 8);
        return (
          <section key={st.key} onDragOver={e => { e.preventDefault(); setOver(st.key); }} onDragLeave={() => setOver(o => o === st.key ? '' : o)}
            onDrop={e => { e.preventDefault(); setOver(''); const id = e.dataTransfer.getData('text/plain'); const u = users.find(x => x.line_user_id === id); if (u) dropTo(u, st.key); }}
            style={{ background: over === st.key ? '#E8E6FF' : 'var(--soft)', outline: over === st.key ? '2px dashed var(--blue)' : 'none', borderRadius: 14, padding: 12,
              display: 'grid', gridTemplateColumns: '170px 1fr', gap: 12, alignItems: 'start' }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', position: 'sticky', top: 8 }}>
              <span style={{ width: 30, height: 30, flex: '0 0 30px', borderRadius: 30, display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 14,
                background: total || (st.key === 'applied' && formRowsNew.length) ? 'var(--blue)' : '#E5E5EF', color: total || (st.key === 'applied' && formRowsNew.length) ? '#fff' : '#8A8AA3' }}>{st.no}</span>
              <div style={{ minWidth: 0 }}>
                <b style={{ display: 'block', fontSize: 14, lineHeight: 1.25 }}>{st.title}</b>
                <span className="mut" style={{ fontSize: 12 }}>{total + (st.key === 'applied' ? formRowsNew.length : 0)} คน</span>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8, alignItems: 'start', minWidth: 0 }}>
            {st.key === 'applied' && formRowsNew.map(r => (
              <article key={'f' + r.ts} className="card" style={{ padding: 12, gap: 6, borderStyle: 'dashed' }}>
                <div style={{ minWidth: 0 }}>
                  {r.matched ? <Link href={`/admin/line/${r.matched.id}`} className="ell" style={{ fontWeight: 700, color: 'var(--ink)', display: 'block', fontSize: 14 }}>{r.name || r.matched.name}</Link>
                    : <b className="ell" style={{ display: 'block', fontSize: 14 }}>{r.name || r.email || 'ไม่ทราบชื่อ'}</b>}
                  <span className="mut" style={{ fontSize: 11 }}>Google Form · {fmt(new Date(r.ts).toISOString())}</span>
                </div>
                {/^https?:/.test(r.portfolio) && <a href={r.portfolio} target="_blank" rel="noreferrer" className="ell" style={{ color: 'var(--blue)', fontWeight: 600, fontSize: 12 }}>▶ ดูผลงาน</a>}
                <Missing list={[!r.name && 'ชื่อ', !r.email && 'อีเมล', !r.phone && 'เบอร์โทร', !/^https?:/.test(r.portfolio) && 'ลิงก์ผลงาน']} />
                {!(r.matched || suggest(r)) && <span className="mut" style={{ fontSize: 11 }}>ยังไม่เจอแชท LINE{r.mailed ? ` · ส่งอีเมลตาม ${r.mailed} ครั้ง` : ''}</span>}
                <div className="row w" style={{ gap: 6 }}>
                  {(r.matched || suggest(r)) && <button className="btn p sm" disabled={!!busy} onClick={() => confirmForm(r)}>✓ ยืนยันผลงาน</button>}
                  {!(r.matched || suggest(r)) && <button className="btn sm" disabled={!!busy} onClick={() => followUp(r)}>Follow up</button>}
                  <button className="btn sm ghost" disabled={!!busy} onClick={() => rejectForm(r)}>ปฏิเสธ</button>
                </div>
              </article>))}
            {list.length === 0 && !(st.key === 'applied' && formRowsNew.length) ? <span className="mut" style={{ fontSize: 12, padding: '6px 2px' }}>ว่าง</span>
              : list.map((u, i) => {
                // Interview column: "นัดแล้ว" first, then "ยังไม่ได้นัดใหม่" (no-show), then "ยังไม่นัด".
                const grp = (x: U) => x.interview_at ? 'นัดแล้ว' : (x.no_show_count || 0) > 0 ? 'ยังไม่ได้นัดใหม่' : 'ยังไม่นัด';
                const head = st.key === 'interview' && (i === 0 || grp(list[i - 1]) !== grp(u));
                return <Fragment key={u.line_user_id}>
                  {head && <span className="mut" style={{ fontSize: 11, fontWeight: 700, padding: '4px 2px 0', gridColumn: '1 / -1' }}>{grp(u)}</span>}
                  <JourneyCard u={u} n={st.key === 'interview' ? i + 1 : 0} busy={!!busy} act={act} move={move} reload={reload} />
                </Fragment>;
              })}
            </div>
          </section>);
      })}
    </div>
  </>;
}

const toLocalInput = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocalInput = (v: string) => v ? new Date(v).toISOString() : null;

/** One applicant: a single summary line (order · name · time/sub-step) → tap to open the action buttons. */
function JourneyCard({ u, n, busy, act, move, reload }: { u: U; n: number; busy: boolean;
  act: (u: U, body: Record<string, unknown>, label: string, ask?: string) => void;
  move: (u: U, status: string, label: string, extra?: Record<string, unknown>, ask?: string) => void; reload: () => void }) {
  const name = u.full_name || u.display_name || 'ไม่ทราบชื่อ';
  const a = alerts(u); const turn = teamTurn(u);
  const [form, setForm] = useState<'' | 'time' | 'trial'>('');
  const [iv, setIv] = useState(toLocalInput(u.interview_at)); const [meet, setMeet] = useState(u.interview_join_url || '');
  const [rate, setRate] = useState(u.rate ? String(u.rate) : ''); const [scopeName, setScopeName] = useState('');
  async function uploadScope(f?: File) {
    if (!f) return;
    const fd = new FormData(); fd.append('file', f);
    const r = await fetch(`/api/admin/line/${u.line_user_id}/scope`, { method: 'POST', body: fd });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setScopeName('✓ ' + f.name); toast(r.ok ? 'อัปโหลด Workscope แล้ว' : j.error || 'อัปโหลดไม่สำเร็จ');
  }
  const [brief, setBrief] = useState(u.trial_brief || '');
  const [due, setDue] = useState(toLocalInput(u.trial_due_at) || toLocalInput(new Date(Date.now() + 3 * DAY).toISOString()));
  const sendTrial = (resend: boolean) => {
    if (!brief.trim()) { toast('ใส่โจทย์งานทดลองก่อน'); return; }
    const body = { trial_brief: brief, trial_due_at: fromLocalInput(due), notify: resend && u.trial_sent_at ? `โจทย์ผลงานทดลอง (ส่งอีกครั้ง) สำหรับคุณ${name}` : NOTIFY.trial(name, u.role) };
    act(u, resend ? { ...body, step: 'trial_resend' } : { ...body, status: 'trial' }, resend ? 'ส่งโจทย์ซ้ำ' : 'ส่งโจทย์ทดลอง');
  };
  const no = (label = 'ไม่ผ่าน') => <button className="btn sm ghost" style={{ whiteSpace: 'normal', height: 'auto' }} disabled={busy} onClick={() => move(u, 'rejected', label, {}, `${label} และแจ้ง ${name} ทาง LINE?`)}>{label}</button>;
  const B = (label: string, onClick: () => void, primary = false, disabled = false) =>
    <button className={'btn sm' + (primary ? ' p' : '')} style={{ whiteSpace: 'normal', height: 'auto', minHeight: 30, lineHeight: 1.25, padding: '6px 10px', textAlign: 'center' }} disabled={busy || disabled} onClick={onClick}>{label}</button>;
  const line = u.status === 'interview' && u.interview_at ? thTime(u.interview_at) : subStep(u);
  return (
    <details className="card" open={turn && u.status !== 'active'} draggable onDragStart={e => { e.dataTransfer.setData('text/plain', u.line_user_id); e.dataTransfer.effectAllowed = 'move'; }}
      style={{ padding: 8, gap: 6, cursor: 'grab', minWidth: 0, borderColor: a.length ? '#E5484D' : undefined }}>
      <summary style={{ listStyle: 'none', cursor: 'pointer', display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
        {n > 0 && <b style={{ fontSize: 12, color: 'var(--blue)', minWidth: 20 }}>#{n}</b>}
        {u.picture_url ? <img src={u.picture_url} alt="" className="av" style={{ objectFit: 'cover', width: 22, height: 22, flex: '0 0 22px' }} /> : <span className="av" style={{ width: 22, height: 22, flex: '0 0 22px' }}>{name[0]}</span>}
        <div style={{ minWidth: 0, flex: 1 }}>
          <b className="ell" style={{ display: 'block', fontSize: 13 }}>{name}</b>
          <span className="ell" style={{ fontSize: 11, display: 'block', color: a.length ? '#E5484D' : 'var(--mut, #8A8AA3)' }}>{a[0]?.text || line}</span>
        </div>
      </summary>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
        <div className="row w" style={{ gap: 10, fontSize: 12 }}>
          <Link href={`/admin/line/${u.line_user_id}`} style={{ color: 'var(--blue)', fontWeight: 600 }}>รายละเอียด</Link>
          {u.portfolio_url && <a href={u.portfolio_url} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)', fontWeight: 600 }}>ผลงาน</a>}
          {u.trial_url && <a href={u.trial_url} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)', fontWeight: 600 }}>งานทดลอง</a>}
        </div>

        {u.status === 'applied' && <div className="row w" style={{ gap: 6 }}>
          {B('✓ อนุมัติ', () => move(u, 'interview', 'อนุมัติ → นัดสัมภาษณ์'), true)}{no('ปฏิเสธ')}</div>}

        {u.status === 'interview' && <>
          {form === 'time' && <>
            <input type="datetime-local" className="in-t" value={iv} onChange={e => setIv(e.target.value)} />
            <input className="in-t" placeholder="ลิงก์ Google Meet" value={meet} onChange={e => setMeet(e.target.value)} />
            {B('บันทึก', () => { act(u, { interview_at: fromLocalInput(iv), interview_join_url: meet, step: 'interview_time' }, 'บันทึกเวลานัด'); setForm(''); }, true, !iv)}</>}
          {form === 'trial' && <>
            <textarea className="in-t" rows={3} value={brief} onChange={e => setBrief(e.target.value)} placeholder="โจทย์ + ลิงก์ฟุตเทจ" />
            <input type="datetime-local" className="in-t" value={due} onChange={e => setDue(e.target.value)} title="กำหนดส่ง" />
            {B('ส่งโจทย์ทาง LINE', () => sendTrial(false), true)}</>}
          {!form && <div className="row w" style={{ gap: 6 }}>
            {B('✓ เสร็จสิ้น พร้อมส่งผลงานทดลอง', () => setForm('trial'), true)}
            {u.interview_at && t0(u.interview_at) < Date.now()
              ? B('ไม่มาตามนัด', () => act(u, { step: 'no_show', notify: NOTIFY.no_show(name) }, 'ส่งลิงก์นัดใหม่', `${name} ไม่มาตามนัด · ส่งลิงก์นัดใหม่ทาง LINE?`))
              : B(u.interview_at ? 'แก้เวลา / Meet' : 'ใส่เวลานัด', () => setForm('time'))}
            {no()}</div>}</>}

        {u.status === 'trial' && <div className="row w" style={{ gap: 6 }}>
          {B('✓ อนุมัติ', () => move(u, 'offer', 'อนุมัติผลงานทดลอง', {}, `อนุมัติผลงานทดลองของ ${name} และแจ้งทาง LINE?`), true)}
          {no('ปฏิเสธ')}</div>}

        {u.status === 'offer' && <>
          {(!u.offer_sent_at || u.offer_answer === 'talk') ? <>
            <input className="in-t" inputMode="numeric" value={rate} onChange={e => setRate(e.target.value.replace(/\D/g, ''))} placeholder="เรทราคา (บาท/ชิ้น)" />
            <label className="btn sm" style={{ cursor: 'pointer', whiteSpace: 'normal', height: 'auto', padding: '6px 10px' }}>
              {scopeName || (u.offer_scope_path ? '✓ Workscope.pdf (เปลี่ยนไฟล์)' : '+ อัปโหลด Workscope (PDF)')}
              <input type="file" accept="application/pdf" hidden onChange={e => uploadScope(e.target.files?.[0])} /></label>
            {B(u.offer_sent_at ? 'ส่งรายละเอียดใหม่' : 'ส่งทาง LINE', () => act(u, { step: u.offer_sent_at ? 'offer_resend' : 'offer_send', rate: Number(rate), notify: NOTIFY.offer_send(name) }, 'ส่งรายละเอียดงาน', `ส่ง Workscope + เรท ${Number(rate).toLocaleString('th-TH')} บาท/ชิ้น ให้ ${name}?`), true, !rate || !(u.offer_scope_path || scopeName))}
          </> : <span className="mut" style={{ fontSize: 11 }}>ส่งแล้ว {fmt(u.offer_sent_at)} · {u.rate?.toLocaleString('th-TH')} บาท/ชิ้น</span>}
          <div className="row w" style={{ gap: 6 }}>
            {u.offer_sent_at && B('ตกลงแล้ว', () => move(u, 'onboarding', 'ตกลงรายละเอียดงาน · ส่งเอกสาร', {}, `ยืนยันแทนว่า ${name} ตกลงแล้ว และส่งเอกสาร?`))}
            {no('ยกเลิก')}</div></>}

        {u.status === 'onboarding' && <div className="row w" style={{ gap: 6 }}>
          {B('✓ ยืนยันตัวตน · เสร็จสิ้น', () => move(u, 'approved', 'ยืนยันตัวตน · ส่งการ์ดต้อนรับ', {}, `เอกสารของ ${name} ครบ ยืนยันตัวตน และส่งการ์ดต้อนรับ?`), true)}
          {B('ขอเอกสารเพิ่ม', () => act(u, { step: 'docs_more', notify: NOTIFY.docs_more(name) }, 'ขอเอกสารเพิ่ม', `ขอเอกสารเพิ่มจาก ${name}?`))}</div>}

        {u.status === 'approved' && <div className="row w" style={{ gap: 6 }}>
          {B('✓ เข้า ClickUp แล้ว', () => move(u, 'active', 'พร้อมรับงาน', {}, `เพิ่ม ${name} เข้า ClickUp แล้ว และแจ้งว่าพร้อมรับงาน?`), true)}
          {B('ส่งการ์ดซ้ำ', () => act(u, { step: 'welcome_resend', notify: NOTIFY.approved(name, u.role) }, 'ส่งการ์ดต้อนรับซ้ำ'))}</div>}
      </div>
    </details>);
}
const t0 = (s: string) => +new Date(s);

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
        {tile('รอทีมตอบในแชท', attention.length, 'คำถามที่น้องฮูสส่งต่อ', () => go('all', 'attention'), attention.length > 0)}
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

