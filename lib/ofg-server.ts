// Server-only half of ONEFORGE Know (/ofg): the team code, and reading/writing the Google Sheet
// through the same Apps Script web app the website's forms use (integrations/google-sheet.gs).
// Never import this from a client component: it reads secrets from the environment.

import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  COLUMNS,
  EMPTY_SITE_WEEK,
  FIELDS,
  ISO_DATE,
  KINDS,
  SHEET_TAB,
  emptyWeek,
  sundayOf,
  type Kind,
  type SiteWeek,
  type Week,
} from './ofg';

// ---------- the team code ----------

export const SESSION_COOKIE = 'ofg_session';
export const SESSION_PATH = '/api/ofg';
export const SESSION_MAX_AGE = 60 * 24 * 60 * 60; // 60 days

const accessCode = () => process.env.OFG_ACCESS_CODE?.trim() ?? '';

/**
 * open: no code needed (local development only, when OFG_ACCESS_CODE isn't set).
 * code: the team code is needed.
 * unconfigured: production without OFG_ACCESS_CODE: the page stays shut rather than open to anyone.
 */
export function gate(): 'open' | 'code' | 'unconfigured' {
  if (accessCode()) return 'code';
  return process.env.NODE_ENV === 'production' ? 'unconfigured' : 'open';
}

// The cookie holds a keyed hash of the code, never the code itself. Changing OFG_ACCESS_CODE signs everyone out.
const digest = (value: string) => createHmac('sha256', value).update('oneforge-know-session-v1').digest();

export const sessionToken = () => digest(accessCode()).toString('base64url');

export function codeMatches(given: string): boolean {
  const code = accessCode();
  return !!code && timingSafeEqual(digest(given.trim()), digest(code));
}

export function sessionValid(cookie: string | undefined): boolean {
  if (gate() === 'open') return true;
  if (gate() !== 'code' || !cookie) return false;
  const expected = Buffer.from(sessionToken());
  const given = Buffer.from(cookie);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// ---------- the sheet ----------

type SheetRow = Record<string, unknown>;
type ReadReply = { ok: boolean; weeks?: SheetRow[]; forms?: Record<string, SheetRow[]> };

async function callSheet<T extends { ok: boolean }>(payload: Record<string, unknown> | null, query?: Record<string, string>): Promise<T> {
  const base = process.env.SHEETS_WEBHOOK_URL;
  if (!base) throw new Error('not_configured');
  const url = new URL(base);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: payload ? 'POST' : 'GET',
    ...(payload ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}),
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
  // Apps Script answers 200 even when the script fails, so its own { ok } decides. A script that predates
  // ONEFORGE Know answers the read with plain text, which lands here as a failure, never as a stray row.
  const data = res.ok ? ((await res.json().catch(() => null)) as T | null) : null;
  if (!data || data.ok !== true) throw new Error('sheet_failed');
  return data;
}

/** Local development without SHEETS_WEBHOOK_URL: saved in memory, so the page can be tried. Gone on restart. */
const previewStore = new Map<string, Week>();
export const isPreview = () => !process.env.SHEETS_WEBHOOK_URL && process.env.NODE_ENV !== 'production';

