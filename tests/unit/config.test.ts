import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/server/config';

const keys = { LLM_API_KEY: 'test-llm', TAVILY_API_KEY: 'test-search' };

describe('configuration boundary', () => {
  it('applies the run contract defaults and freezes the result', () => {
    const config = parseConfig(keys);
    expect(config).toMatchObject({ PORT: 5173, LLM_MODEL: 'gpt-6-luna', LOG_LEVEL: 'info', REPRISE_DB_PATH: './data/reprise.db' });
    expect(Object.isFrozen(config)).toBe(true);
  });

  it.each([
    { LLM_API_KEY: '' }, { TAVILY_API_KEY: '  ' }, { PORT: '0' },
    { PORT: '65536' }, { PORT: 'abc' }, { LLM_BASE_URL: 'invalid' },
    { LOG_LEVEL: 'verbose' }, { LLM_REASONING_EFFORT: 'max' },
    { REPRISE_NOW: 'tomorrow' }, { REPRISE_NOW: '2026-11-11T10:00:00' },
    // The API key is sent to this endpoint, so it must not travel in clear text over a network.
    { LLM_BASE_URL: 'http://api.example.com/v1' }, { LLM_BASE_URL: 'http://192.168.1.20:8080/v1' },
    { LLM_BASE_URL: 'http://localhost.example.com/v1' }, { LLM_BASE_URL: 'ftp://api.example.com/v1' },
  ])('rejects invalid configuration %o', (invalid) => {
    expect(() => parseConfig({ ...keys, ...invalid })).toThrow(/set a valid/);
  });

  it.each([
    'https://api.openai.com/v1', 'https://openrouter.ai/api/v1',
    'http://localhost:11434/v1', 'http://127.0.0.1:8080/v1', 'http://127.1.2.3/v1', 'http://[::1]:8080/v1',
  ])('accepts an HTTPS or loopback endpoint %s', (url) => {
    expect(parseConfig({ ...keys, LLM_BASE_URL: url }).LLM_BASE_URL).toBe(url);
  });

  it('reports every invalid field without echoing supplied values', () => {
    expect(() => parseConfig({ ...keys, LLM_BASE_URL: 'secret-value', PORT: 'secret-port' }))
      .toThrow('LLM_BASE_URL: set a valid LLM_BASE_URL in .env (see .env.example).\nPORT: set a valid PORT in .env (see .env.example).');
  });
});
