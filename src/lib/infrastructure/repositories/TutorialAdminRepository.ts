import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Tutorial } from '../../domain/models/Tutorial';

/**
 * Repositorio exclusivo de servidor para escrituras administrativas.
 *
 * No se exporta el cliente ni se reutiliza en rutas públicas: el rol de
 * servicio omite RLS y solo debe existir dentro de funciones de servidor.
 */
export class TutorialAdminRepository {
  private client: SupabaseClient | null = null;
  private readonly tableName = 'tutorials';

  private getClient(): SupabaseClient {
    if (this.client) return this.client;

    const url = import.meta.env.PUBLIC_SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL || '';
    const serviceRoleKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

    if (!url || !serviceRoleKey) {
      throw new Error('La persistencia administrativa no está configurada.');
    }

    this.client = createClient(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });

    return this.client;
  }

  async startCronRun(startingSlot: number, requested: number): Promise<string> {
    const { data, error } = await this.getClient().from('tutorial_cron_runs').insert({ starting_slot: startingSlot, requested }).select('id').single();
    if (error || !data?.id) throw new Error('No se pudo registrar el inicio del cron');
    return data.id;
  }

  async finishCronRun(id: string, result: {status: string; created: number; skipped: number; failed: number; details: unknown; error_code?: string}): Promise<void> {
    const { error } = await this.getClient().from('tutorial_cron_runs').update({ ...result, finished_at: new Date().toISOString() }).eq('id', id);
    if (error) throw new Error('No se pudo cerrar el registro del cron');
  }

  async list(): Promise<Pick<Tutorial, 'slug' | 'title' | 'description'>[]> {
    const { data, error } = await this.getClient()
      .from(this.tableName)
      .select('slug,title,description')
      .order('created_at', { ascending: false })
      .limit(1_000);

    if (error) throw new Error('No se pudo consultar el catálogo administrativo.');
    return data || [];
  }

  async findBySlug(slug: string): Promise<Tutorial | null> {
    const { data, error } = await this.getClient()
      .from(this.tableName)
      .select('*')
      .eq('slug', slug)
      .maybeSingle();

    if (error) throw new Error('No se pudo comprobar la idempotencia del tutorial.');
    return data;
  }

  async findBySlugPrefix(prefix: string): Promise<Tutorial | null> {
    const escapedPrefix = prefix.replace(/[%_]/g, '\\$&');
    const { data, error } = await this.getClient()
      .from(this.tableName)
      .select('*')
      .like('slug', `${escapedPrefix}%`)
      .limit(1)
      .maybeSingle();

    if (error) throw new Error('No se pudo comprobar la idempotencia del tutorial.');
    return data;
  }

  async claimJob(jobKey: string): Promise<string | null> {
    const { data, error } = await this.getClient().rpc('claim_tutorial_generation_job', {
      p_job_key: jobKey,
      p_lease_seconds: 360,
    });

    if (error) throw new Error('No se pudo reservar la generación del tutorial.');
    if (data !== null && typeof data !== 'string') {
      throw new Error('La reserva devolvió una respuesta inválida.');
    }
    return data;
  }

  async createAndCompleteJob(
    jobKey: string,
    claimToken: string,
    tutorial: Tutorial,
  ): Promise<Tutorial> {
    const { data, error } = await this.getClient()
      .rpc('publish_tutorial_generation_job', {
        p_job_key: jobKey,
        p_claim_token: claimToken,
        p_tutorial: tutorial,
      })
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error('El tutorial ya existe.');
      }
      throw new Error('No se pudo publicar y completar la generación.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('La publicación no devolvió el tutorial creado.');
    }

    return data as Tutorial;
  }

  async failJob(jobKey: string, claimToken: string, errorCode: string): Promise<boolean> {
    const { data, error } = await this.getClient().rpc('fail_tutorial_generation_job', {
      p_job_key: jobKey,
      p_claim_token: claimToken,
      p_error_code: errorCode.slice(0, 100),
    });

    if (error) throw new Error('No se pudo registrar el fallo de la generación.');
    if (typeof data !== 'boolean') {
      throw new Error('El registro del fallo devolvió una respuesta inválida.');
    }
    return data;
  }

  async claimGenerationLock(lockKey: string, leaseSeconds: number): Promise<string | null> {
    const { data, error } = await this.getClient().rpc('claim_admin_generation_lock', {
      p_lock_key: lockKey,
      p_lease_seconds: leaseSeconds,
    });

    if (error) throw new Error('No se pudo reservar la generación automática del panel.');
    if (data !== null && typeof data !== 'string') {
      throw new Error('La reserva del panel devolvió una respuesta inválida.');
    }
    return data;
  }

  async releaseGenerationLock(lockKey: string, claimToken: string): Promise<boolean> {
    const { data, error } = await this.getClient().rpc('release_admin_generation_lock', {
      p_lock_key: lockKey,
      p_claim_token: claimToken,
    });

    if (error) throw new Error('No se pudo liberar la generación automática del panel.');
    if (typeof data !== 'boolean') {
      throw new Error('La liberación del panel devolvió una respuesta inválida.');
    }
    return data;
  }

  async create(tutorial: Tutorial): Promise<Tutorial> {
    const { data, error } = await this.getClient()
      .from(this.tableName)
      .insert([tutorial])
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error('El tutorial ya existe.');
      }
      throw new Error('No se pudo guardar el tutorial.');
    }

    return data;
  }
}

export const tutorialAdminRepository = new TutorialAdminRepository();
