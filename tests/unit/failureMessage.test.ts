import { expect, it } from 'vitest';
import { failureMessage } from '../../src/server/turns/service';

it('tells the person why the model provider refused an answer', () => {
  expect(failureMessage('llm_http_401')).toMatch(/rejected the API key/);
  expect(failureMessage('llm_http_403')).toMatch(/rejected the API key/);
  expect(failureMessage('llm_http_404')).toMatch(/LLM_MODEL/);
  expect(failureMessage('llm_http_429')).toMatch(/rate-limiting/);
  expect(failureMessage('llm_http_400')).toMatch(/rejected the request/);
  for (const error of ['llm_http_500', 'model_or_stream_failure', undefined]) expect(failureMessage(error)).toBe("I couldn't finish this answer — the model didn't respond.");
});
