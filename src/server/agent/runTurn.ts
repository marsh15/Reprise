import type OpenAI from 'openai';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import type { Emit, MessageDTO, TurnStats } from '../../shared/types';
import type { Evidence, Search } from '../../shared/research';
import { clipHistoricalText } from '../memory/context';
import type { RecallPacket } from '../../shared/memory';
import type { Config } from '../config';
import { chatToolParameters } from '../llm/client';
import { createSearchWeb } from '../search/tavily';
import { createClock } from '../clock';
import { BUDGET } from './budget';
import { assembleMessages, buildContextBlock } from './prompt';
import { createSourceRegistry, sourceIndex } from './sourceRegistry';
import { checkCitations, citationMarkers, citationStatements } from './citations';
import { modelStep } from './modelStep';
import { researchRound, type ResearchBudget } from './researchRound';

export type Llm = Pick<OpenAI, 'chat'>;
export type TurnResult = { text: string; status: MessageDTO['status']; stats: TurnStats; evidence?: Evidence; error?: string };
export type RunTurn = (input: { packet: RecallPacket; userText: string; signal: AbortSignal; emit: Emit }) => Promise<TurnResult>;
const FINAL_NOTE = 'Research budget reached. Answer now using the evidence above; say clearly what you could not verify.';
const CITATION_REVISION = 'Revise your last answer. Keep its conclusions and supported facts. Check each cited figure against its actual excerpt. Label each source date explicitly as Published or Retrieved and match it to that metadata. Remove unsupported figures and dates. Place each price citation immediately after its supported clause, within the same sentence or table cell. Remove redundant prices from verdicts and unsupported historical amounts or totals. Do not add claims or use tools. Return the full revised answer.';
const hasUncitedPrice = (answer: string) => citationStatements(answer).some(statement =>
  /[$€£₹]\s*\d|\d\s*(?:USD|EUR|GBP|INR)\b/i.test(statement) && !citationMarkers(statement).length);
