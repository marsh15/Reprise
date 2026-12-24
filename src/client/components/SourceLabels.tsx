import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { demoCitationDetail, type CitationRecord, type SourceRecord } from '../../shared/research';
import { citationMarkers } from '../../shared/markers';
import { publishedDateLabel, safeSourceUrl, sourceDateLabel } from '../sourceLabels';
import { DemoTag, IconCheck, IconDash, IconWarning, Mark } from './Glyphs';

// Wall labels for the observations an answer cites, hung beside it. They restate only what the
// evidence ledger holds, with the same wording as the citation card: no new claims.
const dateOnly: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
const dateTime: Intl.DateTimeFormatOptions = { ...dateOnly, hour: 'numeric', minute: '2-digit' };

export const citedMarkers = (content: string) => [...new Set(citationMarkers(content))];

export function SourceLabels({ markers, sources, citations, searchIds, active, onActive, fresh = false, timezone }: {
  markers: number[]; sources: SourceRecord[]; citations: CitationRecord[]; searchIds: string[];
  active: number | null; onActive: (marker: number | null) => void; fresh?: boolean; timezone?: string;
}) {
  const labels = markers.flatMap(n => {
    const observations = sources.filter(source => source.n === n)
      .sort((a, b) => Date.parse(a.retrievedAt) - Date.parse(b.retrievedAt));
    return observations.length ? [{ n, observations, citation: citations.find(c => c.marker === n) }] : [];
  });
  const scroller = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState({ above: false, below: false });
  function updateOverflow() {
    const rail = scroller.current;
    if (!rail) return;
    const above = rail.scrollTop > 1;
    // The list's own height, not scrollHeight: labels sliding into place would count as overflow and leave a false hint.
    const list = rail.firstElementChild as HTMLElement;
    const below = list.offsetHeight - rail.clientHeight - rail.scrollTop > 1;
    setHidden(current => current.above === above && current.below === below ? current : { above, below });
  }
  const hasLabels = labels.length > 0;
  useLayoutEffect(() => {
    const rail = scroller.current;
    if (!rail) return;
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(rail);
    observer.observe(rail.firstElementChild!);
    updateOverflow();
    return () => observer.disconnect();
  }, [hasLabels]);
  if (!hasLabels) return null;
  return <aside className={`labels${active !== null ? ' has-active' : ''}${fresh ? ' is-fresh' : ''}`} aria-label="Cited sources">
    {(hidden.above || hidden.below) && <p className="labels-overflow">
      {hidden.above && hidden.below ? 'More sources above and below' : hidden.above ? 'More sources above ↑' : 'More sources below ↓'}
    </p>}
    <div className="labels-scroll" ref={scroller} onScroll={updateOverflow} tabIndex={hidden.above || hidden.below ? 0 : undefined} role="group" aria-label="Source labels">
      <ol>{labels.map(({ n, observations, citation }, index) => {
        const lead = observations.find(source => source.sourceId === citation?.sourceId) ?? observations.at(-1)!;
        const url = safeSourceUrl(lead.url);
        const host = url?.hostname.replace(/^www\./, '');
        return <li key={n} className={`label${active === n ? ' is-active' : ''}`} data-marker={n} style={{ '--i': index } as CSSProperties}
          onMouseEnter={() => onActive(n)} onMouseLeave={() => onActive(null)}
          onFocus={() => onActive(n)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onActive(null); }}>
          <span className="label-number tnum">Obs. {n}</span>
          <strong className="label-title">{url ? <a href={url.href} target="_blank" rel="noopener noreferrer">{lead.title || host}</a> : lead.title || 'Source'}</strong>
          <span className="label-site">{host || 'Invalid source address'}{observations.some(o => o.fixture) && <> <DemoTag /></>}</span>
          <span className="label-published tnum">Published {lead.publishedAt ? publishedDateLabel(lead.publishedAt, dateOnly) : 'date unknown'}</span>
          <span className="label-observations">{observations.map(observation => {
            const current = searchIds.includes(observation.searchId);
            return <span className="label-observation" key={observation.sourceId}>
              <Mark kind={current ? 'current' : 'historical'} />
              <span>Retrieved <span className="tnum">{sourceDateLabel(observation.retrievedAt, { ...dateTime, timeZone: timezone })}</span> <span className="label-provenance">{current ? 'for this answer' : 'for an earlier answer'}</span></span>
            </span>;
          })}</span>
          {lead.excerpt && <span className="label-excerpt">Excerpt: {lead.excerpt}</span>}
          {citation?.state === 'verified' && <span className="label-check is-verified"><IconCheck />Numbers and dates found; meaning not checked.</span>}
          {citation?.state === 'unchecked' && !(lead.fixture && citation.detail === demoCitationDetail) && <span className="label-check"><IconDash />No numbers or dates checked.</span>}
          {citation?.state === 'unverified' && <span className="label-check is-unverified"><IconWarning />Not found in the cited excerpt{citation.detail ? `: ${citation.detail.replace(/^not found in (?:cited excerpt|source):\s*/i, '')}` : '.'}</span>}
        </li>;
      })}</ol>
    </div>
  </aside>;
}
