'use client';
import { useEffect, useState } from 'react';
import AdminShell, { Grid, Tile } from '@/components/admin/AdminShell';
import { toast } from '@/lib/ui';

type L = { code: string; line_user_id: string; name: string; editor_type: string | null; rate: number | null; pdf_path: string; test: boolean; sent_at: string; opened_at: string | null; answer: string | null; answered_at: string | null };
type F = { path: string; size: number; updated_at: string | null };
const th = (s: string | null) => s ? new Date(s).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';
const kb = (n: number) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const open = (path: string, dl = false) => `/api/admin/files/open?path=${encodeURIComponent(path)}${dl ? '&dl=1' : ''}`;
const FOLDER: Record<string, string> = { letters: 'Official Letter', backups: 'Backup', docs: 'เอกสารให้เซ็น', scopes: 'รายละเอียดงาน (แนบ)' };

/** Files: every Official Letter (open / download, never expires for admins) and all stored files, with a one-click ZIP backup. */
export default function Files() {
  const [d, setD] = useState<{ letters: L[]; files: F[]; docNames: Record<string, string>; letterDays: number } | null>(null); const [denied, setDenied] = useState(false);
  const [tab, setTab] = useState<'letters' | 'all'>('letters'); const [q, setQ] = useState(''); const [tests, setTests] = useState(false); const [busy, setBusy] = useState(false);
  const load = () => fetch('/api/admin/files').then(async r => { if (r.status === 401 || r.status === 403) { setDenied(true); return; } setD(await r.json()); });
  useEffect(() => { load(); }, []);

  async function backup() {
    setBusy(true);
    const r = await fetch('/api/admin/files/backup', { method: 'POST' }); const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok || !j.url) { toast(j.error || 'Backup ไม่สำเร็จ'); return; }
    toast(`Backup แล้ว ${j.files} ไฟล์ · ${kb(j.bytes)}`); window.location.href = j.url; load();
  }

  const days = d?.letterDays || 7;
  const live = (l: L) => Date.now() - +new Date(l.sent_at) <= days * 864e5;
  const letters = (d?.letters || []).filter(l => (tests || !l.test) && (!q || (l.name + l.code).toLowerCase().includes(q.toLowerCase())));
  const files = (d?.files || []).filter(f => !q || (f.path + ' ' + (d?.docNames[f.path] || '')).toLowerCase().includes(q.toLowerCase()));
  const backups = (d?.files || []).filter(f => f.path.startsWith('backups/')).sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  const real = (d?.letters || []).filter(l => !l.test);

  return (
    <AdminShell title="ไฟล์" denied={denied}>
      {!d ? <div className="empty">กำลังโหลด…</div> : <>
        <Grid>
          <Tile label="Official Letter ที่ส่งจริง" value={real.length} sub={`ลิงก์ผู้สมัครเปิดได้ ${days} วันหลังส่ง`} />
          <Tile label="ลิงก์ยังเปิดได้" value={real.filter(live).length} sub="สำหรับผู้สมัคร" />
          <Tile label="ไฟล์ทั้งหมด" value={d.files.length} sub={kb(d.files.reduce((s, f) => s + f.size, 0))} onClick={() => setTab('all')} />
          <Tile label="Backup ล่าสุด" value={backups[0] ? th(backups[0].updated_at) : 'ยังไม่มี'} sub={`${backups.length} ชุด`} hot={!backups.length} />
        </Grid>

        <div className="row w" style={{ gap: 8, alignItems: 'center' }}>
          <div className="seg">
            <button className={tab === 'letters' ? 'on' : ''} onClick={() => setTab('letters')}>Official Letter</button>
            <button className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>ไฟล์ทั้งหมด</button>
          </div>
          <input className="in-t" style={{ flex: '1 1 220px', height: 38 }} value={q} onChange={e => setQ(e.target.value)} placeholder={tab === 'letters' ? 'ค้นหาชื่อ หรือรหัส' : 'ค้นหาชื่อไฟล์'} />
          {tab === 'letters' && <label className="row" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={tests} onChange={e => setTests(e.target.checked)} />แสดงฉบับทดสอบ</label>}
          <button className="btn sm p" onClick={backup} disabled={busy}>{busy ? 'กำลัง Backup…' : 'Backup ทั้งหมด (ZIP)'}</button>
        </div>

        {tab === 'letters' ? <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="tbl"><thead><tr><th>ผู้รับ</th><th>ส่งเมื่อ</th><th>ลิงก์ผู้สมัคร</th><th>เปิดอ่าน</th><th>คำตอบ</th><th /></tr></thead><tbody>
            {letters.map(l => <tr key={l.code}>
              <td><b>{l.name || '–'}</b>{l.test && <span className="mut"> · ทดสอบ</span>}<div className="mut" style={{ fontSize: 12 }}>{l.code}{l.rate ? ` · ${l.rate.toLocaleString('th-TH')} บาท/ชิ้น` : ''}</div></td>
              <td style={{ fontSize: 12 }}>{th(l.sent_at)}</td>
              <td style={{ fontSize: 12 }}>{live(l) ? <span style={{ color: 'var(--blue)', fontWeight: 600 }}>เปิดได้ถึง {th(new Date(+new Date(l.sent_at) + days * 864e5).toISOString())}</span> : <span className="mut">หมดอายุแล้ว</span>}</td>
              <td style={{ fontSize: 12 }}>{l.opened_at ? th(l.opened_at) : <span className="mut">ยังไม่เปิด</span>}</td>
              <td style={{ fontSize: 12 }}>{l.answer === 'accepted' ? '✓ ตกลง' : l.answer === 'declined' ? 'ปฏิเสธ' : <span className="mut">–</span>}</td>
              <td><div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                <a className="btn sm" href={open(l.pdf_path)} target="_blank" rel="noreferrer">เปิดดู</a>
                <a className="btn sm ghost" href={open(l.pdf_path, true)}>ดาวน์โหลด</a></div></td>
            </tr>)}
            {!letters.length && <tr><td colSpan={6} className="empty">ไม่พบเอกสาร</td></tr>}
          </tbody></table></div>
        : <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="tbl"><thead><tr><th>ไฟล์</th><th>หมวด</th><th>ขนาด</th><th>อัปเดต</th><th /></tr></thead><tbody>
            {files.map(f => <tr key={f.path}>
              <td><b className="ell" style={{ maxWidth: 360, display: 'inline-block' }}>{d.docNames[f.path] || f.path.split('/').pop()}</b></td>
              <td className="mut" style={{ fontSize: 12 }}>{f.path.includes('/') ? FOLDER[f.path.split('/')[0]] || f.path.split('/')[0] : d.docNames[f.path] ? 'เอกสารให้เซ็น' : 'อื่นๆ'}</td>
              <td style={{ fontSize: 12 }}>{kb(f.size)}</td>
              <td style={{ fontSize: 12 }}>{th(f.updated_at)}</td>
              <td><div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                {!f.path.endsWith('.zip') && <a className="btn sm" href={open(f.path)} target="_blank" rel="noreferrer">เปิดดู</a>}
                <a className="btn sm ghost" href={open(f.path, true)}>ดาวน์โหลด</a></div></td>
            </tr>)}
            {!files.length && <tr><td colSpan={5} className="empty">ไม่พบไฟล์</td></tr>}
          </tbody></table></div>}
      </>}
    </AdminShell>
  );
}
