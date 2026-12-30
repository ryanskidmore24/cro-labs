import { handleSchedule } from '@vercel/schedules';
import { deleteOldData } from '@/lib/data/cleanup';

export const maxDuration = 300;

/** Runs daily. vercel.json makes this private: only Vercel's scheduler can call it. */
export const POST = handleSchedule(async () => {
  const result = await deleteOldData();
  console.log('Old data deleted:', JSON.stringify(result));
  if (result.failed > 0) throw new Error(`Old data of ${result.failed} accounts could not be deleted`);
});
