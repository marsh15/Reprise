import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { scenarios } from '../../evals/scenarios';

const exec = promisify(execFile);
const childTimeout = 60_000;
const testTimeout = childTimeout + 15_000;

async function runEval(args: string[], expectedExit = 0) {
  const dir = await mkdtemp(join(tmpdir(), 'reprise-eval-'));
  const prefix = join(dir, 'report');
  try {
    let exitCode = 0;
    try {
      await exec(process.execPath, ['--import', 'tsx', 'evals/run.ts', '--output-prefix', prefix, ...args], {
        timeout: childTimeout, killSignal: 'SIGKILL',
        env: { ...process.env, LLM_API_KEY: '', TAVILY_API_KEY: '', LLM_BASE_URL: 'https://api.openai.com/v1', LLM_MODEL: 'gpt-6-luna', LLM_REASONING_EFFORT: 'none' },
      });
    } catch (error) {
      if ((error as { code?: unknown }).code !== expectedExit) throw error;
      exitCode = expectedExit;
    }
    expect(exitCode).toBe(expectedExit);
    const [json, markdown] = await Promise.all([readFile(prefix + '.json', 'utf8'), readFile(prefix + '.md', 'utf8')]);
    return { report: JSON.parse(json), markdown };
  } finally { await rm(dir, { recursive: true, force: true }); }
}

it('runs the reproducible mock harness while explicitly withholding model scores', async () => {
  const { report, markdown } = await runEval(['--mock']);
  expect(report.mode).toBe('mock'); expect(report.metrics).toBeNull(); expect(report.blocked).toBeNull();
  expect(report.rows).toHaveLength(scenarios.length); expect(report.rows.every((row: { failures: unknown[] }) => row.failures.length === 0)).toBe(true);
  expect(report.rows.find((row: {id:string}) => row.id === 'D1').result.evidence.sources[0].fixture).toBe(true);
  expect(report.rows[0].inputHash).toMatch(/^[a-f0-9]{64}$/);
  expect(report.automatedTargetsMet).toBeNull(); expect(report.humanReview).toBe('pending');
  expect(report.category).toBe('mock_agent_integration');
  expect(report.rows.find((row: {id:string}) => row.id === 'C1').trace.requests).toHaveLength(2);
  expect(report.rows[0].measurements).toMatchObject({ ttftMs: null, latencyMs: null, estimatedUsd: null, measuredUsd: null });
  expect(markdown).toContain('| Scenario | Priority | Result | TTFT ms | Total ms |');
  expect(markdown).toContain('Queries:'); expect(markdown).toContain('Warnings:');
}, testTimeout);

it.each([
  [['--mock', '--live'], 'separate modes'],
  [['--mock', '--only', 'D1,typo'], 'Unknown scenario'],
  [['--record'], 'requires --cassette-dir'],
  [['--model'], 'requires a value'],
])('rejects invalid CLI selection %j before running any scenario', async (args, reason) => {
  const { report } = await runEval(args, 2);
  expect(report.blocked).toContain(reason); expect(report.rows).toEqual([]); expect(report.automatedTargetsMet).toBeNull();
}, testTimeout);

it('reports absent credentials as untested with unknown usage and cost, not a zero score', async () => {
  const { report } = await runEval([], 2);
  expect(report.blocked).toContain('LLM_API_KEY absent');
  expect(report.metrics).toMatchObject({ p0PassRate: null, inputTokens: null, outputTokens: null, medianEstimatedUsdPerTurn: null, toolCallReliability: null });
  expect(report.untested).toHaveLength(scenarios.length);
}, testTimeout);
