import type { SupabaseClient } from '@supabase/supabase-js';
import { getSetting } from './settings';

// Editor applications come from the Google Form; its responses sheet is read through a small
// Apps Script web app on that sheet (read only, guarded by a key). Settings: gform_url, gform_key.

export type FormRow = {
  ts: number;               // submitted at (ms)
  name: string; email: string; phone: string; portfolio: string;
  answers: { q: string; a: string }[];
};

const pick = (headers: string[], tests: RegExp[], skip: RegExp[] = []) => {
  for (const t of tests) {
    const i = headers.findIndex(h => t.test(h.trim()) && !skip.some(s => s.test(h)));
    if (i >= 0) return i;
  }
  return -1;
};
const firstUrl = (s: string) => (s.match(/https?:\/\/[^\s,]+/) || [''])[0] || s.trim();

/** Recent responses, newest first. ok=false when not set up or the sheet can't be reached. */
export async function formRows(db: SupabaseClient): Promise<{ ok: boolean; configured: boolean; rows: FormRow[]; error?: string }> {
  const [url, key] = await Promise.all([getSetting(db, 'gform_url'), getSetting(db, 'gform_key')]);
  if (!url || !key) return { ok: false, configured: false, rows: [] };
  try {
    const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(key), { cache: 'no-store', redirect: 'follow' });
    const j = await r.json() as { headers?: string[]; rows?: string[][]; ts?: number[]; error?: string };
    if (!r.ok || j.error || !j.headers) return { ok: false, configured: true, rows: [], error: j.error === 'key' ? 'รหัสเชื่อมต่อไม่ตรงกับในสคริปต์' : (j.error || `HTTP ${r.status}`) };
    const h = j.headers;
    const iName = pick(h, [/^ชื่อ\s*-?\s*นามสกุล/, /^ชื่อ$/, /^ชื่อ/, /name/i], [/เล่น/]);
    const iMail = pick(h, [/อีเมลติดต่อ/, /^อีเมล/, /email/i]);
    const iPhone = pick(h, [/เบอร์/, /โทร/, /phone/i]);
    const iWork = pick(h, [/ผลงาน/, /portfolio/i]);
    const rows: FormRow[] = (j.rows || []).map((row, n) => ({
      ts: (j.ts || [])[n] || 0,
      name: iName >= 0 ? (row[iName] || '').trim() : '',
      email: iMail >= 0 ? (row[iMail] || '').trim().toLowerCase() : '',
      phone: iPhone >= 0 ? (row[iPhone] || '').trim() : '',
      portfolio: iWork >= 0 ? firstUrl(row[iWork] || '') : '',
      answers: h.map((q, k) => ({ q: q.trim() || `คำถาม ${k + 1}`, a: String(row[k] ?? '').trim() })).filter(x => x.a && !/^timestamp$/i.test(x.q))
    })).filter(x => x.ts).sort((a, b) => b.ts - a.ts);
    return { ok: true, configured: true, rows };
  } catch (e) {
    return { ok: false, configured: true, rows: [], error: (e as Error).message };
  }
}

/** Fields copied onto line_users when a response is matched to a LINE person. */
export const rowPatch = (r: FormRow) => ({
  ...(r.name ? { full_name: r.name.slice(0, 120) } : {}),
  ...(r.email ? { email: r.email.slice(0, 200) } : {}),
  ...(r.phone ? { phone: r.phone.slice(0, 40) } : {}),
  ...(/^https?:\/\//.test(r.portfolio) ? { portfolio_url: r.portfolio.slice(0, 500) } : {})
});

/** Apps Script pasted into the responses sheet (Extensions → Apps Script), deployed as a web app. */
export const APPS_SCRIPT = (key: string) => `const KEY = '${key}';
function doGet(e) {
  const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  if (!e || !e.parameter || e.parameter.key !== KEY) return out({ error: 'key' });
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const n = sh.getLastRow(), c = sh.getLastColumn();
  const headers = sh.getRange(1, 1, 1, c).getDisplayValues()[0];
  if (n < 2) return out({ headers, rows: [], ts: [] });
  const from = Math.max(2, n - 299), len = n - from + 1;
  const rows = sh.getRange(from, 1, len, c).getDisplayValues();
  const ts = sh.getRange(from, 1, len, 1).getValues().map(r => r[0] instanceof Date ? r[0].getTime() : 0);
  return out({ headers, rows, ts });
}`;
