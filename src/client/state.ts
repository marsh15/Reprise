import type { ConversationPage, MessageDTO, TurnEvent } from '../shared/types';
type Page = Omit<ConversationPage, 'conversation'>;
export type ChatState = Page & { busy: boolean; assistantId: string | null; error: string | null; olderCount: number };
export const initialState: ChatState = {
  messages: [], busy: false, assistantId: null, error: null, olderBefore: null, hasNewer: false, retryableUser: null, olderCount: 0,
};
type Action = { type: 'load'; messages: MessageDTO[] } | { type: 'page'; page: Page; mode: 'replace' | 'older' | 'refresh' }
  | { type: 'begin'; user: MessageDTO; retry: boolean } | { type: 'event'; event: TurnEvent } | { type: 'error' | 'rejected'; message: string } | { type: 'idle' };
export function chatReducer(state: ChatState, action: Action): ChatState {
  switch (action.type) {
    case 'load': return { ...state, messages: action.messages, error: action.messages.some(message => message.id === state.assistantId && message.status === 'complete') ? null : state.error };
    case 'page': {
      const { messages, olderBefore, hasNewer, retryableUser } = action.page;
      if (action.mode === 'older') return { ...state, messages: [...messages, ...state.messages], olderBefore, olderCount: state.olderCount + messages.length };
      const overlap = action.mode === 'refresh' ? state.messages.findIndex(message => message.id === messages[0]?.id) : -1;
      const prefix = overlap > 0 ? state.messages.slice(Math.max(0, overlap - state.olderCount), overlap) : [];
      const loaded = chatReducer(state, { type: 'load', messages: [...prefix, ...messages] });
      const cursor = !prefix.length ? olderBefore : prefix[0] === state.messages[0] ? state.olderBefore : prefix[0].seq;
      return { ...loaded, olderBefore: cursor, hasNewer, retryableUser, olderCount: prefix.length };
    }
    case 'begin': return { ...state, busy: true, assistantId: null, error: null, messages: action.retry ? state.messages : [
      ...state.messages, { ...action.user, seq: (state.messages.at(-1)?.seq ?? 0) + 1 },
    ] };
    case 'idle': return { ...state, busy: false };
    case 'rejected': return { ...state, busy: false, error: action.message, messages: state.messages.filter(message => message.id !== 'pending') };
    case 'error': return { ...state, busy: false, error: action.message, messages: state.messages.map(message => message.id === state.assistantId ? { ...message, status: 'interrupted' } : message) };
    case 'event': {
      const event = action.event;
      if (!state.busy) return state;
      switch (event.type) {
        case 'turn.started': {
          if (state.assistantId) return state;
          const messages = state.messages.map(m => m.id === 'pending' ? { ...m, id: event.userMessageId } : m);
          if (!messages.some(m => m.id === event.assistantMessageId)) messages.push({ id: event.assistantMessageId, role: 'assistant', content: '', status: 'complete', createdAt: new Date().toISOString(), localDate: '', seq: (messages.at(-1)?.seq ?? 0) + 1, replyTo: event.userMessageId });
          return { ...state, messages, assistantId: event.assistantMessageId };
        }
        case 'recall': return { ...state, messages: state.messages.map(message => message.id === state.assistantId ? { ...message, recall: event.items } : message) };
        case 'search.started':
        case 'search.finished':
        case 'citations': return { ...state, messages: state.messages.map(message => {
          if (message.id !== state.assistantId) return message;
          const evidence = message.evidence ?? { searches: [], sources: [], citations: [] };
          if (event.type === 'search.started') return { ...message, evidence: {
            ...evidence, searches: [...evidence.searches, ...event.searches],
          } };
          if (event.type === 'search.finished') return { ...message, evidence: {
            ...evidence, searches: [...evidence.searches.filter(search => search.id !== event.search.id), event.search],
            sources: [...evidence.sources, ...event.sources],
          } };
          return { ...message, evidence: { ...evidence, sources: event.sources ?? evidence.sources, citations: event.citations } };
        }) };
        case 'answer.delta': return { ...state, messages: state.messages.map(m => m.id === state.assistantId ? { ...m, content: m.content + event.text } : m) };
        case 'answer.reset': return { ...state, messages: state.messages.map(m => m.id === state.assistantId ? { ...m, content: '' } : m) };
        case 'turn.completed': return event.assistantMessageId === state.assistantId ? { ...state, busy: false } : state;
        case 'turn.error': return { ...state, busy: false, error: event.message, messages: state.messages.map(m => m.id === state.assistantId ? { ...m, status: event.code === 'cancelled' ? 'interrupted' : 'failed' } : m) };
      }
    }
  }
}
