import { sbAdmin } from '@/lib/supabase/server';
import { getSetting } from '@/lib/settings';
import { verifyOffer } from '@/lib/line';
import { DEFAULT_LETTER, LETTER_KEY, fillLetter, letterNo } from '@/lib/offer-letter';
import OfferAnswer from './OfferAnswer';

// Official offer letter for one applicant (link sent on LINE in stage 4). Read-only letter + accept / decline.
export const dynamic = 'force-dynamic';
export const metadata = { title: 'HOOSE · Official Letter', robots: { index: false } };

export default async function OfferPage({ params }: { params: { token: string } }) {
  const id = verifyOffer(params.token);
  const db = sbAdmin();
  const { data: u } = id ? await db.from('line_users').select('line_user_id, full_name, display_name, editor_type, rate, offer_scope, offer_sent_at, offer_answer, status').eq('line_user_id', id).maybeSingle() : { data: null };
  if (!u || !u.offer_sent_at) return <main style={{ padding: 40, fontFamily: 'sans-serif', textAlign: 'center' }}>ไม่พบเอกสาร หรือลิงก์หมดอายุ</main>;
  const tpl = (await getSetting(db, LETTER_KEY)) || DEFAULT_LETTER;
  const data = { name: u.full_name || u.display_name || '', editor_type: u.editor_type, rate: u.rate, scope: u.offer_scope, sent_at: u.offer_sent_at, id: u.line_user_id };
  const body = fillLetter(tpl, data);
  const dateTh = new Date(u.offer_sent_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });
  return (
    <main style={{ background: '#F2F2F7', minHeight: '100vh', padding: '24px 12px', fontFamily: 'var(--font, system-ui), sans-serif', color: '#0E0E1A' }}>
      <style>{`@media print { .noprint { display: none !important } main { background: #fff !important; padding: 0 !important } .paper { box-shadow: none !important; margin: 0 !important } }`}</style>
      <article className="paper" style={{ maxWidth: 760, margin: '0 auto', background: '#fff', borderRadius: 8, boxShadow: '0 2px 18px rgba(0,0,0,.08)', padding: '48px 56px' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '3px solid #0D00FF', paddingBottom: 16, marginBottom: 28 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/hoose-logo.png" alt="HOOSE" style={{ height: 42 }} />
          <div style={{ textAlign: 'right', fontSize: 13, lineHeight: 1.6 }}>
            <b>HOOSE Official</b><br />เลขที่ {letterNo(data)}<br />วันที่ {dateTh}
          </div>
        </header>
        <div style={{ whiteSpace: 'pre-wrap', fontSize: 15.5, lineHeight: 1.85 }}>{body}</div>
        <div className="noprint" style={{ marginTop: 36, borderTop: '1px solid #E5E5EF', paddingTop: 20 }}>
          <OfferAnswer token={params.token} initial={u.status === 'offer' ? (u.offer_answer || '') : 'closed'} />
        </div>
      </article>
    </main>
  );
}
