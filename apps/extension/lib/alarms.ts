/** The extension's timers: retry offline saves every minute, look for new outlier alerts every 30 minutes. */
export const ALARMS: { name: string; info: { periodInMinutes: number; delayInMinutes?: number } }[] = [
  { name: 'vl-flush', info: { periodInMinutes: 1 } },
  { name: 'vl-jobs', info: { periodInMinutes: 1 } },
  { name: 'vl-alerts', info: { periodInMinutes: 30, delayInMinutes: 1 } },
];

interface AlarmsApi {
  get(name: string): Promise<{ name: string } | undefined | null>;
  create(name: string, info: { periodInMinutes: number; delayInMinutes?: number }): unknown;
}

/**
 * Makes sure both timers exist. They used to be made only on install or update, but Chrome may drop alarms when it
 * restarts, and then offline saves stopped retrying and alerts stopped arriving until the extension was reloaded.
 * Answers the names it had to make again.
 */
export async function ensureAlarms(api: AlarmsApi): Promise<string[]> {
  const made: string[] = [];
  for (const a of ALARMS) {
    const have = await Promise.resolve(api.get(a.name)).catch(() => null);
    if (!have) { await Promise.resolve(api.create(a.name, a.info)); made.push(a.name); }
  }
  return made;
}
