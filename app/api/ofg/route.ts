import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { FIELDS, KINDS, LIMITS, addDays, emptyWeek, isSunday, lastSunday, type Kind } from '@/lib/ofg';
import { SESSION_COOKIE, gate, isPreview, readAll, saveWeek, sessionValid } from '@/lib/ofg-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * ONEFORGE Know (/ofg), the team's weekly numbers.
 *   GET  → every Sunday on the sheet's "Weekly insights" tab, plus counts from the website's own forms
 *          (Welcome connect/faith/serve, Say hello, Partner) sorted into the week they arrived in.
 *   POST → save one Sunday: replaces that Sunday's row, or adds it.
 *
 * Needs the team code (OFG_ACCESS_CODE, entered once per device via /api/ofg/session) and
 * SHEETS_WEBHOOK_URL. Answers are never cached; nothing personal comes back, only totals.
 */

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const MAX_BODY_BYTES = 12_000;

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });
}

async function authorised(): Promise<NextResponse | null> {
  const g = gate();
  if (g === 'unconfigured') return fail(503, 'code_not_configured');
  if (!sessionValid((await cookies()).get(SESSION_COOKIE)?.value)) return fail(401, 'code_required');
  return null;
}

// Per IP, in memory (resets with the server instance). Generous: a person saving often is fine.
const hits = new Map<string, number[]>();
function rateLimited(request: Request): boolean {
  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'unknown';
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 2000) for (const [k, v] of hits) if (!v.some((t) => now - t < 60_000)) hits.delete(k);
  return recent.length > 30;
}

function sameOrigin(request: Request): boolean {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '';
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function GET(request: Request) {
  if (!sameOrigin(request)) return fail(403, 'forbidden');
  const denied = await authorised();
  if (denied) return denied;
  if (rateLimited(request)) return fail(429, 'rate_limited');
  if (!process.env.SHEETS_WEBHOOK_URL && !isPreview()) return fail(503, 'sheet_not_configured');
  try {
    const { weeks, site } = await readAll();
    return NextResponse.json(
      { ok: true, weeks, site, preview: isPreview(), sheetUrl: process.env.OFG_SHEET_URL?.trim() || null },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error('[ofg] read failed:', err instanceof Error ? err.message : 'unknown');
    return fail(502, 'sheet_failed');
  }
}

const clean = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max) : '';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail(403, 'forbidden');
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) return fail(415, 'unsupported');
  const denied = await authorised();
  if (denied) return denied;
  if (rateLimited(request)) return fail(429, 'rate_limited');
  if (!process.env.SHEETS_WEBHOOK_URL && !isPreview()) return fail(503, 'sheet_not_configured');

  const raw = await request.text().catch(() => '');
  if (!raw || raw.length > MAX_BODY_BYTES) return fail(400, 'invalid');
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('shape');
    body = parsed;
  } catch {
    return fail(400, 'invalid');
  }

  const date = clean(body.date, 10);
  if (!isSunday(date)) return fail(400, 'not_a_sunday');
  // Sundays still to come can't have numbers yet; allow next Sunday for anyone entering late on Saturday night.
  if (date > addDays(lastSunday(), 7)) return fail(400, 'future_sunday');

  const savedBy = clean(body.savedBy, LIMITS.savedBy);
  if (!savedBy) return fail(400, 'name_required');

  const week = emptyWeek(date);
  const kind = clean(body.kind, 20);
  if (!KINDS.some((k) => k.value === kind)) return fail(400, 'invalid_kind');
  week.kind = kind as Kind;
  week.note = clean(body.note, LIMITS.note);
  week.story = clean(body.story, LIMITS.story);
  week.savedBy = savedBy;

  const nums = body.numbers && typeof body.numbers === 'object' ? (body.numbers as Record<string, unknown>) : {};
  for (const f of FIELDS) {
    const v = nums[f.key];
    if (v === null || v === undefined || v === '') continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > (f.money ? LIMITS.money : LIMITS.count)) {
      return fail(400, `invalid_number:${f.key}`);
    }
    week[f.key] = Math.round(v);
  }
  for (const f of FIELDS) {
    if (!f.partOf) continue;
    const part = week[f.key];
    const whole = week[f.partOf];
    if (part != null && whole != null && part > whole) return fail(400, `more_than_total:${f.key}`);
  }

  try {
    await saveWeek(week);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (err) {
    console.error('[ofg] save failed:', err instanceof Error ? err.message : 'unknown');
    return fail(502, 'sheet_failed');
  }
}
