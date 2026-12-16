/** The shared five-minute trigger keeps the original follow-up cadence. Cove receives changes at commit. */
export function scheduledJobs(time: number, followUps: boolean) {
  const minute = new Date(time).getUTCMinutes();
  const first = minute % 15 === 0 ? ['/api/cron/connected-accounts'] : [];
  if (followUps) first.push('/api/cron/follow-ups');
  const hourly = minute === 0 ? ['/api/cron/cove-net', '/api/cron/property-feed'] : [];
  return {first, hourly};
}
