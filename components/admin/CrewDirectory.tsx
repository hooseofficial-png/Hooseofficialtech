'use client';
import { useEffect, useMemo, useState } from 'react';
import { Grid, Tile } from '@/components/admin/AdminShell';

type P = { source: 'account' | 'crew_list' | 'line_oa'; person_key: string; name: string | null; email: string | null; phone: string | null; line_id: string | null; company: string | null;
  positions: string[]; projects: number; project_names: string | null; last_project_date: string | null; line_user_id: string | null; line_following: boolean; created_at: string };
const SRC: Record<P['source'], string> = { account: 'บัญชีเว็บ', crew_list: 'รายชื่อในโปรเจกต์', line_oa: 'LINE OA' };
const NO_POS = 'ยังไม่ระบุตำแหน่ง';

/** ทีมงานโปรดักชั่น (in รับสมัคร): crew directory — who we have, by position, and who LINE OA can reach (for future Open Calls by position). */
export default function CrewDirectory() {
  const [rows, setRows] = useState<P[] | null>(null); const [err, setErr] = useState('');
  const [pos, setPos] = useState(''); const [q, setQ] = useState(''); const [reach, setReach] = useState<'all' | 'line' | 'noline'>('all');
  useEffect(() => { fetch('/api/admin/crew').then(async r => { if (!r.ok) { setErr('โหลดรายชื่อไม่สำเร็จ'); return; } setRows((await r.json()).people || []); }); }, []);

  const byPos = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows || []) for (const p of r.positions.length ? r.positions : [NO_POS]) m.set(p, (m.get(p) || 0) + 1);
    return [...m.entries()].sort((a, b) => (a[0] === NO_POS ? 1 : b[0] === NO_POS ? -1 : b[1] - a[1]));
  }, [rows]);
  const shown = (rows || []).filter(r =>
    (!pos || (pos === NO_POS ? !r.positions.length : r.positions.includes(pos)))
    && (reach === 'all' || (reach === 'line' ? r.line_following : !r.line_following))
    && (!q || [r.name, r.email, r.phone, r.company, r.project_names, ...r.positions].join(' ').toLowerCase().includes(q.toLowerCase())));
  const reachable = (rows || []).filter(r => r.line_following).length;

  function csv() {
    const head = ['ชื่อ', 'ตำแหน่ง', 'โทร', 'อีเมล', 'LINE ID', 'บริษัท', 'จำนวนโปรเจกต์', 'โปรเจกต์', 'ส่งหาทาง LINE OA ได้', 'ที่มา'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const body = shown.map(r => [r.name, r.positions.join(' / '), r.phone, r.email, r.line_id, r.company, r.projects, r.project_names, r.line_following ? 'ได้' : 'ไม่ได้', SRC[r.source]].map(esc).join(','));
    const url = URL.createObjectURL(new Blob(['\ufeff' + [head.map(esc).join(','), ...body].join('\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `crew-${pos || 'all'}.csv`; a.click(); URL.revokeObjectURL(url);
  }

  return (
    <>
      {err ? <div className="notice"><span>{err}</span></div> : !rows ? <div className="empty">กำลังโหลด…</div> : <>
        <Grid>
          <Tile label="ทีมงานทั้งหมด" value={rows.length} sub="บัญชีที่ใช้งานจริง มีชื่อและอีเมลติดต่อได้" />
          <Tile label="ส่งหาทาง LINE OA ได้" value={reachable} sub="เชื่อม LINE และยังเป็นเพื่อน OA" hot={reachable > 0} onClick={() => setReach('line')} />
          <Tile label="ยังส่งทาง LINE ไม่ได้" value={rows.length - reachable} sub="ยังไม่เชื่อม LINE OA" onClick={() => setReach('noline')} />
          <Tile label="ตำแหน่ง" value={byPos.filter(([p]) => p !== NO_POS).length} sub="จำนวนตำแหน่งที่มีคน" />
        </Grid>

        <div className="row w" style={{ gap: 6 }}>
          <button className={'btn sm' + (pos === '' ? ' p' : ' ghost')} onClick={() => setPos('')}>ทุกตำแหน่ง · {rows.length}</button>
          {byPos.map(([p, n]) => <button key={p} className={'btn sm' + (pos === p ? ' p' : ' ghost')} onClick={() => setPos(pos === p ? '' : p)}>{p} · {n}</button>)}
        </div>

        <div className="row w" style={{ gap: 8, alignItems: 'center' }}>
          <input className="in-t" style={{ flex: '1 1 260px', height: 38 }} value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นหา ชื่อ เบอร์ อีเมล บริษัท โปรเจกต์" />
          <div className="seg">
            <button className={reach === 'all' ? 'on' : ''} onClick={() => setReach('all')}>ทั้งหมด</button>
            <button className={reach === 'line' ? 'on' : ''} onClick={() => setReach('line')}>ส่ง LINE ได้</button>
            <button className={reach === 'noline' ? 'on' : ''} onClick={() => setReach('noline')}>ยังไม่เชื่อม LINE</button>
          </div>
          <button className="btn sm" onClick={csv} disabled={!shown.length}>ดาวน์โหลด CSV ({shown.length})</button>
        </div>

        <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="tbl" style={{ width: '100%', fontSize: 13 }}>
            <thead><tr><th style={{ textAlign: 'left' }}>ชื่อ</th><th style={{ textAlign: 'left' }}>ตำแหน่ง</th><th style={{ textAlign: 'left' }}>ติดต่อ</th><th style={{ textAlign: 'left' }}>โปรเจกต์</th><th style={{ textAlign: 'left' }}>LINE OA</th><th style={{ textAlign: 'left' }}>ที่มา</th></tr></thead>
            <tbody>
              {shown.map(r => <tr key={r.person_key}>
                <td><b>{r.name || '–'}</b>{r.company && <div className="mut" style={{ fontSize: 12 }}>{r.company}</div>}</td>
                <td>{r.positions.length ? r.positions.join(' · ') : <span className="mut">{NO_POS}</span>}</td>
                <td style={{ fontSize: 12 }}>{[r.phone, r.email, r.line_id && 'LINE: ' + r.line_id].filter(Boolean).map(x => <div key={String(x)}>{x}</div>)}{!r.phone && !r.email && !r.line_id && <span className="mut">–</span>}</td>
                <td style={{ fontSize: 12 }}>{r.projects ? <><b>{r.projects}</b> <span className="mut">{r.project_names}</span></> : <span className="mut">–</span>}</td>
                <td>{r.line_following ? <span style={{ color: 'var(--blue)', fontWeight: 600 }}>✓ ส่งได้</span> : <span className="mut">{r.line_user_id ? 'บล็อก / เลิกติดตาม' : 'ยังไม่เชื่อม'}</span>}</td>
                <td className="mut" style={{ fontSize: 12 }}>{SRC[r.source]}</td>
              </tr>)}
              {!shown.length && <tr><td colSpan={6} className="empty">ไม่พบรายชื่อ</td></tr>}
            </tbody>
          </table>
        </div>
      </>}
    </>
  );
}
