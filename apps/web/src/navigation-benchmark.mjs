/** Anonymous, local-only UX timing. No network, project names, IDs, inputs or secrets. */
const ALLOWED = new Set(['project_switch', 'project_create', 'command_search', 'team_create', 'team_link', 'join_navigation']);
const RESULTS = new Set(['completed', 'cancelled']);
const MAX_RECORDS = 200;
const WINDOW_MS = 30 * 86400_000;
export function sanitizeNavigationMetrics(raw, now = Date.now()) {
  try {
    const items = JSON.parse(raw ?? '[]');
    if (!Array.isArray(items)) return [];
    return items.filter(item => item && ALLOWED.has(item.action) && RESULTS.has(item.outcome) && Number.isSafeInteger(item.durationMs) && item.durationMs >= 0 && item.durationMs <= 600_000 && Number.isSafeInteger(item.at) && item.at <= now && item.at >= now - WINDOW_MS).map(({ action, outcome, durationMs, at }) => ({ action, outcome, durationMs, at })).slice(-MAX_RECORDS);
  } catch { return []; }
}
export function appendNavigationMetric(raw, metric, now = Date.now()) {
  if (!metric || !ALLOWED.has(metric.action) || !RESULTS.has(metric.outcome) || !Number.isFinite(metric.durationMs)) return JSON.stringify(sanitizeNavigationMetrics(raw, now));
  const value = { action: metric.action, outcome: metric.outcome, durationMs: Math.min(600_000, Math.max(0, Math.round(metric.durationMs))), at: now };
  return JSON.stringify([...sanitizeNavigationMetrics(raw, now), value].slice(-MAX_RECORDS));
}
export function metricCsv(raw, now = Date.now()) {
  return 'action,outcome,duration_ms,recorded_at_utc\n' + sanitizeNavigationMetrics(raw, now).map(item => `${item.action},${item.outcome},${item.durationMs},${new Date(item.at).toISOString()}`).join('\n') + '\n';
}
// The setting defaults to OFF. The only durable data is bounded numeric metrics.
export function recordNavigationMetric(action, outcome, durationMs) {
  try {
    if (localStorage.getItem('echodrop-local-ux-measurement-v1') !== 'yes') return;
    const key = 'echodrop-local-ux-measurements-v1';
    localStorage.setItem(key, appendNavigationMetric(localStorage.getItem(key), { action, outcome, durationMs }));
  } catch { /* Private mode or unavailable storage must never interrupt a workflow. */ }
}
