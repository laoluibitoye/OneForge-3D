// ONEFORGE Know: the team's weekly numbers, entered on the unlisted /ofg page.
//
// Shared by the page (components/ofg) and its API (app/api/ofg). Every Sunday is one row on the
// "Weekly insights" tab of the website's form-entries Google Sheet, keyed by its date. The column
// headings below are what the sheet shows: the API matches columns by heading, so they can be
// reordered in the sheet, but renaming one would disconnect it.

export const SHEET_TAB = 'Weekly insights';

export const SEATS = 300;
export const REACH_TARGET = 0.9;
export const FILL_TRIGGER = 0.7;
export const TRIGGER_RUN = 8;

export const KINDS = [
  { value: 'regular', label: 'Regular' },
  { value: 'thanksgiving', label: 'Thanksgiving Sunday' },
  { value: 'special', label: 'Special Sunday' },
] as const;
export type Kind = (typeof KINDS)[number]['value'];

export const NUM_KEYS = [
  'adults',
  'juniors',
  'team',
  'first',
  'reached',
  'returned',
  'invited',
  'mixNever',
  'mixStepped',
  'mixMoving',
  'nextstep',
  'commit',
  'baptisms',
  'serveUps',
  'firstShifts',
  'within14',
  'jTeam',
  'jCleared',
  'giving',
  'firstGivers',
  'whatsapp',
  'youtube',
] as const;
export type NumKey = (typeof NUM_KEYS)[number];

export type Week = {
  date: string;
  kind: Kind;
  note: string;
  story: string;
  savedBy: string;
  savedAt: string | null;
} & Record<NumKey, number | null>;

/** Counts from the website's own forms for one Sunday's week (that Sunday through the Saturday after). */
export type SiteWeek = {
  /** /welcome "Connect with us" cards */
  connect: number;
  /** /welcome "I'm new to faith" cards */
  faith: number;
  /** /welcome "Serve with us" cards */
  serve: number;
  /** "Say hello" (/connect) entries about serving */
  helloServing: number;
  /** every "Say hello" entry */
  hello: number;
  /** "Say hello" entries that asked to be added to the WhatsApp community */
  whatsappOptIns: number;
  /** /partner "Let us say thank you" forms */
  partner: number;
  /** "Say hello" plan-a-visit entries that picked this Sunday (counted by the Sunday they chose, not when they wrote) */
  planned: number;
};
export const EMPTY_SITE_WEEK: SiteWeek = { connect: 0, faith: 0, serve: 0, helloServing: 0, hello: 0, whatsappOptIns: 0, partner: 0, planned: 0 };

