import type { Metadata } from 'next';
import { OfgApp } from '@/components/ofg/OfgApp';
import { PageShell } from '@/components/site/Site';

// Unlisted, for the ONEFORGE team only: where the weekly numbers are entered and read (ONEFORGE Know).
// Nothing on the site links here. It is left out of the sitemap, and out of robots.txt too, since
// robots.txt is public and would give the address away. Search engines are told not to index it
// (here and by an X-Robots-Tag header in next.config.mjs), and the numbers themselves sit behind
// the team code (OFG_ACCESS_CODE), so the address alone shows nothing.
export const metadata: Metadata = {
  title: 'ONEFORGE Know',
  description: 'For the ONEFORGE team.',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false, noimageindex: true } },
  referrer: 'no-referrer',
};

export default function Page() {
  return (
    <PageShell snap={false}>
      <OfgApp />
    </PageShell>
  );
}
