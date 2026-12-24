import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { z } from 'zod';
import type { RecallItem } from '../shared/memory';
import type { Conversation } from '../shared/types';
import { deleteConversation, listConversations } from './api';
import { IconClock, IconWarning } from './components/Glyphs';
import { Sidebar } from './components/Sidebar';
import { Thread } from './components/Thread';
import { rescueDrafts } from './drafts';
import { syncServerClock } from './serverClock';

export function App() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<string | null>(() => { try { return localStorage.getItem('reprise.conversation'); } catch { return null; } });
  const selection = useRef(selected);
  const [threadKey, setThreadKey] = useState(0);
  const [target, setTarget] = useState<RecallItem | null>(null);
  const [error, setError] = useState('');
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [clock, setClock] = useState<string | null>(null);
  const latestRefresh = useRef(0);
  const remembered = useRef(selected); // until the first list shows whether it still exists
  async function refresh() {
    // Refreshes overlap; an older reply must not bring back a deleted conversation.
    const current = ++latestRefresh.current;
    try {
      const list = await listConversations();
      if (current !== latestRefresh.current) return;
      // A conversation remembered from an earlier visit may since have been deleted. Continue in a new one, with any
      // unsent text, instead of an error that retrying cannot fix.
      const gone = remembered.current;
      remembered.current = null;
      if (gone && selection.current === gone && !list.some(conversation => conversation.id === gone)) {
        const typing = document.activeElement instanceof HTMLTextAreaElement;
        rescueDrafts(gone);
        flushSync(() => select(null)); // the new composer must exist before it can take over the caret
        const composer = document.querySelector<HTMLTextAreaElement>('.composer textarea');
        if (typing && composer) { composer.focus(); composer.setSelectionRange(composer.value.length, composer.value.length); }
      }
      setConversations(list); setHistoryLoaded(true); setError('');
    } catch { if (current === latestRefresh.current) setError('Could not load conversations. Please try again.'); }
  }
  useEffect(() => {
    void refresh();
    void fetch('/api/health').then(r => r.json()).then(data => {
      const health = z.object({ clockOverridden: z.boolean(), now: z.string() }).parse(data);
      if (health.clockOverridden) { setClock(health.now); syncServerClock(health.now); }
    }).catch(() => {});
  }, []);
  function rememberSelection(id: string | null) {
    selection.current = id;
    setSelected(id);
    remember(id);
  }
  function select(id: string | null) {
    setTarget(null); rememberSelection(id); setThreadKey(key => key + 1); setError('');
  }
  function navigateRecall(item: RecallItem) {
    if (item.conversationId !== selected) {
      rememberSelection(item.conversationId); setThreadKey(key => key + 1);
    }
    setError(''); setTarget(item);
  }
  function created(id: string) { rememberSelection(id); void refresh(); }
  async function remove(id: string) {
    // The confirmation lives in the sidebar's options menu; this is only reached once confirmed.
    try {
      await deleteConversation(id);
      if (selection.current === id) {
        select(null);
        document.querySelector<HTMLButtonElement>('.new-chat')?.focus();
      }
      await refresh();
    }
    catch { setError('Could not delete the conversation. Try again from its options menu.'); }
  }
  const current = conversations.find(conversation => conversation.id === selected);
  const context = { title: selected ? current ? current.title || 'Untitled conversation' : 'Conversation' : null, origin: current?.origin };
  return <>
    <a className="skip-link" href="#chat">Skip to conversation</a>
    <div className="app-shell">
      <Sidebar historyState={historyLoaded ? 'ready' : error ? 'unavailable' : 'loading'} conversations={conversations} selected={selected} now={clock ?? undefined} context={context} onSelect={id => select(id)} onNew={() => select(null)} onDelete={id => void remove(id)} />
      <div className="workspace">
        {clock && <div className="clock-notice" role="status"><IconClock /><span className="clock-text"><span className="clock-label">Test clock active: now = </span><span className="clock-instant">{clock}</span></span></div>}
        {error && <div className="app-notice" role="alert"><IconWarning /><span>{error}</span><button type="button" className="btn btn-secondary btn-sm" onClick={() => void refresh()}>Reload conversations</button></div>}
        <Thread key={threadKey} conversationId={selected} title={context.title} origin={context.origin} onCreated={created} onChange={() => void refresh()} historyEmpty={historyLoaded && conversations.length === 0} target={target} onRecall={navigateRecall} onTargetHandled={() => setTarget(null)} />
      </div>
    </div>
  </>;
}

function remember(id: string | null) {
  try { if (id) localStorage.setItem('reprise.conversation', id); else localStorage.removeItem('reprise.conversation'); } catch { /* Navigation works without browser storage. */ }
}