export type FieldDef = {
  key: NumKey;
  /** The label on the page. */
  label: string;
  /** The column heading on the sheet. */
  column: string;
  hint?: string;
  /** This number is a part of another one, so it can't be bigger than it. */
  partOf?: NumKey;
  /** Whole naira, not a head count. */
  money?: boolean;
  /** A suggested value worked out from the website's own form entries for that week. */
  fromSite?: (s: SiteWeek) => { value: number; detail: string };
};

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export const FIELD_GROUPS: { title: string; fields: FieldDef[] }[] = [
  {
    title: 'The room',
    fields: [
      { key: 'adults', label: 'Adults', column: 'Adults', hint: 'The fixed-moment count' },
      { key: 'juniors', label: 'ONEFORGE Juniors', column: 'ONEFORGE Juniors' },
      { key: 'team', label: 'Serving team', column: 'Serving team' },
    ],
  },
  {
    title: 'Guests and the Guest Journey',
    fields: [
      { key: 'first', label: 'First-time guests', column: 'First-time guests' },
      {
        key: 'reached',
        label: 'Reached within 48 hours',
        column: 'Reached within 48 hours',
        hint: "Of this Sunday's first-timers. Add it on Tuesday.",
        partOf: 'first',
      },
      { key: 'returned', label: 'Came back from an earlier Sunday', column: 'Came back from an earlier Sunday' },
      {
        key: 'invited',
        label: 'Came because someone invited them',
        column: 'Came because someone invited them',
        hint: "Of this Sunday's first-timers",
        partOf: 'first',
      },
      { key: 'mixNever', label: 'Church was never part of my life', column: 'Church was never part of my life' },
      { key: 'mixStepped', label: "I'd stepped away from church", column: "I'd stepped away from church" },
      {
        key: 'mixMoving',
        label: 'Church was a regular part of my life',
        column: 'Church was a regular part of my life',
        hint: 'These three answers come from the guest card',
      },
      {
        key: 'nextstep',
        label: 'Next Step cards completed',
        column: 'Next Step cards completed',
        hint: 'The /welcome cards: Connect with us, New to faith and Serve with us',
        fromSite: (s) => ({
          value: s.connect + s.faith + s.serve,
          detail: `${plural(s.connect, 'Connect')}, ${plural(s.faith, 'New to faith')}, ${plural(s.serve, 'Serve')}`,
        }),
      },
    ],
  },
  {
    title: 'Meeting Jesus',
    fields: [
      { key: 'commit', label: 'First-time commitments to Christ', column: 'First-time commitments to Christ' },
      {
        key: 'baptisms',
        label: 'Baptisms',
        column: 'Baptisms',
        hint: 'Baptism is its own event; count it in the week it happened',
      },
    ],
  },
  {
    title: 'Serving',
    fields: [
      {
        key: 'serveUps',
        label: 'New serve sign-ups',
        column: 'New serve sign-ups',
        hint: 'Serve with us on /welcome, plus Say hello about serving',
        fromSite: (s) => ({
          value: s.serve + s.helloServing,
          detail: `${plural(s.serve, 'Serve with us card')}, ${plural(s.helloServing, 'Say hello entry', 'Say hello entries')}`,
        }),
      },
      { key: 'firstShifts', label: 'First shifts this week', column: 'First shifts this week' },
      {
        key: 'within14',
        label: '…of those, within 14 days of signing up',
        column: 'First shifts within 14 days of signing up',
        partOf: 'firstShifts',
      },
      { key: 'jTeam', label: 'ONEFORGE Juniors team members', column: 'ONEFORGE Juniors team members' },
      {
        key: 'jCleared',
        label: '…of those, safeguarding cleared',
        column: 'Juniors team safeguarding cleared',
        partOf: 'jTeam',
      },
    ],
  },
  {
    title: 'Giving and reach',
    fields: [
      {
        key: 'giving',
        label: 'Giving received this week (₦)',
        column: 'Giving received (₦)',
        hint: 'From the reconciled bank statements, all accounts',
        money: true,
      },
      { key: 'firstGivers', label: 'First-time givers', column: 'First-time givers', hint: 'A count only. Names stay with finance.' },
      { key: 'whatsapp', label: 'WhatsApp community members', column: 'WhatsApp community members' },
      { key: 'youtube', label: 'YouTube views over 1 minute', column: 'YouTube views over 1 minute' },
    ],
  },
];

export const FIELDS: FieldDef[] = FIELD_GROUPS.flatMap((g) => g.fields);
export const FIELD = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<NumKey, FieldDef>;

/** The sheet's other columns. "Total in the room" is worked out on save, so the sheet can be read on its own. */
export const COLUMNS = {
  date: 'Sunday',
  kind: 'Kind of Sunday',
  note: 'Anything unusual',
  total: 'Total in the room',
  story: 'The story',
  savedBy: 'Saved by',
  savedAt: 'Last saved',
} as const;

export const LIMITS = { note: 120, story: 600, savedBy: 60, count: 10_000_000, money: 1_000_000_000_000 };

// ---------- dates (Lagos is UTC+1 all year, no daylight saving) ----------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LAGOS_OFFSET_MS = 60 * 60_000;

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const utcDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

export function isSunday(iso: string): boolean {
  if (!ISO_DATE.test(iso)) return false;
  const d = utcDate(iso);
  return !Number.isNaN(d.getTime()) && isoOf(d) === iso && d.getUTCDay() === 0;
}

/** The Sunday on or before a moment, by the clock in Lagos. */
export function sundayOf(when: Date | number | string): string | null {
  const t = new Date(when).getTime();
  if (Number.isNaN(t)) return null;
  const lagos = new Date(t + LAGOS_OFFSET_MS);
  lagos.setUTCDate(lagos.getUTCDate() - lagos.getUTCDay());
  return isoOf(lagos);
}

