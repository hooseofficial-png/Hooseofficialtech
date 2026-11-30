'use client';
import { useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';

// Landing page of the "สร้างบัญชีกองถ่าย HOOSE" button in LINE.
// Not signed in → sign-up (then back here). Signed in → link this account to the LINE chat.
export default function LinkLine() {
  const [state, setState] = useState<'working' | 'done' | 'error'>('working');
  const [msg, setMsg] = useState(''); const [email, setEmail] = useState(''); const [team, setTeam] = useState(''); const [home, setHome] = useState('/'); const [editor, setEditor] = useState(false);
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const t = qs.get('t') || ''; const staff = qs.get('staff') === '1';
    const back = encodeURIComponent('/line/link' + window.location.search);
    (async () => {
      const { data: { session } } = await sb().auth.getSession();
      if (!session) {
        window.location.href = '/login?' + (staff ? '' : 'mode=signup&') + 'next=' + back;
        return;
      }
      const r = await fetch('/api/line/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t, staff }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { window.location.href = '/login?next=' + back; return; }
      if (!r.ok) { setMsg(j.error || 'เชื่อมบัญชีไม่สำเร็จ'); setState('error'); return; }
      setEmail(j.email || ''); setTeam(j.team || ''); setHome(j.home || '/'); setEditor(j.role === 'editor'); setState('done');
      // Straight to the right home: editors → งานตัดของฉัน, production crew → projects.
      setTimeout(() => { window.location.href = j.home || '/'; }, 1800);
    })();
  }, []);
  return (
    <main className="wrap" style={{ maxWidth: 480, paddingTop: 40 }}>
      <div style={{ background: 'var(--blue)', color: '#fff', borderRadius: 14, padding: '14px 16px' }}>
        <div style={{ fontWeight: 700, letterSpacing: '.08em', fontSize: 13 }}>HOOSE</div>
        <div style={{ fontWeight: 700, fontSize: 18, marginTop: 4 }}>บัญชี HOOSE</div>
      </div>
      <section className="card" style={{ gap: 10 }}>
        {state === 'working' && <span className="mut">กำลังเชื่อมบัญชีกับ LINE…</span>}
        {state === 'done' && <>
          <b style={{ fontSize: 16 }}>บัญชีของคุณพร้อมแล้ว 🎉</b>
          {team && <span style={{ alignSelf: "flex-start", background: "#EEF0FF", color: "var(--blue)", borderRadius: 999, padding: "4px 12px", fontSize: 13, fontWeight: 600 }}>สังกัด: {team}</span>}
          <span className="mut">เชื่อม LINE กับบัญชี {email || 'HOOSE'} แล้ว {editor ? 'กำลังพาไปหน้างานตัดของฉัน…' : 'กำลังพาไปหน้าโปรเจกต์ของคุณ…'}</span>
          <a className="btn" href={home}>{editor ? 'ไปหน้างานตัดของฉัน' : 'เข้าแอป HOOSE'}</a>
        </>}
        {state === 'error' && <><b>ยังเชื่อมบัญชีไม่ได้</b><span className="mut">{msg}</span>
          <button className="btn" onClick={async () => { await sb().auth.signOut(); window.location.reload(); }}>เข้าสู่ระบบด้วยบัญชีอื่น</button></>}
      </section>
    </main>
  );
}
