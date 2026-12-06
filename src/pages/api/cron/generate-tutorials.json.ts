import type { APIRoute } from 'astro';
import { tutorialAdminRepository } from '../../../lib/infrastructure/repositories/TutorialAdminRepository';
import { runDailyTutorialGeneration } from '../../../lib/application/services/runDailyTutorialGeneration';

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function handleTutorialCron(
  request: Request,
  startingSlot: number,
  count = 1,
): Promise<Response> {
  const cronSecret = import.meta.env.CRON_SECRET || process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error('[Cron Tutoriales] CRON_SECRET no está configurado.');
    return json({ success: false, error: 'El cron no está configurado.' }, 500);
  }

  if (request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return json({ success: false, error: 'No autorizado.' }, 401);
  }

  if (
    !Number.isInteger(startingSlot)
    || !Number.isInteger(count)
    || startingSlot < 1
    || count < 1
    || startingSlot + count - 1 > 2
  ) {
    return json({ success: false, error: 'El rango de slots debe quedar entre 1 y 2.' }, 400);
  }

  let runId: string | undefined;
  try { runId = await tutorialAdminRepository.startCronRun(startingSlot, count); }
  catch { console.error('[Cron Tutoriales] No se pudo registrar el inicio.'); }
  try {
    const run = await runDailyTutorialGeneration({
      date: new Date(),
      count,
      startingSlot,
    });

    const status = run.failed === run.requested ? 'failed' : run.failed > 0 ? 'partial' : run.created === 0 ? 'skipped' : 'completed';
    if (runId) {
      try { await tutorialAdminRepository.finishCronRun(runId, { status, created: run.created, skipped: run.skipped, failed: run.failed, details: run.results }); }
      catch { console.error('[Cron Tutoriales] No se pudo cerrar el registro.'); }
    }
    if (run.failed === run.requested) {
      return json({ success: false, message: 'No se pudo generar ningún tutorial.', ...run }, 500);
    }

    if (run.failed > 0) {
      return json({ success: false, message: 'La ejecución terminó parcialmente.', ...run }, 207);
    }

    return json({ success: true, message: 'Ejecución diaria completada.', ...run }, 200);
  } catch {
    if (runId) {
      try { await tutorialAdminRepository.finishCronRun(runId, { status: 'failed', created: 0, skipped: 0, failed: count, details: [], error_code: 'UnhandledGenerationError' }); }
      catch { console.error('[Cron Tutoriales] No se pudo registrar el error.'); }
    }
    console.error('[Cron Tutoriales] La ejecución diaria terminó con un error no controlado.');
    return json({ success: false, error: 'Error interno durante la ejecución diaria.' }, 500);
  }
}

export const GET: APIRoute = async ({ request }) => handleTutorialCron(request, 1, 2);

export const maxDuration = 300;
