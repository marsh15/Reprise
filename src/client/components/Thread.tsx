import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { ApiError, cancelTurn, getConversation, sendTurn, type HistoryPosition } from '../api';
import { chatReducer, initialState } from '../state';
import type { MessageDTO, TurnRequest } from '../../shared/types';
import { clearPendingTurn, readPendingTurn, savePendingTurn } from '../pendingTurn';
import { sourceDateLabel } from '../sourceLabels';
import { serverNow } from '../serverClock';
import { Message } from './Message';
import { Composer } from './Composer';
import { DemoTag, IconArrowRight, IconReturn, IconWarning, Mark } from './Glyphs';
import type { RecallItem } from '../../shared/memory';
import type { Conversation } from '../../shared/types';

const startingPoints = [
  { text: "What's new in the latest Postgres release?", kind: 'current' as const },
  { text: 'Compare Neon and Supabase pricing for a small team', kind: 'current' as const },
  { text: 'What did we talk about yesterday?', kind: 'historical' as const },
];

// Unsent text per conversation, so opening another conversation does not discard it. Memory only: it ends with the page.
const drafts = new Map<string | null, string>();

export function Thread({ conversationId, title = null, origin, onCreated, onChange, historyEmpty = false, target, onRecall, onTargetHandled }: { conversationId: string | null; title?: string | null; origin?: Conversation['origin']; onCreated: (id: string) => void; onChange: () => void; historyEmpty?: boolean; target: RecallItem | null; onRecall: (item: RecallItem) => void; onTargetHandled: () => void }) {
  const [state, dispatch] = useReducer(chatReducer, initialState);
  const [draft, setDraft] = useState(() => drafts.get(conversationId) ?? '');
  const [navigationError, setNavigationError] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One value, because these exclude each other: opening, fetching older messages, failed to open, or ready.
  const [history, setHistory] = useState<'loading' | 'paging' | 'failed' | 'ready'>(conversationId ? 'loading' : 'ready');
  const loading = history === 'loading', paging = history === 'paging', loadError = history === 'failed';
  const following = useRef(true);
  const id = useRef(conversationId);
  const request = useRef<AbortController | null>(null);
  const historyRequest = useRef<AbortController | null>(null);
  const requestedAnchor = useRef<RecallItem | null>(null);
  const scrollAnchor = useRef<{ element: HTMLElement; top: number } | null>(null);
  const thread = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const unacknowledged = useRef<TurnRequest | null>(null);
  const stopRequested = useRef(false); // presentation only: tells a user-initiated Stop from a failure
  const bottom = useRef<HTMLDivElement>(null);
  async function load(position: HistoryPosition = {}) {
    if (!id.current) return;
    historyRequest.current?.abort();
    const controller = new AbortController();
    historyRequest.current = controller;
    const older = position.before !== undefined;
    setHistory(older ? 'paging' : 'loading');
    let outcome: 'ready' | 'failed' = 'ready';
    setNavigationError(null);
    try {
      const page = await getConversation(id.current, position, AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]));
      if (historyRequest.current !== controller || controller.signal.aborted) return;
      const pending = unacknowledged.current;
      const unsaved = !older && !page.hasNewer && pending && !pending.retryOfUserMessageId && !page.messages.some(message => message.clientMessageId === pending.clientMessageId);
      if (unsaved) page.messages.push(pendingUser(pending.text, (page.messages.at(-1)?.seq ?? 0) + 1));
      if (older) {
        following.current = false;
        const first = document.getElementById(`message-${state.messages[0]?.id}`);
        if (first) scrollAnchor.current = { element: first, top: first.getBoundingClientRect().top };
      } else following.current = !page.hasNewer;
      dispatch({ type: 'page', page, mode: older ? 'older' : 'replace' });
    } catch {
      if (historyRequest.current !== controller || controller.signal.aborted) return;
      if (older) setNavigationError('Could not load older messages. Try again.');
      else if (!position.around) outcome = 'failed';
    } finally {
      if (historyRequest.current === controller && !controller.signal.aborted) {
        historyRequest.current = null;
        setHistory(outcome);
      }
    }
  }
  useEffect(() => {
    mounted.current = true;
    const saved = readPendingTurn(conversationId);
    if (saved) {
      unacknowledged.current = saved;
      dispatch({ type: 'load', messages: [pendingUser(saved.text)] });
      dispatch({ type: 'error', message: 'The last request was not acknowledged. Retry to recover your saved message.' });
    }
    if (conversationId) void load();
    return () => {
      mounted.current = false; request.current?.abort(); historyRequest.current?.abort();
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    };
  }, []);
  useLayoutEffect(() => {
    const anchor = scrollAnchor.current;
    scrollAnchor.current = null;
    if (anchor && thread.current) thread.current.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top;
  }, [state.messages]);
  useEffect(() => { if (following.current && !target && !highlighted && state.messages.length) bottom.current?.scrollIntoView({ block: 'end' }); }, [state.messages]); // no messages: nothing to follow, so the empty state stays at the top on short screens
  useEffect(() => {
    if (!target || loading) return;
    if (loadError) { onTargetHandled(); return; }
    const message = state.messages.find(item => item.id === target.messageId && item.role === 'user');
    const element = message && document.getElementById(`message-${message.id}`);
    if (element && message) {
      setNavigationError(null);
      element.scrollIntoView({ block: 'center' }); element.focus({ preventScroll: true });
      setHighlighted(message.id);
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
      highlightTimer.current = setTimeout(() => setHighlighted(null), 2000);
    } else if (requestedAnchor.current !== target) {
      if (request.current || paging) return;
      requestedAnchor.current = target;
      void load({ around: target.messageId });
      return;
    } else {
      setNavigationError('The recalled conversation or message could not be found. It may have been deleted.');
    }
    onTargetHandled();
  }, [target, loading, loadError, paging, state.busy, state.messages, onTargetHandled]);
  function changeDraft(text: string) {
    setDraft(text);
    if (text) drafts.set(id.current, text); else drafts.delete(id.current);
  }
  function clearPending(input: TurnRequest) {
    unacknowledged.current = null;
    clearPendingTurn(input);
  }
  async function send(text: string, retry?: MessageDTO, recovering?: TurnRequest) {
    if (request.current || historyRequest.current || state.hasNewer || unacknowledged.current && !recovering) return;
    const controller = new AbortController(); request.current = controller; stopRequested.current = false;
    const input: TurnRequest = recovering || { conversationId: id.current ?? undefined, clientMessageId: crypto.randomUUID(), text,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, retryOfUserMessageId: retry?.id };
    unacknowledged.current = input;
    savePendingTurn(input);
    following.current = true; setNavigationError(null);
    dispatch({ type: 'begin', retry: Boolean(retry || recovering), user: pendingUser(text) });
    let rejected = false;
    try {
      await sendTurn(input, controller.signal, event => {
        if (!mounted.current || request.current !== controller) return;
        if (event.type === 'turn.started') {
          clearPending(input);
          if (id.current !== event.conversationId) {
            // Text typed while the conversation was being created belongs to it, not to the next new one.
            const typed = drafts.get(id.current) ?? '';
            changeDraft(''); id.current = event.conversationId; changeDraft(typed);
          }
          onCreated(event.conversationId);
        }
        dispatch({ type: 'event', event });
      });
    } catch (error) {
      if (mounted.current) {
        rejected = error instanceof ApiError && !error.retryable;
        if (rejected) {
          clearPending(input);
          if (!input.retryOfUserMessageId) changeDraft(drafts.get(id.current) || input.text);
        }
        dispatch({ type: rejected ? 'rejected' : 'error', message: controller.signal.aborted ? 'Answer interrupted. Retry your saved message.' : error instanceof Error ? error.message : 'Connection lost. Retry your saved message.' });
      }
    } finally {
      if (mounted.current) {
        // The DB is authoritative, including completed-request replay and failed attempts.
        if (id.current && !unacknowledged.current) {
          try {
            const page = await getConversation(id.current, {}, AbortSignal.timeout(5000));
            if (mounted.current) dispatch({ type: 'page', page, mode: 'refresh' });
          }
          catch {
            if (mounted.current) {
              if (rejected) setHistory('failed');
              else setNavigationError('Could not refresh this conversation. Reopen it from the conversation list to load saved messages.');
            }
          }
        }
        if (mounted.current) { request.current = null; dispatch({ type: 'idle' }); onChange(); }
      }
    }
  }
  function stop() {
    const controller = request.current; stopRequested.current = true;
    if (id.current && !unacknowledged.current) void cancelTurn(id.current).catch(() => controller?.abort());
    else controller?.abort();
  }
  const visibleUser = state.messages.findLast(message => message.role === 'user');
  const questionDate = !loadError && !loading ? visibleUser?.localDate : undefined;
  const lastUser = state.retryableUser && state.retryableUser.seq > (visibleUser?.seq ?? 0) ? state.retryableUser : visibleUser;
  const reply = lastUser && state.messages.findLast(message => message.replyTo === lastUser.id);
  const retryable = unacknowledged.current || lastUser && (!reply || reply.status !== 'complete');
  const active = state.messages.find(message => message.id === state.assistantId);
  const searching = active?.evidence?.searches.some(search => search.status === 'pending');
  const status = !state.busy ? '' : !state.assistantId ? 'Sending…' : searching ? 'Researching…' : active?.content ? 'Writing answer…' : 'Thinking…';
  const empty = !loading && !loadError && state.messages.length === 0;
  // A user Stop that ended the reply reads as a warning, not an error. Failures and transport errors stay errors.
  const stopped = reply?.status === 'interrupted' && stopRequested.current;
  // The date line is shown once per local calendar day; the time is always shown.
  let previousDay: string | null = null;
  const showDate = state.messages.map(message => {
    const day = message.localDate || null;
    const first = day !== null && day !== previousDay;
    if (day) previousDay = day;
    return first;
  });
  const showRetry = !loading && !loadError && !paging && !state.hasNewer && !state.busy && !request.current && retryable;
  const Title = empty || !conversationId ? 'p' : 'h1';
  return <main id="chat" className="chat" tabIndex={-1} aria-label="Conversation">
    <div className={`context-bar${state.hasNewer ? ' has-history-jump' : ''}${questionDate ? ' has-question-date' : ''}`}>
      <Title className={`context-title${conversationId ? '' : ' is-placeholder'}`} title={conversationId ? title ?? undefined : undefined}>{conversationId ? title || 'Untitled conversation' : 'New conversation'}</Title>
      {conversationId && origin === 'fixture' && <DemoTag />}
      {questionDate && <time className="context-date tnum" dateTime={questionDate}>Asked {sourceDateLabel(questionDate, { day: 'numeric', month: 'short', year: 'numeric' })}</time>}
      {state.hasNewer && <button type="button" className="btn btn-secondary btn-sm history-latest" disabled={loading || paging} onClick={() => void load()}>Back to latest</button>}
    </div>
    <div className="thread" ref={thread} aria-busy={loading || paging} onScroll={event => {
      const element = event.currentTarget; following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    }}>
      <div className={`thread-column${empty ? ' is-empty' : ''}${navigationError || state.error || showRetry ? ' has-recovery' : ''}`}>
        {!loading && !loadError && state.olderBefore !== null && <button type="button" className="btn btn-secondary btn-sm history-older"
          disabled={paging || Boolean(request.current)} onClick={() => void load({ before: state.olderBefore! })}>
          {paging ? 'Loading older messages…' : 'Load older messages'}
        </button>}
        {loading ? <p className="loading-state" role="status"><span className="spinner" aria-hidden="true" />Loading conversation…</p> : loadError ? <div role="alert" className="notice is-error">
          <IconWarning /><p>Could not load this conversation. It may be unavailable or deleted.</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Try loading again</button>
        </div> : empty ? <section className="empty" aria-label="Start a conversation">
          <h1 className="empty-statement"><span>What we discussed then.</span><span>What we can verify now.</span></h1>
          <p className="empty-lede">I search the web when it helps, cite what I find, and remember our past conversations. Conversations are saved on this device.</p>
          <ul className="starts">{startingPoints.map(point => <li key={point.text}><button type="button" className="start-row" onClick={() => void send(point.text)}><Mark kind={point.kind} /><span>{point.text}</span><IconArrowRight className="start-arrow" /></button></li>)}</ul>
          <p className="legend"><span><Mark kind="current" />Searched for an answer</span><span><Mark kind="historical" />From earlier conversations</span></p>
          {historyEmpty && <p className="empty-tip">Tip: run <code>npm run seed:demo</code> to add labelled demo history.</p>}
        </section> : state.messages.map((message, index) => <Message key={message.id} message={message} showDate={showDate[index]} running={state.busy && message.id === state.assistantId} onRecall={onRecall} highlighted={message.id === highlighted} showFailureReason={message.id !== state.assistantId || message.failureReason !== state.error} />)}
        <p className={`turn-status${searching ? ' is-echo' : ''}`} role="status" aria-live="polite" aria-atomic="true">{status ? <><span className="status-dot" aria-hidden="true" />{status}</> : state.assistantId && active?.status === 'complete' ? <span className="visually-hidden">Answer complete.</span> : ''}</p>
        {(navigationError || state.error || showRetry) && <div className="recovery">
          {navigationError && <p role="alert" className="notice is-error"><IconWarning /><span>{navigationError}</span></p>}
          {state.error && <p role="alert" className={`notice ${stopped ? 'is-warning' : 'is-error'}`}><IconWarning /><span>{state.error}</span></p>}
          {showRetry && <button type="button" className="btn btn-secondary retry" onClick={() => {
            const pending = unacknowledged.current;
            if (pending) void send(pending.text, undefined, pending);
            else if (lastUser) void send(lastUser.content, lastUser);
          }}><IconReturn />Retry answer</button>}
        </div>}
        <div ref={bottom} />
      </div>
    </div>
    <Composer busy={state.busy} disabled={loading || loadError || paging || state.hasNewer || !state.busy && Boolean(request.current || unacknowledged.current)} text={draft} onTextChange={changeDraft} onSend={send} onStop={stop} />
  </main>;
}

function pendingUser(text: string, seq = 0): MessageDTO {
  const now = serverNow();
  const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return { id: 'pending', role: 'user', content: text, status: 'complete', createdAt: now.toISOString(), localDate, seq, replyTo: null };
}
