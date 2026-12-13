-- ============================================================================
-- PRD Studio AI — Skema Tabel Supabase (PostgreSQL Cloud Gratis)
-- Jalankan skrip ini 1 kali di menu "SQL Editor" dashboard Supabase Anda.
-- ============================================================================

create table if not exists public.prd_studio_documents (
  workspace_key text not null,
  doc_id text not null,
  title text not null default '',
  status text not null default 'draft',
  updated_at timestamptz not null default now(),
  payload jsonb not null,
  primary key (workspace_key, doc_id)
);

create index if not exists idx_prd_studio_docs_ws_updated
  on public.prd_studio_documents (workspace_key, updated_at desc);

alter table public.prd_studio_documents enable row level security;

-- Isolasi antar-workspace berbasis SHA-256 Workspace Capability Key.
-- Mendukung akses via Vercel Serverless (/api/cloud-db) maupun koneksi browser langsung.
drop policy if exists "Workspace capability isolation" on public.prd_studio_documents;
create policy "Workspace capability isolation"
  on public.prd_studio_documents
  for all
  to anon, authenticated
  using (
    workspace_key = coalesce(
      nullif(current_setting('request.headers', true)::json->>'x-workspace-key', ''),
      substring(
        coalesce(current_setting('request.headers', true)::json->>'x-client-info', '')
        from 'prd-studio-ws/([a-f0-9]{64})'
      ),
      ''
    )
  )
  with check (
    workspace_key = coalesce(
      nullif(current_setting('request.headers', true)::json->>'x-workspace-key', ''),
      substring(
        coalesce(current_setting('request.headers', true)::json->>'x-client-info', '')
        from 'prd-studio-ws/([a-f0-9]{64})'
      ),
      ''
    )
  );
