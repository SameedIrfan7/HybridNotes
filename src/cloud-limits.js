// Courtesy limits only. Enforce abuse protection in Firebase AI Logic quotas + App Check.
const KEY = 'hybridnotes_cloud_usage_v1';
const DAY = 24 * 60 * 60 * 1000;
export const CLOUD_LIMITS = Object.freeze({ perMinute: 6, perDay: 60, maxInputChars: 24000, maxOutputTokens: 2048 });
function limitError(message) { const error = new Error(message); error.name = "CloudUsageLimitError"; return error; }
export function reserveCloudRequest(storage, now = Date.now(), inputChars = 0) {
  if (inputChars > CLOUD_LIMITS.maxInputChars) throw limitError('Please shorten this note or start a new chat before using cloud AI.');
  let entries;
  try { entries = JSON.parse(storage.getItem(KEY) || '[]'); } catch { entries = []; }
  if (!Array.isArray(entries)) entries = [];
  entries = entries.filter(t => Number.isFinite(t) && t > now - DAY);
  if (entries.length >= CLOUD_LIMITS.perDay) throw limitError('Cloud AI is paused for today. Please try tomorrow, or use on-device AI. Your notes are still available.');
  if (entries.filter(t => t > now - 60000).length >= CLOUD_LIMITS.perMinute) throw limitError('Please wait a minute before another cloud request. Your notes are saved.');
  storage.setItem(KEY, JSON.stringify([...entries, now]));
}
export async function reserveBrowserCloudRequest(inputChars) {
  const reserve = () => reserveCloudRequest(localStorage, Date.now(), inputChars);
  if (navigator.locks?.request) return navigator.locks.request(KEY, reserve);
  return reserve();
}
