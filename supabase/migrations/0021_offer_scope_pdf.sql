-- Stage 4 Workscope as a PDF (bucket line-docs, path scope/...).
alter table public.line_users add column if not exists offer_scope_path text;
