// What the person can do about a failed answer depends on why the provider refused it.
export function failureMessage(error: string | undefined) {
  if (error === 'llm_truncated') return 'The model reached its length limit, so this answer is cut off. Retry, or ask for a shorter answer.';
  if (error === 'llm_filtered') return "The model provider's content filter stopped this answer. Try wording the question differently.";
  const status = Number(/^llm_http_(\d{3})$/.exec(error ?? '')?.[1]);
  if (status === 401 || status === 403) return 'The model provider rejected the API key. Check LLM_API_KEY, then retry.';
  if (status === 404) return "The model provider couldn't find the configured model. Check LLM_MODEL, then retry.";
  if (status === 429) return 'The model provider is rate-limiting this key, or its credit has run out. Wait, then retry.';
  if (status >= 400 && status < 500) return 'The model provider rejected the request. Retry; if it keeps failing, check the server log.';
  return "I couldn't finish this answer — the model didn't respond.";
}