const toNumber = (v: unknown): number | null => {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[₦,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const toText = (v: unknown) => (v == null ? '' : String(v).trim());
const toDay = (v: unknown) => {
  const s = toText(v);
  if (ISO_DATE.test(s)) return s;
  // The Apps Script already turns dates typed into the sheet into YYYY-MM-DD; this is a fallback (Lagos time).
  const t = Date.parse(s);
  return s && !Number.isNaN(t) ? new Date(t + 3_600_000).toISOString().slice(0, 10) : '';
};
const kindOf = (v: unknown): Kind => {
  const s = toText(v).toLowerCase();
  return KINDS.find((k) => k.value === s || k.label.toLowerCase() === s)?.value ?? 'regular';
};

function weekFromRow(row: SheetRow): Week | null {
  const date = toDay(row[COLUMNS.date]);
  if (!date) return null;
  const w = emptyWeek(date);
  w.kind = kindOf(row[COLUMNS.kind]);
  w.note = toText(row[COLUMNS.note]);
  w.story = toText(row[COLUMNS.story]);
  w.savedBy = toText(row[COLUMNS.savedBy]);
  const saved = toText(row[COLUMNS.savedAt]);
  w.savedAt = saved && !Number.isNaN(Date.parse(saved)) ? new Date(saved).toISOString() : null;
  for (const f of FIELDS) w[f.key] = toNumber(row[f.column]);
  return w;
}

/** Sort each form's entries into the Sunday whose week (Sunday to Saturday, Lagos time) they arrived in. */
function siteWeeks(forms: Record<string, SheetRow[]>): Record<string, SiteWeek> {
  const out: Record<string, SiteWeek> = {};
  const bump = (sunday: string | null, key: keyof SiteWeek) => {
    if (!sunday) return;
    out[sunday] ??= { ...EMPTY_SITE_WEEK };
    out[sunday][key]++;
  };
  // Tabs are looked up without regard to capitals: the sheet's "Say Hello" is the code's "Say hello".
  const tab = (name: string) => Object.entries(forms).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? [];
  const week = (row: SheetRow) => sundayOf(toText(row.Received));

  for (const row of tab('Welcome connect')) bump(week(row), 'connect');
  for (const row of tab('Welcome faith')) bump(week(row), 'faith');
  for (const row of tab('Welcome serve')) bump(week(row), 'serve');
  for (const row of tab('Partner')) bump(week(row), 'partner');
  for (const row of tab('Say hello')) {
    const topic = toText(row.Topic).toLowerCase();
    bump(week(row), 'hello');
    if (topic === 'serving') bump(week(row), 'helloServing');
    if (toText(row['OK to add to the WhatsApp community']).toLowerCase() === 'yes') bump(week(row), 'whatsappOptIns');
    const visit = toDay(row['Which Sunday']);
    if (topic === 'visiting' && visit) bump(sundayOf(`${visit}T12:00:00Z`), 'planned');
  }
  return out;
}

export async function readAll(): Promise<{ weeks: Week[]; site: Record<string, SiteWeek> }> {
  if (isPreview()) {
    return { weeks: [...previewStore.values()].sort((a, b) => a.date.localeCompare(b.date)), site: {} };
  }
  // A GET, not a POST: see callSheet.
  const data = await callSheet<ReadReply>(null, { action: 'ofg-read' });
  const byDate = new Map<string, Week>();
  for (const row of data.weeks ?? []) {
    const w = weekFromRow(row);
    if (w) byDate.set(w.date, w); // a Sunday entered twice by hand: the lower row wins
  }
  return {
    weeks: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    site: siteWeeks(data.forms ?? {}),
  };
}

/** Add the Sunday's row, or replace it if that Sunday is already on the sheet. */
export async function saveWeek(w: Week): Promise<void> {
  if (isPreview()) {
    previewStore.set(w.date, { ...w, savedAt: new Date().toISOString() });
    return;
  }
  const kindLabel = KINDS.find((k) => k.value === w.kind)!.label;
  const parts = [w.adults, w.juniors, w.team];
  const row: Record<string, string | number | null> = {
    [COLUMNS.date]: w.date,
    [COLUMNS.kind]: kindLabel,
    [COLUMNS.note]: w.note,
    [COLUMNS.total]: parts.every((v) => v == null) ? null : parts.reduce<number>((a, b) => a + (b ?? 0), 0),
  };
  for (const f of FIELDS) row[f.column] = w[f.key];
  row[COLUMNS.story] = w.story;
  row[COLUMNS.savedBy] = w.savedBy;
  await callSheet({ action: 'upsert', tab: SHEET_TAB, key: COLUMNS.date, row });
}

