'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EMPTY_SITE_WEEK,
  FIELD,
  FIELDS,
  FIELD_GROUPS,
  FILL_TRIGGER,
  KINDS,
  LIMITS,
  REACH_TARGET,
  SEATS,
  TRIGGER_RUN,
  addDays,
  derived,
  emptyWeek,
  fillRun,
  fmtDate,
  fmtInt,
  fmtNgn,
  fmtNgnShort,
  fmtPct,
  fmtShort,
  isSunday,
  lastSunday,
  sum,
  windowAt,
  type Kind,
  type NumKey,
  type SiteWeek,
  type Week,
} from '@/lib/ofg';
import { BarChart, type Series } from './OfgChart';
import s from './Ofg.module.css';

type View = 'week' | 'enter' | 'all';
const VIEWS: { id: View; label: string }[] = [
  { id: 'week', label: 'This week' },
  { id: 'enter', label: 'Enter a Sunday' },
  { id: 'all', label: 'All Sundays' },
];

type Data = { weeks: Week[]; site: Record<string, SiteWeek>; preview: boolean; sheetUrl: string | null };
type Phase = 'loading' | 'gate' | 'ready' | 'shut' | 'error';

// Series colours: brand hues stepped into the dark-mode band and checked for colour-blind separation.
const C = { teal: '#00b386', amber: '#d08f1a', blue: '#6c8ce6' };

const NAME_KEY = 'ofg-name';

type Loaded = { phase: Phase; problem: string; data?: Data };

/** Ask the API for every Sunday and the website counts, and say what the page should show. */
async function fetchNumbers(): Promise<Loaded> {
  try {
    const res = await fetch('/api/ofg', { cache: 'no-store' });
    const body = await res.json().catch(() => ({}));
    if (res.status === 401) return { phase: 'gate', problem: '' };
    if (res.status === 503) {
      return {
        phase: 'shut',
        problem:
          body.error === 'code_not_configured'
            ? 'This page is switched off until a team code is set (OFG_ACCESS_CODE in Vercel).'
            : "The page isn't connected to the sheet yet (SHEETS_WEBHOOK_URL in Vercel).",
      };
    }
    if (!res.ok || !body.ok) throw new Error(body.error || 'failed');
    return {
      phase: 'ready',
      problem: '',
      data: { weeks: body.weeks, site: body.site ?? {}, preview: !!body.preview, sheetUrl: body.sheetUrl ?? null },
    };
  } catch {
    return { phase: 'error', problem: "Couldn't load the numbers from the sheet. Check your connection and reload the page." };
  }
}

function viewFromHash(): View {
  if (typeof window === 'undefined') return 'week';
  const h = window.location.hash.slice(1);
  return VIEWS.find((v) => v.id === h)?.id ?? 'week';
}

