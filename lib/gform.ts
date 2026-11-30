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

/**
 * New responses → the LINE person applying at that time: the editor who most recently started applying
 * (up to 3 hours before the response) and has no response yet. Responses are paired oldest first, so
 * applicants who start one after another get their own. The admin can re-pick on the person page.
 * Returns how many were linked.
 */
export async function autoLink(db: SupabaseClient, rows?: FormRow[]): Promise<number> {
  const list = rows || (await formRows(db)).rows;
  const since = Date.now() - 3 * 864e5;
  const fresh = list.filter(r => r.ts >= since && r.email).reverse(); // oldest first
  if (!fresh.length) return 0;
  const { data: claimed } = await db.from('line_users').select('email').in('email', fresh.map(r => r.email));
  const taken = new Set((claimed || []).map(c => c.email));
  const { data: pending } = await db.from('line_users').select('line_user_id, status_changed_at, created_at')
    .eq('role', 'editor').in('status', ['new', 'applying']).eq('email', '').gte('created_at', new Date(since - 30 * 864e5).toISOString());
  const at = (p: { status_changed_at: string | null; created_at: string }) => +new Date(p.status_changed_at || p.created_at);
  const used = new Set<string>(); let n = 0;
  for (const r of fresh) {
    if (taken.has(r.email)) continue;
    const c = (pending || []).filter(p => !used.has(p.line_user_id) && at(p) <= r.ts + 5 * 60e3 && at(p) >= r.ts - 3 * 3600e3)
      .sort((a, b) => at(b) - at(a))[0];
    if (!c) continue;
    await db.from('line_users').update(rowPatch(r)).eq('line_user_id', c.line_user_id);
    used.add(c.line_user_id); taken.add(r.email); n++;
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
