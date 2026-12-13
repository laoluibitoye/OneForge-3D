import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, SESSION_MAX_AGE, SESSION_PATH, codeMatches, gate, sessionToken } from '@/lib/ofg-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The team code for ONEFORGE Know (/ofg).
 *   POST { code } → if it matches OFG_ACCESS_CODE, this device stays signed in for 60 days.
 *   DELETE        → sign this device out.
 */

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

// Wrong guesses: 6 per 15 minutes per IP (in memory, per server instance).
const attempts = new Map<string, number[]>();
const WINDOW = 15 * 60_000;

export async function POST(request: Request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return fail(403, 'forbidden');
  const g = gate();
  if (g === 'unconfigured') return fail(503, 'code_not_configured');
  if (g === 'open') return NextResponse.json({ ok: true }, { headers: NO_STORE });

  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'unknown';
  const now = Date.now();
  const recent = (attempts.get(ip) ?? []).filter((t) => now - t < WINDOW);
  if (recent.length >= 6) return fail(429, 'too_many_tries');

  let code = '';
  try {
    const body = await request.json();
    code = typeof body?.code === 'string' ? body.code.slice(0, 200) : '';
  } catch {
    return fail(400, 'invalid');
  }

  if (!codeMatches(code)) {
    recent.push(now);
    attempts.set(ip, recent);
    if (attempts.size > 2000) for (const [k, v] of attempts) if (!v.some((t) => now - t < WINDOW)) attempts.delete(k);
    return fail(401, 'wrong_code');
  }

  attempts.delete(ip);
  (await cookies()).set(SESSION_COOKIE, sessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: SESSION_PATH,
    maxAge: SESSION_MAX_AGE,
  });
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE() {
  (await cookies()).delete({ name: SESSION_COOKIE, path: SESSION_PATH });
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
