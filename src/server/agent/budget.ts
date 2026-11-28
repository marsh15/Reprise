export const BUDGET = {
  maxRounds: 3, maxQueriesPerRound: 5, maxQueriesPerTurn: 10,
  searchTimeoutMs: 8_000, researchDeadlineMs: 25_000, finalModelTimeoutMs: 60_000,
  resultsPerQuery: 5, excerptChars: 1_500,
} as const;
