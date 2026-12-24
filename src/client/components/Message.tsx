import { createContext, memo, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Components } from 'react-markdown';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Citation } from './Citation';
import { BrandMark, IconStop, IconWarning } from './Glyphs';
import { ResearchStatus } from './ResearchStatus';
import { SourceLabels, citedMarkers } from './SourceLabels';
import { RecallRow } from './RecallChip';
import type { RecallItem } from '../../shared/memory';
import { citationMarkdown } from '../citationMarkdown';
import { sourceDateLabel } from '../sourceLabels';
import type { MessageDTO } from '../../shared/types';

// An image inside a link renders as text, so a second link is never nested in the first.
const InsideLink = createContext(false);
// Which marker of this answer is in focus. Passed by context so the Markdown component map stays
// stable: rebuilding it on every render would remount every marker and drop its open state.
const MarkerFocus = createContext<{ active: number | null; railed: boolean; onMarker: (n: number, open: boolean) => void }>({ active: null, railed: false, onMarker: () => {} });
const dateOptions: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
const timeOptions: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

// Memoized: each streamed token and each keystroke re-renders the thread, and re-parsing every earlier answer's Markdown is costly.
export const Message = memo(function Message({ message, running = false, onRecall, highlighted = false, showDate = true, showFailureReason = true }: { message: MessageDTO; running?: boolean; onRecall?: (item: RecallItem) => void; highlighted?: boolean; showDate?: boolean; showFailureReason?: boolean }) {
  const user = message.role === 'user';
  const [active, setActive] = useState<number | null>(null);
  // Labels hang one by one only when this answer has just finished streaming; history loads still.
  const wasRunning = useRef(running);
  const [fresh, setFresh] = useState(false);
  if (wasRunning.current !== running) { if (wasRunning.current && !running) setFresh(true); wasRunning.current = running; }
  const onMarker = useCallback((n: number, open: boolean) => setActive(current => open ? n : current === n ? null : current), []);
  const article = useRef<HTMLElement>(null);
  const [railed, setRailed] = useState(false);
  useLayoutEffect(() => {
    const label = active === null ? null : article.current?.querySelector<HTMLElement>(`.label[data-marker="${active}"]`);
    const rail = label?.closest<HTMLElement>('.labels-scroll');
    // In the rail layout the rail scrolls on its own: bring the whole active label into it (never the thread).
    const view = article.current?.closest('.thread')?.getBoundingClientRect();
    if (label && rail && view && rail.scrollHeight > rail.clientHeight) {
      // Fit the label into the part of the rail actually on screen (the rail can extend below the thread's view).
      const railBox = rail.getBoundingClientRect(), box = label.getBoundingClientRect();
      const visibleTop = Math.max(railBox.top, view.top), visibleBottom = Math.min(railBox.bottom, view.bottom);
      if (box.bottom > visibleBottom) rail.scrollTop += Math.min(box.bottom - visibleBottom, box.top - visibleTop);
      else if (box.top < visibleTop) rail.scrollTop -= visibleTop - box.top;
    }
    const box = rail && rail.scrollHeight > rail.clientHeight ? rail.getBoundingClientRect() : view;
    const rect = label?.getBoundingClientRect();
    // The card stays closed only when the whole label, excerpt included, is visible.
    setRailed(Boolean(rect && view && box && rect.top >= Math.max(view.top, box.top) - 1 && rect.bottom <= Math.min(view.bottom, box.bottom) + 1));
  }, [active]);
  const focus = useMemo(() => ({ active, railed, onMarker }), [active, railed, onMarker]);
  const searchIds = useMemo(() => message.evidence?.searches.map(search => search.id) ?? [], [message.evidence]);
  const components = useMemo<Components>(() => ({ img: ({ src, alt }) => {
        const insideLink = useContext(InsideLink);
        const url = typeof src === 'string' && /^https?:\/\//i.test(src) ? src : '';
        let host = ''; try { host = url ? new URL(url).hostname : ''; } catch { /* inert below */ }
        if (!host) return <span className="blocked-image">Image removed{alt ? `: ${alt}` : ''}</span>;
        if (insideLink) return <span className="blocked-image">Image not loaded: {alt || host}</span>;
        return <a className="blocked-image" href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label={`Image not loaded: ${alt || host}. Opens external image in a new tab`}>Image not loaded: {alt || host}</a>;
    }, table: ({ children, node: _node, ...props }) => <div className="table-scroll" role="region" aria-label="Table" tabIndex={0}><table {...props}>{children}</table></div>, a: function Anchor({ href, children, node: _node, ...props }) {
        const { active, railed, onMarker } = useContext(MarkerFocus);
        const marker = href?.match(/^#citation-(\d+)$/);
        if (!href) return <span>{children}</span>; // urlTransform removed an address Reprise will not open
        if (!marker) return <a {...props} href={href} target="_blank" rel="noopener noreferrer"><InsideLink.Provider value>{children}</InsideLink.Provider></a>;
        const n = Number(marker[1]);
        const observations = message.evidence?.sources.filter(source => source.n === n) ?? [];
        const record = message.evidence?.citations.find(c => c.marker === n);
        const source = observations.find(source => source.sourceId === record?.sourceId) ?? observations[0];
        // Older answers can have a stored observation but no citation check for this marker.
        const citation = record ?? (source && (running || observations.length === 1)
          ? { marker: n, sourceId: source.sourceId, state: 'unchecked' as const, detail: null } : undefined);
        if (!citation && running) return <span className="citation-marker is-pending">[{n}]</span>;
        return <Citation timezone={message.timezone} marker={n} citation={citation} source={source} observations={observations} searchIds={searchIds} linked={active === n} railed={railed && active === n} onActive={onMarker} />;
      } }), [message.evidence, message.timezone, running, searchIds]);
  const date = message.localDate ? sourceDateLabel(message.localDate, dateOptions) : '';
  const time = message.localDate ? sourceDateLabel(message.createdAt, { ...timeOptions, timeZone: message.timezone }) : '';
  const failureReason = showFailureReason ? message.failureReason : undefined;
  return <article ref={article} id={`message-${message.id}`} tabIndex={user ? -1 : undefined} className={`message ${message.role}${highlighted ? ' recall-highlight' : ''}`} aria-label={user ? 'Your message' : 'Reprise answer'}>
    <div className="message-label">{user ? 'You' : <><BrandMark />Reprise</>}{message.localDate && <time className="message-time" dateTime={message.createdAt}> · {showDate ? `${date}, ${time}` : time}</time>}</div>
    {message.localDate && <time className="dateline tnum" dateTime={message.createdAt}>{showDate && <span>{date}</span>}<span>{time}</span></time>}
    <div className="message-main">
      {!user && !!message.recall?.length && <RecallRow items={message.recall} onNavigate={onRecall} />}
      {!user && message.evidence && <ResearchStatus timezone={message.timezone} searches={message.evidence.searches} sources={message.evidence.sources} running={running && message.evidence.searches.some(s => s.status === 'pending')} />}
      {user ? <div className="message-bubble"><p>{message.content}</p></div> : <div className="prose"><MarkerFocus.Provider value={focus}><Markdown remarkPlugins={[remarkGfm, citationMarkdown]} urlTransform={url => /^(https?:\/\/|#citation-\d+$)/i.test(url) ? url : ''} components={components}>{message.content}</Markdown></MarkerFocus.Provider></div>}
      {message.status !== 'complete' && <p className={`outcome ${message.status === 'interrupted' ? 'is-interrupted' : 'is-failed'}`}>{message.status === 'interrupted' ? <IconStop /> : <IconWarning />}<span>{message.status === 'interrupted' ? 'Stopped · This answer is incomplete.' : `Answer failed · ${failureReason ?? 'This answer is incomplete.'}`}</span></p>}
    </div>
    {!user && message.evidence && !running && <SourceLabels timezone={message.timezone} markers={citedMarkers(message.content)} sources={message.evidence.sources} citations={message.evidence.citations} searchIds={searchIds} active={active} onActive={setActive} fresh={fresh} />}
  </article>;
});
