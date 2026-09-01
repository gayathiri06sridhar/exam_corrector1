-- Apply in the owner-selected Supabase project after configuring the production credentials.
create type public.correction_mode as enum ('strict', 'normal', 'partial_credit');
create type public.assessment_status as enum ('draft', 'collecting', 'ready', 'evaluating', 'review_required', 'approved', 'failed');
create type public.media_role as enum ('question_paper', 'answer_submission', 'supporting_material');
create type public.media_status as enum ('pending_upload', 'uploaded', 'processing', 'ready', 'failed');
create type public.job_status as enum ('queued', 'uploading_to_gemini', 'processing_media', 'evaluating', 'review_required', 'completed', 'failed');

create table public.assessments (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (char_length(subject) between 2 and 240), correction_mode public.correction_mode not null default 'normal',
  status public.assessment_status not null default 'draft', total_marks numeric(10,2) not null default 100 check (total_marks > 0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.rubric_items (
  id uuid primary key default gen_random_uuid(), assessment_id uuid not null references public.assessments(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade, position integer not null, label text not null, max_marks numeric(10,2) not null check (max_marks > 0),
  required_evidence text, accepted_alternatives jsonb not null default '[]'::jsonb, deductions jsonb not null default '[]'::jsonb,
  unique (assessment_id, position)
);
create table public.assessment_students (
  id uuid primary key default gen_random_uuid(), assessment_id uuid not null references public.assessments(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade, name text not null, roll_number text not null, created_at timestamptz not null default now(),
  unique (assessment_id, roll_number)
);
create table public.assessment_media (
  id uuid primary key default gen_random_uuid(), assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid references public.assessment_students(id) on delete cascade, owner_id uuid not null references auth.users(id) on delete cascade,
  role public.media_role not null, object_path text not null unique, original_name text not null, mime_type text not null, byte_size bigint not null check (byte_size > 0),
  status public.media_status not null default 'pending_upload', gemini_file_name text, gemini_file_uri text, failure_reason text, created_at timestamptz not null default now()
);
create table public.evaluation_jobs (
  id uuid primary key default gen_random_uuid(), assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid not null references public.assessment_students(id) on delete cascade, owner_id uuid not null references auth.users(id) on delete cascade,
  status public.job_status not null default 'queued', idempotency_key text not null unique, attempt_count integer not null default 0,
  error_message text, overall_score numeric(10,2) check (overall_score between 0 and 100), confidence numeric(4,3) check (confidence between 0 and 1),
  summary text, feedback jsonb not null default '[]'::jsonb, teacher_note text, review_required boolean not null default true,
  started_at timestamptz, completed_at timestamptz, created_at timestamptz not null default now()
);
create table public.criterion_scores (
  id uuid primary key default gen_random_uuid(), job_id uuid not null references public.evaluation_jobs(id) on delete cascade,
  rubric_item_id uuid references public.rubric_items(id) on delete set null, owner_id uuid not null references auth.users(id) on delete cascade,
  awarded_marks numeric(10,2) not null check (awarded_marks >= 0), max_marks numeric(10,2) not null check (max_marks > 0), evidence text not null, source_references jsonb not null default '[]'::jsonb,
  teacher_awarded_marks numeric(10,2), teacher_note text,
  unique (job_id, rubric_item_id)
);
create table public.teacher_decisions (
  id uuid primary key default gen_random_uuid(), job_id uuid not null unique references public.evaluation_jobs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade, final_score numeric(10,2) not null check (final_score between 0 and 100),
  approved_at timestamptz not null default now(), teacher_note text
);
create table public.audit_events (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
  assessment_id uuid references public.assessments(id) on delete cascade, job_id uuid references public.evaluation_jobs(id) on delete cascade,
  action text not null, detail jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);

create index assessment_students_owner_assessment_idx on public.assessment_students (owner_id, assessment_id);
create index assessment_media_owner_assessment_idx on public.assessment_media (owner_id, assessment_id);
create index evaluation_jobs_owner_assessment_idx on public.evaluation_jobs (owner_id, assessment_id, created_at desc);
create index criterion_scores_owner_job_idx on public.criterion_scores (owner_id, job_id);
create index audit_events_owner_assessment_idx on public.audit_events (owner_id, assessment_id, created_at desc);

create function public.set_assessment_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger assessments_set_updated_at before update on public.assessments
for each row execute function public.set_assessment_updated_at();

alter table public.assessments enable row level security;
alter table public.rubric_items enable row level security;
alter table public.assessment_students enable row level security;
alter table public.assessment_media enable row level security;
alter table public.evaluation_jobs enable row level security;
alter table public.criterion_scores enable row level security;
alter table public.teacher_decisions enable row level security;
alter table public.audit_events enable row level security;
create policy "assessment owner only" on public.assessments for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "rubric owner only" on public.rubric_items for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "student owner only" on public.assessment_students for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "media owner only" on public.assessment_media for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "job owner only" on public.evaluation_jobs for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "score owner only" on public.criterion_scores for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "decision owner only" on public.teacher_decisions for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "audit owner only" on public.audit_events for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

insert into storage.buckets (id, name, public) values ('assessment-media', 'assessment-media', false) on conflict (id) do nothing;
create policy "teacher private objects" on storage.objects for all
using (bucket_id = 'assessment-media' and (storage.foldername(name))[1] = 'teachers' and (storage.foldername(name))[2] = auth.uid()::text)
with check (bucket_id = 'assessment-media' and (storage.foldername(name))[1] = 'teachers' and (storage.foldername(name))[2] = auth.uid()::text);
