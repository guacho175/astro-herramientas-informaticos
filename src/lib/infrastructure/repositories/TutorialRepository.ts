import { supabase } from '../../supabase/client';
import type { Tutorial } from '../../domain/models/Tutorial';

/**
 * Responsabilidad: Única y exclusiva comunicación con la tabla `tutorials` de Supabase.
 * No debe contener lógica de negocio, solo operaciones CRUD y queries.
 */
export class TutorialRepository {
  private tableName = 'tutorials';

  async getAll(): Promise<Tutorial[]> {
    const { data, error } = await supabase
      .from(this.tableName)
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching tutorials from Supabase:', error);
      throw new Error('No se pudieron obtener los tutoriales');
    }

    return data || [];
  }

  async getCatalog(limit?: number): Promise<Pick<Tutorial, 'slug' | 'title' | 'description' | 'category' | 'image' | 'created_at' | 'updated_at'>[]> {
    const columns = 'slug,title,description,category,image,created_at,updated_at';
    const result: Pick<Tutorial, 'slug' | 'title' | 'description' | 'category' | 'image' | 'created_at' | 'updated_at'>[] = [];
    const size = 500;
    for (let offset = 0; ; offset += size) {
      const amount = limit === undefined ? size : Math.min(size, limit - offset);
      if (amount <= 0) break;
      const { data, error } = await supabase.from(this.tableName).select(columns)
        .order('created_at', { ascending: false }).order('slug').range(offset, offset + amount - 1);
      if (error) throw new Error('No se pudo consultar el catálogo');
      result.push(...(data || []));
      if (!data || data.length < amount) break;
    }
    return result;
  }

  async getPaginated(page: number, pageSize: number): Promise<{ data: Pick<Tutorial, 'slug' | 'title' | 'description' | 'category' | 'created_at'>[], count: number }> {
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const { data, error, count } = await supabase
      .from(this.tableName)
      .select('slug,title,description,category,created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('Error fetching paginated tutorials:', error);
      return { data: [], count: 0 };
    }

    return { data: data || [], count: count || 0 };
  }

  async getBySlug(slug: string): Promise<Tutorial | null> {
    const { data, error } = await supabase
      .from(this.tableName)
      .select('*')
      .eq('slug', slug)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null; // Row not found
      console.error(`Error fetching tutorial ${slug}:`, error);
      throw new Error(`Error obteniendo la guía: ${slug}`);
    }

    return data;
  }

  async create(tutorial: Tutorial): Promise<Tutorial> {
    const { data, error } = await supabase
      .from(this.tableName)
      .insert([tutorial])
      .select()
      .single();

    if (error) {
      console.error('Error creating tutorial:', error);
      throw new Error('Error al crear el tutorial en BD');
    }

    return data;
  }

  async incrementViews(slug: string): Promise<void> {
    const { error } = await supabase.rpc('increment_tutorial_views', { tutorial_slug: slug });
    if (error) {
      console.error('Error incrementing views:', error);
    }
  }
}