export function OfgApp() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [problem, setProblem] = useState('');
  const [data, setData] = useState<Data>({ weeks: [], site: {}, preview: false, sheetUrl: null });
  // Views and dates only show once the numbers have loaded in the browser, so reading them here never mismatches the server render.
  const [view, setView] = useState<View>(viewFromHash);
  const [selected, setSelected] = useState<string | null>(null);
  const [editDate, setEditDate] = useState(() => (typeof window === 'undefined' ? '' : lastSunday()));

  const apply = useCallback((r: Loaded) => {
    if (r.data) setData(r.data);
    setProblem(r.problem);
    setPhase(r.phase);
  }, []);
  const load = useCallback(() => fetchNumbers().then(apply), [apply]);

  useEffect(() => {
    let live = true;
    fetchNumbers().then((r) => live && apply(r));
    const fromHash = () => setView(viewFromHash());
    window.addEventListener('hashchange', fromHash);
    return () => {
      live = false;
      window.removeEventListener('hashchange', fromHash);
    };
  }, [apply]);

  const go = (v: View) => {
    setView(v);
    history.replaceState(null, '', `#${v}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const edit = (date: string) => {
    setEditDate(date);
    go('enter');
  };

  const signOut = async () => {
    await fetch('/api/ofg/session', { method: 'DELETE' }).catch(() => {});
    setPhase('gate');
  };

  return (
    <div className={s.app}>
      <header className={s.mast}>
        <p className={`kicker ${s.kicker}`}>ONEFORGE · Team only</p>
        <h1 className={`${s.title} display-heading`}>ONEFORGE Know</h1>
        <p className={s.lede}>The numbers we read every Monday. We count so we can care: totals only, never names.</p>
        {phase === 'ready' && (
          <nav className={s.tabs} aria-label="Views">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                className={`${s.tab} ${view === v.id ? s.tabOn : ''}`}
                aria-current={view === v.id ? 'page' : undefined}
                onClick={() => go(v.id)}
              >
                {v.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      {phase === 'loading' && <p className={s.status}>Connecting to the sheet…</p>}
      {(phase === 'shut' || phase === 'error') && (
        <div className={`${s.panel} glass-on-dark`}>
          <p className={s.status}>{problem}</p>
        </div>
      )}
      {phase === 'gate' && <Gate onIn={load} />}

      {phase === 'ready' && (
        <>
          {data.preview && (
            <p className={s.notice}>
              Local preview: the sheet isn&apos;t connected here, so what you save is kept in memory only and the website
              counts are empty.
            </p>
          )}
          {view === 'week' && (
            <WeekView data={data} selected={selected} onSelect={setSelected} onEdit={edit} onEnter={() => edit(lastSunday())} />
          )}
          {view === 'enter' && editDate && (
            <EntryForm
              data={data}
              date={editDate}
              onDate={setEditDate}
              onSaved={async (date) => {
                setSelected(date);
                await load();
              }}
            />
          )}
          {view === 'all' && <AllView weeks={data.weeks} onEdit={edit} />}
          <div className={s.footRow}>
            {data.sheetUrl && (
              <a className={s.ghost} href={data.sheetUrl} target="_blank" rel="noreferrer">
                Open the sheet ↗
              </a>
            )}
            <button type="button" className={s.ghost} onClick={load}>
              Refresh
            </button>
            {!data.preview && (
              <button type="button" className={s.ghost} onClick={signOut}>
                Sign out on this device
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---------- the team code ----------

function Gate({ onIn }: { onIn: () => void }) {
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return setMsg('Enter the team code.');
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/ofg/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return onIn();
      setMsg(
        body.error === 'too_many_tries'
          ? 'Too many tries. Wait 15 minutes, then try again.'
          : body.error === 'wrong_code'
            ? "That code isn't right. Ask Boye Oloyede for the current one."
            : "Couldn't check the code. Try again in a moment.",
      );
    } catch {
      setMsg("Couldn't check the code. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={`${s.panel} ${s.gate} glass-on-dark`} onSubmit={submit} noValidate>
      <h2 className={`${s.panelTitle} display-heading`}>For the ONEFORGE team</h2>
      <p className={s.sub}>Enter the team code to see and enter the weekly numbers. This device stays signed in for 60 days.</p>
      <div className={s.f}>
        <label className={s.label} htmlFor="ofgCode">
          Team code
        </label>
        <input
          id="ofgCode"
          className={s.input}
          type="password"
          autoComplete="current-password"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-invalid={!!msg}
          aria-describedby={msg ? 'ofgCodeMsg' : undefined}
        />
      </div>
      {msg && (
        <p id="ofgCodeMsg" className={`${s.msg} ${s.err}`} role="alert">
          {msg}
        </p>
      )}
      <button className={s.btn} type="submit" disabled={busy}>
        {busy ? 'Checking…' : 'Open'}
      </button>
    </form>
  );
}

// ---------- This week ----------

function Pill({ tone, children }: { tone: 'good' | 'warn' | 'bad' | 'quiet'; children: React.ReactNode }) {
  const icon = tone === 'good' ? '✓' : tone === 'warn' ? '!' : tone === 'bad' ? '✕' : null;
  return (
    <span className={`${s.pill} ${s[tone]}`}>
      {icon && <span aria-hidden="true">{icon}</span>}
      {children}
    </span>
  );
}

function Tile({
  k,
  v,
  note,
  pill,
  tag,
}: {
  k: string;
  v: string;
  note?: string | null;
  pill?: [tone: 'good' | 'warn' | 'bad' | 'quiet', text: string] | null;
  tag: string;
}) {
  return (
    <div className={`${s.tile} glass-on-dark`}>
      <span className={s.tileK}>{k}</span>
      <span className={`${s.tileV} display-heading`}>{v}</span>
      {pill && <Pill tone={pill[0]}>{pill[1]}</Pill>}
      {note && <span className={s.tileN}>{note}</span>}
      <span className={s.tag}>{tag}</span>
    </div>
  );
}

function change(cur: number | null, prev: number | null, label: string) {
  if (cur == null || prev == null || prev === 0) return null;
  const d = (cur - prev) / prev;
  return `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 100))}% ${label}`;
}

function WeekView({
  data,
  selected,
  onSelect,
  onEdit,
  onEnter,
}: {
  data: Data;
  selected: string | null;
  onSelect: (d: string) => void;
  onEdit: (d: string) => void;
  onEnter: () => void;
}) {
  const { weeks, site, preview } = data;
  if (!weeks.length) {
    return (
      <div className={`${s.panel} ${s.empty} glass-on-dark`}>
        <h2 className={`${s.panelTitle} display-heading`}>No Sundays entered yet</h2>
        <p className={s.sub}>
          After each Sunday, the Insights Coordinator enters that week&apos;s numbers. The tiles and charts fill in from the first
          one, and trends show from the second.
        </p>
        <button className={s.btn} type="button" onClick={onEnter}>
          Enter a Sunday
        </button>
      </div>
    );
  }

  const ids = weeks.map((w) => w.date);
  const date = selected && ids.includes(selected) ? selected : ids[ids.length - 1];
  const i = ids.indexOf(date);
  const w = weeks[i];
  const d = derived(weeks, i);
  const sw = site[date] ?? EMPTY_SITE_WEEK;

  // the summary sentence
  const parts: React.ReactNode[] = [];
  if (d.att != null) {
    parts.push(
      <span key="a">
        <b>{fmtInt(d.att)}</b> people were in the room on {fmtDate(w.date)}
        {d.avg4 != null && i >= 3 && (
          <>
            , against a four-week average of <b>{fmtInt(d.avg4)}</b>
          </>
        )}
        .{' '}
      </span>,
    );
  }
  if (w.first != null) {
    parts.push(
      <span key="f">
        <b>{fmtInt(w.first)}</b> {w.first === 1 ? 'first-time guest' : 'first-time guests'}
        {d.reach != null && (
          <>
            , and <b>{fmtPct(d.reach)}</b> of them heard from us within 48 hours
          </>
        )}
        .{' '}
      </span>,
    );
  }
  if (w.note) parts.push(<span key="n">Note: {w.note}. </span>);

  const run = fillRun(weeks, i);
  const win = windowAt(weeks, i, 13);
  const idx0 = Math.max(0, i - 12);
  const mix = (
    [
      ['mixNever', 'Never part of my life', C.teal],
      ['mixStepped', 'Stepped away', C.amber],
      ['mixMoving', 'Regular part of my life', C.blue],
    ] as const
  ).map(([k, label, color]) => ({ label, color, v: sum(win.map((x) => x[k])) ?? 0 }));
  const mixTotal = mix.reduce((a, b) => a + b.v, 0);

  return (
    <div className={s.stack}>
      <div className={`${s.panel} glass-on-dark`}>
        <div className={s.rowBetween}>
          <div className={s.row}>
            <label htmlFor="weekPick" className={s.label}>
              Sunday
            </label>
            <select id="weekPick" className={s.select} value={date} onChange={(e) => onSelect(e.target.value)}>
              {[...weeks].reverse().map((x) => (
                <option key={x.date} value={x.date}>
                  {fmtDate(x.date)}
                </option>
              ))}
            </select>
            <Pill tone="quiet">{w.kind === 'regular' ? 'Regular Sunday' : KINDS.find((k) => k.value === w.kind)?.label}</Pill>
          </div>
          <button className={s.ghost} type="button" onClick={() => onEdit(date)}>
            Edit this Sunday
          </button>
        </div>
        <p className={s.summary}>{parts.length ? parts : 'Only some numbers are in for this Sunday so far.'}</p>
        {w.savedBy && (
          <p className={s.saved}>
            Last saved by {w.savedBy}
            {w.savedAt ? ` on ${fmtShort(w.savedAt.slice(0, 10))}` : ''}
          </p>
        )}
      </div>

      <div className={s.tiles}>
        <Tile
          k="In the room"
          v={fmtInt(d.att)}
          note={
            [w.adults != null && `${fmtInt(w.adults)} adults`, w.juniors != null && `${fmtInt(w.juniors)} Juniors`, w.team != null && `${fmtInt(w.team)} team`]
              .filter(Boolean)
              .join(' · ') || null
          }
          pill={change(d.att, d.prevAtt, 'on last Sunday') ? ['quiet', change(d.att, d.prevAtt, 'on last Sunday')!] : null}
          tag="Watch"
        />
        <Tile
          k="Room fill"
          v={fmtPct(d.fill)}
          note={`4-week average ÷ ${SEATS} seats`}
          pill={d.fill == null ? null : d.fill >= 0.8 ? ['bad', 'Feels full'] : d.fill >= FILL_TRIGGER ? ['warn', 'Above 70%'] : ['good', 'Room to grow']}
          tag="Watch"
        />
        <Tile k="First-time guests" v={fmtInt(w.first)} note={d.firstShare != null ? `${fmtPct(d.firstShare)} of the room` : null} tag="Watch" />
        <Tile
          k="Reached in 48 hours"
          v={fmtPct(d.reach)}
          note={w.first != null && w.reached != null ? `${fmtInt(w.reached)} of ${fmtInt(w.first)}` : 'Add on Tuesday'}
          pill={d.reach == null ? null : d.reach >= REACH_TARGET ? ['good', 'On target'] : ['bad', 'Below 90% target']}
          tag="Target"
        />
        <Tile k="Came back (6 weeks)" v={fmtPct(d.back6)} note="Returning guests ÷ first-timers, last 6 Sundays" tag="Watch" />
        <Tile
          k="First shift in 14 days"
          v={fmtPct(d.within14)}
          note={w.firstShifts != null ? `${fmtInt(w.within14)} of ${fmtInt(w.firstShifts)} first shifts` : null}
          pill={d.within14 == null ? null : d.within14 >= 1 ? ['good', 'All on time'] : ['warn', 'Some waited longer']}
          tag="Target"
        />
        <Tile
          k="Safeguarding cleared"
          v={fmtPct(d.safe)}
          note={w.jTeam != null ? `${fmtInt(w.jCleared)} of ${fmtInt(w.jTeam)} Juniors team` : null}
          pill={d.safe == null ? null : d.safe >= 1 ? ['good', '100%'] : ['bad', 'Not all cleared']}
          tag="Target · 100%"
        />
        <Tile k="Commitments to Christ" v={fmtInt(w.commit)} note={w.baptisms != null ? `${fmtInt(w.baptisms)} baptisms this week` : null} tag="Watch" />
        <Tile
          k="Giving this week"
          v={fmtNgn(w.giving)}
          note={d.giveAvg4 != null ? `4-week average ${fmtNgn(d.giveAvg4)}` : null}
          pill={w.firstGivers != null ? ['quiet', `${fmtInt(w.firstGivers)} first-time givers`] : null}
          tag="Watch"
        />
        <Tile k="New serve sign-ups" v={fmtInt(w.serveUps)} note={w.nextstep != null ? `${fmtInt(w.nextstep)} Next Step cards` : null} tag="Watch" />
        <Tile
          k="Invited by someone"
          v={fmtInt(w.invited)}
          note={w.invited != null && w.first ? `${fmtPct(w.invited / w.first)} of first-timers` : null}
          tag="Watch"
        />
        <Tile k="WhatsApp community" v={fmtInt(w.whatsapp)} note={w.youtube != null ? `${fmtInt(w.youtube)} YouTube views` : null} tag="Watch" />
      </div>

      {!preview && (
        <div className={`${s.panel} glass-on-dark`}>
          <h2 className={`${s.panelTitle} display-heading`}>From the website this week</h2>
          <p className={s.sub}>
            Counted live from the website&apos;s form entries, {fmtShort(date)} to {fmtShort(addDays(date, 6))}. Use them to check
            the numbers above.
          </p>
          <dl className={s.siteGrid}>
            <SiteStat label="Next Step cards" value={sw.connect + sw.faith + sw.serve} detail={`${sw.connect} Connect · ${sw.faith} New to faith · ${sw.serve} Serve`} entered={w.nextstep} />
            <SiteStat label="Serve sign-ups" value={sw.serve + sw.helloServing} detail={`${sw.serve} Serve card · ${sw.helloServing} Say hello`} entered={w.serveUps} />
            <SiteStat label="Planned to visit this Sunday" value={sw.planned} detail={w.first != null ? `${fmtInt(w.first)} first-time guests came` : 'Through Say hello → Plan a visit'} />
            <SiteStat label="Say hello messages" value={sw.hello} detail={`${sw.whatsappOptIns} asked to join the WhatsApp community`} />
            <SiteStat label="Partner thank-you forms" value={sw.partner} detail="Givers who told us they gave" />
          </dl>
        </div>
      )}

      <div className={`${s.panel} glass-on-dark`}>
        <h2 className={`${s.panelTitle} display-heading`}>Second service watch</h2>
        <p className={s.sub}>
          We start planning a second service when the room stays above 70% full for eight Sundays running. A second service doubles
          the hall cost, so it goes to the review with the giving numbers.
        </p>
        {d.fill == null ? (
          <p className={s.status}>Needs attendance numbers.</p>
        ) : run >= TRIGGER_RUN ? (
          <Pill tone="bad">Triggered: {TRIGGER_RUN} Sundays above 70%. Take it to the next review.</Pill>
        ) : run > 0 ? (
          <Pill tone="warn">
            {run} of {TRIGGER_RUN} Sundays in a row above 70%
          </Pill>
        ) : (
          <Pill tone="good">Not triggered. The room is at {fmtPct(d.fill)}.</Pill>
        )}
      </div>

      <div className={s.two}>
        <div className={`${s.panel} glass-on-dark`}>
          <h2 className={`${s.panelTitle} display-heading`}>Sunday attendance</h2>
          <p className={s.sub}>Adults, ONEFORGE Juniors and serving team, with the four-week average. Thanksgiving Sundays are marked T.</p>
          <BarChart
            title="Sunday attendance"
            rows={win}
            mode="stack"
            series={[
              { key: 'adults', label: 'Adults', color: C.teal },
              { key: 'juniors', label: 'ONEFORGE Juniors', color: C.amber },
              { key: 'team', label: 'Serving team', color: C.blue },
            ]}
            line={win.map((_, k) => derived(weeks, idx0 + k).avg4)}
            lineLabel="4-week average"
            fmt={fmtInt}
            refY={SEATS * FILL_TRIGGER}
            refLabel={`70% of seats (${SEATS * FILL_TRIGGER})`}
          />
        </div>
        <div className={`${s.panel} glass-on-dark`}>
          <h2 className={`${s.panelTitle} display-heading`}>Guests</h2>
          <p className={s.sub}>First-time guests, and guests from an earlier Sunday who came back that week.</p>
          <BarChart
            title="Guests"
            rows={win}
            mode="group"
            series={[
              { key: 'first', label: 'First-time', color: C.teal },
              { key: 'returned', label: 'Came back', color: C.blue },
            ] satisfies Series[]}
            fmt={fmtInt}
          />
        </div>
        <div className={`${s.panel} glass-on-dark`}>
          <h2 className={`${s.panelTitle} display-heading`}>Giving</h2>
          <p className={s.sub}>Received each week across all Oneforge Global Ministries accounts, in naira, with the four-week average.</p>
          <BarChart
            title="Giving"
            rows={win}
            mode="stack"
            series={[{ key: 'giving', label: 'Giving', color: C.teal }]}
            line={win.map((_, k) => derived(weeks, idx0 + k).giveAvg4)}
            lineLabel="4-week average"
            fmt={fmtNgn}
            tickFmt={fmtNgnShort}
          />
        </div>
        <div className={`${s.panel} glass-on-dark`}>
          <h2 className={`${s.panelTitle} display-heading`}>Who&apos;s coming</h2>
          <p className={s.sub}>
            First-time guests who told us about church before ONEFORGE, over the last 13 Sundays. Optional on the guest card, so this
            covers only those who answered.
          </p>
          {!mixTotal ? (
            <p className={s.status}>No answers yet.</p>
          ) : (
            <>
              <div className={s.mixbar} role="img" aria-label={mix.map((m) => `${m.label} ${fmtPct(m.v / mixTotal)}`).join(', ')}>
                {mix.map((m) => (m.v ? <span key={m.label} style={{ flexGrow: m.v, background: m.color }} title={m.label} /> : null))}
              </div>
              <div className={s.legend}>
                {mix.map((m) => (
                  <span key={m.label}>
                    <i className={s.swatch} style={{ background: m.color }} />
                    {m.label}: {fmtInt(m.v)} ({fmtPct(m.v / mixTotal)})
                  </span>
                ))}
              </div>
              <p className={s.status}>
                {fmtInt(mixTotal)} guests answered. We&apos;re built for the first group; early on we expect mostly the other two.
              </p>
            </>
          )}
        </div>
      </div>

      {w.story && (
        <div className={`${s.panel} glass-on-dark`}>
          <h2 className={`${s.panelTitle} display-heading`}>The story this week</h2>
          <p className={s.sub}>Shared with permission. Every review carries one.</p>
          <blockquote className={s.story}>{w.story}</blockquote>
        </div>
      )}

      <details className={`${s.panel} ${s.details} glass-on-dark`}>
        <summary>How each number is worked out</summary>
        <ul>
          <li>
            <b>Room fill</b>: the four-week average attendance divided by the hall&apos;s {SEATS} seats. A room feels full at 70 to
            80%.
          </li>
          <li>
            <b>Reached in 48 hours</b>: first-time guests that Sunday who heard from us by Tuesday, divided by all first-time guests
            that Sunday. Our target is 90%.
          </li>
          <li>
            <b>Came back (6 weeks)</b>: guests from an earlier Sunday who came back, added up over the last six Sundays, divided by
            first-time guests over the same six. A rough guide, not a cohort count.
          </li>
          <li>
            <b>First shift in 14 days</b>: of the people who had a first shift that week, how many had signed up no more than 14
            days before.
          </li>
          <li>
            <b>Safeguarding</b>: ONEFORGE Juniors team members cleared, out of everyone on the Juniors team. Our target is 100%,
            always.
          </li>
          <li>
            <b>From the website</b>: entries on the website&apos;s forms from that Sunday to the Saturday after (Lagos time).
            Planned visits count by the Sunday the guest picked.
          </li>
          <li>Empty boxes are left out of every sum and average. They never count as zero.</li>
        </ul>
      </details>
    </div>
  );
}

function SiteStat({ label, value, detail, entered }: { label: string; value: number; detail: string; entered?: number | null }) {
  const differs = entered != null && entered !== value;
  return (
    <div className={s.siteStat}>
      <dt className={s.tileK}>{label}</dt>
      <dd className={`${s.siteV} display-heading`}>{fmtInt(value)}</dd>
      <dd className={s.tileN}>{detail}</dd>
      {differs && <dd className={s.tileN}>You entered {fmtInt(entered)}</dd>}
    </div>
  );
}

// ---------- Enter a Sunday ----------

type FormState = { kind: Kind; note: string; story: string; nums: Record<NumKey, string> };

function formFor(w: Week): FormState {
  return {
    kind: w.kind,
    note: w.note,
    story: w.story,
    nums: Object.fromEntries(FIELDS.map((f) => [f.key, w[f.key] == null ? '' : String(w[f.key])])) as Record<NumKey, string>,
  };
}

const ERRORS: Record<string, string> = {
  not_a_sunday: "That date isn't a Sunday.",
  future_sunday: "That Sunday hasn't happened yet.",
  name_required: 'Add your name, so the sheet shows who saved it.',
  code_required: 'Your sign-in has run out. Reload the page and enter the team code again.',
  sheet_failed: "The sheet didn't answer. Nothing was saved. Try again in a minute.",
  rate_limited: 'Too many saves in a minute. Wait a moment and try again.',
};

function EntryForm({
  data,
  date,
  onDate,
  onSaved,
}: {
  data: Data;
  date: string;
  onDate: (d: string) => void;
  onSaved: (d: string) => Promise<void>;
}) {
  const existing = data.weeks.find((w) => w.date === date);
  const [form, setForm] = useState<FormState>(() => formFor(existing ?? emptyWeek(date)));
  const [loadedFor, setLoadedFor] = useState(date);
  const [dirty, setDirty] = useState(false);
  const [dateInput, setDateInput] = useState(date);
  // This form only renders in the browser (after the numbers load), so localStorage is there.
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem(NAME_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'err' | '' }>({ text: '', tone: '' });
  const [busy, setBusy] = useState(false);
  const refs = useRef<Partial<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>>({});

  // Load the Sunday being edited (when it changes from outside, e.g. "Edit this Sunday").
  if (loadedFor !== date) {
    setLoadedFor(date);
    setDateInput(date);
    setForm(formFor(existing ?? emptyWeek(date)));
    setDirty(false);
    setMsg({ text: '', tone: '' });
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const sw = data.preview ? null : (data.site[date] ?? EMPTY_SITE_WEEK);
  const suggestions = useMemo(
    () => (sw ? Object.fromEntries(FIELDS.filter((f) => f.fromSite).map((f) => [f.key, f.fromSite!(sw)])) : {}) as Partial<
      Record<NumKey, { value: number; detail: string }>
    >,
    [sw],
  );
  const context: Partial<Record<NumKey, string>> = sw
    ? {
        first: `${sw.planned} said on the website they'd come this Sunday`,
        commit: `${sw.faith} “I'm new to faith” ${sw.faith === 1 ? 'card' : 'cards'} on the website this week`,
        whatsapp: `${sw.whatsappOptIns} asked to join through Say hello this week`,
        firstGivers: `${sw.partner} partner thank-you ${sw.partner === 1 ? 'form' : 'forms'} this week`,
      }
    : {};

  const setNum = (k: NumKey, v: string) => {
    setForm((f) => ({ ...f, nums: { ...f.nums, [k]: v } }));
    setDirty(true);
  };

  function pickDate(v: string) {
    setDateInput(v);
    if (!isSunday(v) || v === date) return;
    if (dirty && !window.confirm(`You have changes to ${fmtDate(date)} that aren't saved. Leave them?`)) {
      setDateInput(date);
      return;
    }
    onDate(v);
  }

  function fillFromSite() {
    const next = { ...form.nums };
    let n = 0;
    for (const [k, sug] of Object.entries(suggestions) as [NumKey, { value: number }][]) {
      if (next[k] === '') {
        next[k] = String(sug.value);
        n++;
      }
    }
    setForm((f) => ({ ...f, nums: next }));
    if (n) setDirty(true);
    setMsg({ text: n ? `Filled ${n} empty ${n === 1 ? 'box' : 'boxes'} from the website. Check them, then save.` : 'Nothing to fill: those boxes already have numbers.', tone: '' });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const fail = (text: string, focus?: string) => {
      setMsg({ text, tone: 'err' });
      if (focus) refs.current[focus]?.focus();
    };
    if (!isSunday(dateInput)) return fail('Pick the Sunday these numbers belong to.', 'date');
    if (!name.trim()) return fail('Add your name, so the sheet shows who saved it.', 'name');

    const numbers: Partial<Record<NumKey, number | null>> = {};
    for (const f of FIELDS) {
      const raw = form.nums[f.key].trim().replace(/,/g, '');
      if (raw === '') {
        numbers[f.key] = null;
        continue;
      }
      const v = Number(raw);
      if (!Number.isFinite(v) || v < 0) return fail(`“${f.label}” needs a number of 0 or more.`, f.key);
      numbers[f.key] = Math.round(v);
    }
    for (const f of FIELDS) {
      const part = numbers[f.key];
      const whole = f.partOf ? numbers[f.partOf] : null;
      if (f.partOf && part != null && whole != null && part > whole) {
        return fail(`“${f.label.replace(/^…of those, /, '')}” can't be more than “${FIELD[f.partOf].label}”.`, f.key);
      }
    }

    try {
      localStorage.setItem(NAME_KEY, name.trim());
    } catch {}
    setBusy(true);
    setMsg({ text: 'Saving to the sheet…', tone: '' });
    try {
      const res = await fetch('/api/ofg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, kind: form.kind, note: form.note, story: form.story, savedBy: name.trim(), numbers }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        const code = String(body.error ?? '');
        const field = code.split(':')[1];
        return fail(
          ERRORS[code] ??
            (field && FIELD[field as NumKey]
              ? `Check “${FIELD[field as NumKey].label}”.`
              : "This wasn't saved. Check your connection and press Save again."),
          field,
        );
      }
      setDirty(false);
      await onSaved(date);
      setMsg({ text: `Saved ${fmtDate(date)} to the sheet.`, tone: 'ok' });
    } catch {
      fail("This wasn't saved. Check your connection and press Save again.");
    } finally {
      setBusy(false);
    }
  }

  const latest = lastSunday();
  const hasSuggestions = Object.keys(suggestions).length > 0;

  return (
    <form className={s.stack} onSubmit={save} noValidate>
      <div className={`${s.panel} glass-on-dark`}>
        <h2 className={`${s.panelTitle} display-heading`}>Enter a Sunday</h2>
        <p className={s.sub}>
          Fill in what you have. Leave a box empty if you don&apos;t know it yet; you can come back and add it. Pick a Sunday
          you&apos;ve already entered to change it.
        </p>
        <div className={s.fields}>
          <div className={s.f}>
            <label className={s.label} htmlFor="f_date">
              Sunday
            </label>
            <input
              ref={(el) => {
                refs.current.date = el;
              }}
              id="f_date"
              className={s.input}
              type="date"
              max={addDays(latest, 7)}
              value={dateInput}
              onChange={(e) => pickDate(e.target.value)}
              aria-describedby="f_date_h"
            />
            <span id="f_date_h" className={s.hint}>
              {dateInput && !isSunday(dateInput)
                ? `${fmtDate(dateInput)} isn't a Sunday.`
                : existing
                  ? `Already entered. Saving replaces what's there.`
                  : 'A new Sunday'}
            </span>
          </div>
          <div className={s.f}>
            <label className={s.label} htmlFor="f_kind">
              Kind of Sunday
            </label>
            <select
              id="f_kind"
              className={s.input}
              value={form.kind}
              onChange={(e) => {
                setForm((f) => ({ ...f, kind: e.target.value as Kind }));
                setDirty(true);
              }}
            >
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <div className={s.f}>
            <label className={s.label} htmlFor="f_note">
              Anything unusual
            </label>
            <input
              id="f_note"
              className={s.input}
              type="text"
              maxLength={LIMITS.note}
              placeholder="Heavy rain, public holiday weekend…"
              value={form.note}
              onChange={(e) => {
                setForm((f) => ({ ...f, note: e.target.value }));
                setDirty(true);
              }}
            />
          </div>
        </div>
        {hasSuggestions && (
          <div className={s.siteBar}>
            <p>
              The website&apos;s own forms have numbers for this week. Boxes marked <span className={s.fromSiteTag}>Website</span>{' '}
              can be filled from them.
            </p>
            <button type="button" className={s.ghost} onClick={fillFromSite}>
              Fill empty boxes from the website
            </button>
          </div>
        )}
      </div>

      {FIELD_GROUPS.map((g) => (
        <fieldset key={g.title} className={`${s.panel} ${s.fieldset} glass-on-dark`}>
          <legend className={`${s.legendTitle} display-heading`}>{g.title}</legend>
          <div className={s.fields}>
            {g.fields.map((f) => {
              const sug = suggestions[f.key];
              const ctx = context[f.key];
              const id = `f_${f.key}`;
              const described = [f.hint && `${id}_h`, sug && `${id}_s`, ctx && `${id}_c`].filter(Boolean).join(' ') || undefined;
              return (
                <div key={f.key} className={s.f}>
                  <label className={s.label} htmlFor={id}>
                    {f.label}
                    {sug && <span className={s.fromSiteTag}>Website</span>}
                  </label>
                  <input
                    ref={(el) => {
                      refs.current[f.key] = el;
                    }}
                    id={id}
                    className={s.input}
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    value={form.nums[f.key]}
                    onChange={(e) => setNum(f.key, e.target.value)}
                    aria-describedby={described}
                  />
                  {f.hint && (
                    <span id={`${id}_h`} className={s.hint}>
                      {f.hint}
                    </span>
                  )}
                  {sug && (
                    <span id={`${id}_s`} className={s.suggest}>
                      Website: <b>{fmtInt(sug.value)}</b> ({sug.detail})
                      {form.nums[f.key] !== String(sug.value) && (
                        <button type="button" className={s.useBtn} onClick={() => setNum(f.key, String(sug.value))}>
                          Use {fmtInt(sug.value)}
                        </button>
                      )}
                    </span>
                  )}
                  {ctx && (
                    <span id={`${id}_c`} className={s.hint}>
                      {ctx}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}

      <fieldset className={`${s.panel} ${s.fieldset} glass-on-dark`}>
        <legend className={`${s.legendTitle} display-heading`}>The story</legend>
        <div className={s.f}>
          <label className={s.label} htmlFor="f_story">
            One changed life, in a few lines
          </label>
          <textarea
            ref={(el) => {
              refs.current.story = el;
            }}
            id="f_story"
            className={`${s.input} ${s.textarea}`}
            maxLength={LIMITS.story}
            placeholder="Shared with their permission. No surnames, phone numbers or anything that identifies them."
            value={form.story}
            onChange={(e) => {
              setForm((f) => ({ ...f, story: e.target.value }));
              setDirty(true);
            }}
          />
          <span className={s.hint}>
            {form.story.length} / {LIMITS.story}
          </span>
        </div>
      </fieldset>

      <div className={s.savebar}>
        <div className={`${s.f} ${s.nameField}`}>
          <label className={s.label} htmlFor="f_name">
            Your name
          </label>
          <input
            ref={(el) => {
              refs.current.name = el;
            }}
            id="f_name"
            className={s.input}
            type="text"
            autoComplete="name"
            maxLength={LIMITS.savedBy}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button className={s.btn} type="submit" disabled={busy}>
          {busy ? 'Saving…' : `Save ${fmtShort(date)}`}
        </button>
        <button
          className={s.ghost}
          type="button"
          onClick={() => {
            if (dirty && !window.confirm('Leave your unsaved changes and start a new Sunday?')) return;
            setLoadedFor('');
            onDate(latest);
          }}
        >
          Start a new Sunday
        </button>
        <span className={`${s.msg} ${msg.tone === 'ok' ? s.ok : msg.tone === 'err' ? s.err : ''}`} role="status" aria-live="polite">
          {msg.text}
        </span>
      </div>
    </form>
  );
}

// ---------- All Sundays ----------

function AllView({ weeks, onEdit }: { weeks: Week[]; onEdit: (d: string) => void }) {
  return (
    <div className={`${s.panel} glass-on-dark`}>
      <h2 className={`${s.panelTitle} display-heading`}>All Sundays</h2>
      <p className={s.sub}>Every Sunday entered, newest first. Choose a row to change it.</p>
      {!weeks.length ? (
        <p className={s.status}>No Sundays entered yet.</p>
      ) : (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                {['Sunday', 'Attendance', '4-wk avg', 'Room fill', 'First-time', 'Reached 48h', 'Came back', 'Sign-ups', 'Giving (₦)', 'Commitments', 'Last saved'].map(
                  (h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {weeks
                .map((w, i) => ({ w, d: derived(weeks, i) }))
                .reverse()
                .map(({ w, d }) => (
                  <tr key={w.date} tabIndex={0} onClick={() => onEdit(w.date)} onKeyDown={(e) => e.key === 'Enter' && onEdit(w.date)}>
                    <th scope="row">
                      {fmtDate(w.date)}
                      {w.kind === 'thanksgiving' ? ' · T' : ''}
                    </th>
                    <td>{fmtInt(d.att)}</td>
                    <td>{fmtInt(d.avg4)}</td>
                    <td>{fmtPct(d.fill)}</td>
                    <td>{fmtInt(w.first)}</td>
                    <td>{fmtPct(d.reach)}</td>
                    <td>{fmtInt(w.returned)}</td>
                    <td>{fmtInt(w.serveUps)}</td>
                    <td>{fmtInt(w.giving)}</td>
                    <td>{fmtInt(w.commit)}</td>
                    <td>{w.savedAt ? `${fmtShort(w.savedAt.slice(0, 10))}${w.savedBy ? ` · ${w.savedBy}` : ''}` : '—'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
