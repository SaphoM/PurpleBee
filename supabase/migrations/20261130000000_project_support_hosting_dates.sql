-- Optional Support & Maintenance / Hosting end dates for delivered projects.
-- The UI shows a days-left countdown on project cards once a project is Completed.
-- Additive only: no RLS or existing-column changes.
alter table public.projects
  add column if not exists support_until timestamptz,
  add column if not exists hosting_until timestamptz;
