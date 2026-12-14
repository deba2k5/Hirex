// Private scheduled function (Vercel Schedules): the mail agent's clock on the serverless deployment.
// It has no public URL; only Vercel's scheduler can invoke it. See "schedules" in vercel.json.
import { handleSchedule } from '@vercel/schedules';

export const POST = handleSchedule(async (metadata) => {
  // skip stale deliveries after an outage: the next run catches up anyway
  if (metadata?.scheduledAt && Date.now() - new Date(metadata.scheduledAt).getTime() > 20 * 60_000) return;
  const { runScheduledTick } = await import('../server/lib/scheduler.js');
  const summary = await runScheduledTick();
  console.log(JSON.stringify({ level: 'info', msg: 'scheduled tick', ...summary }));
});