export function createRunTurn(llm: Llm, config: Config, options: {
  search?: Search; now?: () => Date; budget?: Partial<ResearchBudget>;
} = {}): RunTurn {
  chatToolParameters(config);
  const search = options.search ?? createSearchWeb(config.TAVILY_API_KEY);
  const now = options.now ?? createClock(config.REPRISE_NOW).now;
  const budget = { ...BUDGET, ...options.budget };
  return async ({ packet: memory, userText, signal, emit }) => {
    const started = performance.now();
    const stats: TurnStats = { searches: 0, sources: 0, latencyMs: 0, ttftMs: null, inputTokens: 0, outputTokens: 0, usageComplete: true, modelCalls: 0, toolCalls: 0, invalidToolCalls: 0 };
    const initialSources = [...memory.recalledTurns.flatMap(t => t.sources), ...memory.carriedSources];
    const registry = createSourceRegistry(initialSources.map(source => ({ ...source, excerpt: clipHistoricalText(source.excerpt, 600) })));
    const historicalIds = new Set(initialSources.map(source => source.sourceId));
    const evidence: Evidence = { searches: [], sources: registry.sources, citations: [] };
    const seen = new Set<string>();
    const researchSignal = AbortSignal.any([signal, AbortSignal.timeout(budget.researchDeadlineMs)]);
    // The SDK's fetch timeout ends at response headers. Keep a deadline through the final SSE body.
    const finalModelSignal = () => AbortSignal.any([signal, AbortSignal.timeout(budget.finalModelTimeoutMs)]);
    const recalledIds = new Set(memory.recalledTurns.flatMap(t => [t.userMessage.id, ...(t.assistantMessage ? [t.assistantMessage.id] : [])]));
    const recent = memory.currentConversation.filter(message => !recalledIds.has(message.id));
    const context: ChatCompletionMessageParam[] = assembleMessages(recent, userText, buildContextBlock(memory, registry.sources, userText));
    let text = ''; let errorCode: string | undefined; let status: MessageDTO['status'] = 'complete';
    try {
      signal.throwIfAborted();
      if (memory.clarification) { text = memory.clarification; await emit({ type: 'answer.delta', text }); }
      for (let round = 1; !memory.clarification && round <= budget.maxRounds + 1; round++) {
        signal.throwIfAborted();
        const toolsAllowed = round <= budget.maxRounds && !researchSignal.aborted && seen.size < budget.maxQueriesPerTurn;
        if (!toolsAllowed) context.push({ role: 'system', content: FINAL_NOTE });
        let calls;
        try {
          calls = await modelStep({ llm, config, messages: [...context, ...(registry.sources.length ? [{ role: 'system' as const, content: sourceIndex(registry.sources, historicalIds) }] : [])], signal: toolsAllowed ? researchSignal : finalModelSignal(),
            toolsAllowed, emit, stats, started, onText: draft => { text = draft; }, onReset: () => { text = ''; } });
        } catch (error) {
          if (toolsAllowed && researchSignal.aborted && !signal.aborted) {
            text = ''; stats.ttftMs = null; stats.usageComplete = false;
            await emit({ type: 'answer.reset' });
            // A truncated model step has no complete tool-call message to replay.
            context.push({ role: 'system', content: FINAL_NOTE });
            await modelStep({ llm, config, messages: [...context, ...(registry.sources.length ? [{ role: 'system' as const, content: sourceIndex(registry.sources, historicalIds) }] : [])], signal: finalModelSignal(), toolsAllowed: false, emit, stats, started,
              onText: draft => { text = draft; }, onReset: () => { text = ''; } });
            break;
          }
          throw error;
        }
        if (!calls.length) break;
        stats.toolCalls = (stats.toolCalls ?? 0) + calls.length;
        context.push({ role: 'assistant', content: null, tool_calls: calls });
        const results = await researchRound({ calls, round, budget, seen, searches: evidence.searches,
          registry, search, signal: researchSignal, emit, now, stats });
        context.push(...results);
      }
      const priorChecks = checkCitations(text, registry.entries);
      evidence.citations = priorChecks;
      if (registry.entries.size && seen.size && !researchSignal.aborted && (stats.modelCalls ?? 0) < budget.maxRounds + 1
        && (hasUncitedPrice(text) || priorChecks.some(citation => citation.state === 'unverified' || citation.state === 'invalid'))) {
        const firstTokenMs = stats.ttftMs;
        let revised = '';
        try {
          // Buffer the revision so a rejected or timed-out attempt never replaces the visible draft.
          await modelStep({ llm, config, messages: [...context,
            { role: 'assistant', content: text }, { role: 'system', content: sourceIndex(registry.sources, historicalIds) },
            { role: 'system', content: CITATION_REVISION }], signal: researchSignal, toolsAllowed: false,
            emit: async () => {}, stats, started, onText: draft => { revised = draft; }, onReset: () => { revised = ''; } });
        } catch {
          revised = ''; stats.usageComplete = false;
        } finally {
          stats.ttftMs = firstTokenMs;
        }
        signal.throwIfAborted();
        if (revised && !hasUncitedPrice(revised)) {
          const checks = checkCitations(revised, registry.entries);
          const verified = new Set(checks.filter(citation => citation.state === 'verified').map(citation => citation.marker));
          if (verified.size && checks.every(citation => citation.state !== 'invalid' && citation.state !== 'unverified')
            && priorChecks.every(citation => citation.state !== 'verified' || verified.has(citation.marker))) {
            text = revised;
            evidence.citations = checks;
            await emit({ type: 'answer.reset' });
            await emit({ type: 'answer.delta', text: revised });
          }
        }
      }
      signal.throwIfAborted();
    } catch (error) {
      status = signal.aborted ? 'interrupted' : 'failed'; stats.usageComplete = false;
      errorCode = signal.aborted ? 'cancelled' : error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? `llm_http_${error.status}` : 'model_or_stream_failure';
      evidence.citations = checkCitations(text, registry.entries);
    }
    stats.searches = seen.size; stats.sources = registry.entries.size;
    stats.latencyMs = Math.round(performance.now() - started);
    return { text, status, stats, evidence, ...(errorCode ? { error: errorCode } : {}) };
  };
}
