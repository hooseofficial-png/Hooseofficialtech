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
const onlyDigits = (x: string) => { const d = (x || '').replace(/\D/g, '').replace(/^66/, '0'); return /^0\d{8,9}$/.test(d) ? d : ''; };
/** Name for matching: no titles (นาย นางสาว Mr …), no spaces or dots, lower case. */
export const nameKey = (x: string) => (x || '').toLowerCase()
  .replace(/^\s*(นางสาว|นาง|นาย|น\.ส\.|ด\.ช\.|ด\.ญ\.|คุณ|mr\.?|mrs\.?|ms\.?|miss)\s*/i, '').replace(/[\s.]/g, '');

/**
 * This person's form response, using the 3 details they gave in the LINE chat, in order: email → phone → full name.
 * The name is used only when exactly one response has that name, so two people's data can never be mixed.
 */
export function findFormRow(rows: FormRow[], who: { email?: string | null; phone?: string | null; full_name?: string | null }): { row?: FormRow; by?: 'email' | 'phone' | 'name' } {
  const email = (who.email || '').trim().toLowerCase();
  if (email) { const r = rows.find(x => x.email === email); if (r) return { row: r, by: 'email' }; }
  const ph = onlyDigits(who.phone || '');
  if (ph) { const r = rows.find(x => onlyDigits(x.phone) === ph); if (r) return { row: r, by: 'phone' }; }
  const key = nameKey(who.full_name || '');
  if (key.length >= 4) {
    const hits = rows.filter(x => nameKey(x.name) === key);
    if (hits.length === 1) return { row: hits[0], by: 'name' };
  }
  return {};
}

export const rowPatch = (r: FormRow) => ({
  ...(r.name ? { full_name: r.name.slice(0, 120) } : {}),
  ...(r.email ? { email: r.email.slice(0, 200) } : {}),
  ...(r.phone ? { phone: r.phone.slice(0, 40) } : {}),
  ...(/^https?:\/\//.test(r.portfolio) ? { portfolio_url: r.portfolio.slice(0, 500) } : {})
});

/**
 * New responses → fill in the LINE person who already confirmed that exact email (never matched by timing).
 * Returns how many were updated.
 */
export async function autoLink(db: SupabaseClient, rows?: FormRow[]): Promise<number> {
  const list = (rows || (await formRows(db)).rows).filter(r => r.email);
  if (!list.length) return 0;
  const { data: people } = await db.from('line_users').select('line_user_id, email, portfolio_url, full_name, phone').eq('role', 'editor').in('email', list.map(r => r.email));
  let n = 0;
  for (const p of people || []) {
    if (p.portfolio_url) continue;
    const r = list.find(x => x.email === p.email);
    if (!r) continue;
    // Keep what the person typed in the chat; fill only what's missing.
    const all = rowPatch(r) as Record<string, string>;
    const fill: Record<string, string> = {};
    if (all.portfolio_url) fill.portfolio_url = all.portfolio_url;
    if (!p.full_name && all.full_name) fill.full_name = all.full_name;
    if (!p.phone && all.phone) fill.phone = all.phone;
    if (!Object.keys(fill).length) continue;
    await db.from('line_users').update(fill).eq('line_user_id', p.line_user_id); n++;
  }
  return n;
}

/** Responses sheet of the editor application form ([OFD] แบบสอบถามก่อนการจ้างงาน นักตัดต่อวิดีโอ (Responses)). */
export const EDITOR_SHEET_ID = '1YdFGJQE4sCfl_OMQoMBK4jwibTE_VdkMapWqUK-gU8g';

/**
 * Apps Script for script.google.com (its own project, so the sheet's other scripts stay untouched), deployed as a web app.
 * doGet: read only (key required). hooseOnSubmit: tells HOOSE a response arrived (run hooseSetup once to add that trigger).
 */
export const APPS_SCRIPT = (key: string, hook: string, sheetId = EDITOR_SHEET_ID) => `const KEY = '${key}';
const HOOK = '${hook}';
const SHEET_ID = '${sheetId}';
function hooseSheet_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  return ss.getSheets().find(s => s.getFormUrl()) || ss.getSheets()[0];
}
function doGet(e) {
  const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  if (!e || !e.parameter || e.parameter.key !== KEY) return out({ error: 'key' });
  const sh = hooseSheet_();
  const n = sh.getLastRow(), c = sh.getLastColumn();
  const headers = sh.getRange(1, 1, 1, c).getDisplayValues()[0];
  if (n < 2) return out({ headers, rows: [], ts: [] });
  const from = Math.max(2, n - 299), len = n - from + 1;
  const rows = sh.getRange(from, 1, len, c).getDisplayValues();
  const ts = sh.getRange(from, 1, len, 1).getValues().map(r => r[0] instanceof Date ? r[0].getTime() : 0);
  return out({ headers, rows, ts });
}
function hooseOnSubmit() {
  UrlFetchApp.fetch(HOOK, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ key: KEY }), muteHttpExceptions: true });
}
function hooseSetup() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'hooseOnSubmit').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('hooseOnSubmit').forSpreadsheet(SHEET_ID).onFormSubmit().create();
}`;
