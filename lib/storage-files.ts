import type { SupabaseClient } from '@supabase/supabase-js';

export type StoredFile = { path: string; size: number; updated_at: string | null };

/** Every file in a Storage bucket (walks folders). Skips Storage's ".emptyFolderPlaceholder" files. */
export async function listAll(db: SupabaseClient, bucket: string, prefix = '', depth = 0): Promise<StoredFile[]> {
  const out: StoredFile[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(bucket).list(prefix, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(error.message);
    for (const it of data || []) {
      const path = prefix ? `${prefix}/${it.name}` : it.name;
      if (!it.id) { if (depth < 6) out.push(...await listAll(db, bucket, path, depth + 1)); continue; }
      if (it.name === '.emptyFolderPlaceholder') continue;
      out.push({ path, size: Number((it.metadata as { size?: number } | null)?.size || 0), updated_at: it.updated_at || it.created_at || null });
    }
    if (!data || data.length < 1000) break;
  }
  return out;
}
