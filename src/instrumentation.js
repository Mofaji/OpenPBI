// Next.js calls this once when the website starts.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') (await import('./server/refresh.mjs')).startSchedule();
}