/** The most recent Sunday in Lagos (today, if it's Sunday). */
export const lastSunday = () => sundayOf(Date.now())!;

export function addDays(iso: string, days: number): string {
  const d = utcDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return isoOf(d);
}

export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function fmtShort(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

// ---------- numbers ----------

export const fmtInt = (v: number | null | undefined) => (v == null ? '—' : Math.round(v).toLocaleString('en-NG'));
export const fmtPct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 100)}%`);
export const fmtNgn = (v: number | null | undefined) => (v == null ? '—' : `₦${Math.round(v).toLocaleString('en-NG')}`);
export const fmtNgnShort = (v: number | null | undefined) =>
  v == null
    ? '—'
    : v >= 1e6
      ? `₦${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}m`
      : v >= 1e3
        ? `₦${Math.round(v / 1e3)}k`
        : `₦${Math.round(v)}`;

// Empty boxes are left out of every sum and average: they never count as zero.
const present = (xs: (number | null)[]) => xs.filter((v): v is number => v != null);
export const sum = (xs: (number | null)[]) => {
  const p = present(xs);
  return p.length ? p.reduce((a, b) => a + b, 0) : null;
};
export const avg = (xs: (number | null)[]) => {
  const p = present(xs);
  return p.length ? p.reduce((a, b) => a + b, 0) / p.length : null;
};

/** Everyone in the room: adults + Juniors + serving team. Empty only if all three are. */
export function total(w: Pick<Week, 'adults' | 'juniors' | 'team'>): number | null {
  const parts = [w.adults, w.juniors, w.team];
  return parts.every((v) => v == null) ? null : parts.reduce<number>((a, b) => a + (b ?? 0), 0);
}

/** The `n` Sundays entered up to and including index `i` (weeks sorted oldest first). */
export const windowAt = (weeks: Week[], i: number, n: number) => weeks.slice(Math.max(0, i - n + 1), i + 1);

export type Derived = {
  att: number | null;
  prevAtt: number | null;
  avg4: number | null;
  fill: number | null;
  firstShare: number | null;
  reach: number | null;
  back6: number | null;
  within14: number | null;
  safe: number | null;
  giveAvg4: number | null;
};

export function derived(weeks: Week[], i: number): Derived {
  const w = weeks[i];
  const prev = i > 0 ? weeks[i - 1] : null;
  const att = total(w);
  const avg4 = avg(windowAt(weeks, i, 4).map(total));
  const six = windowAt(weeks, i, 6);
  const ret6 = sum(six.map((x) => x.returned));
  const first6 = sum(six.map((x) => x.first));
  return {
    att,
    prevAtt: prev ? total(prev) : null,
    avg4,
    fill: avg4 == null ? null : avg4 / SEATS,
    firstShare: w.first != null && att ? w.first / att : null,
    reach: w.reached != null && w.first ? w.reached / w.first : null,
    back6: ret6 != null && first6 ? ret6 / first6 : null,
    within14: w.within14 != null && w.firstShifts ? w.within14 / w.firstShifts : null,
    safe: w.jCleared != null && w.jTeam ? w.jCleared / w.jTeam : null,
    giveAvg4: avg(windowAt(weeks, i, 4).map((x) => x.giving)),
  };
}

/** How many Sundays in a row, ending at index `i`, the room was above the second-service line. */
export function fillRun(weeks: Week[], i: number): number {
  let run = 0;
  for (let j = i; j >= 0 && run < TRIGGER_RUN; j--) {
    const f = derived(weeks, j).fill;
    if (f == null || f < FILL_TRIGGER) break;
    run++;
  }
  return run;
}

export function emptyWeek(date: string): Week {
  return {
    date,
    // First Sunday of the month is Thanksgiving Sunday.
    kind: Number(date.slice(8)) <= 7 ? 'thanksgiving' : 'regular',
    note: '',
    story: '',
    savedBy: '',
    savedAt: null,
    ...(Object.fromEntries(NUM_KEYS.map((k) => [k, null])) as Record<NumKey, null>),
  };
}
