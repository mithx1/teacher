begin;

create table app_users (
    id uuid primary key default gen_random_uuid(),
    email text not null unique,
    display_name text not null,
    created_at timestamptz not null default now(),
    constraint app_users_email_not_blank check (length(trim(email)) > 3),
    constraint app_users_display_name_not_blank check (length(trim(display_name)) > 0)
);

create table workspaces (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    owner_user_id uuid not null references app_users(id),
    created_at timestamptz not null default now(),
    constraint workspaces_name_not_blank check (length(trim(name)) > 0)
);

create table workspace_members (
    workspace_id uuid not null references workspaces(id),
    user_id uuid not null references app_users(id),
    role text not null,
    created_at timestamptz not null default now(),
    primary key (workspace_id, user_id),
    constraint workspace_members_role check (role in ('teacher', 'student'))
);

create table school_years (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references workspaces(id),
    name text not null,
    starts_on date not null,
    ends_on date not null,
    created_at timestamptz not null default now(),
    constraint school_years_name_not_blank check (length(trim(name)) > 0),
    constraint school_years_date_order check (ends_on >= starts_on)
);

create table terms (
    id uuid primary key default gen_random_uuid(),
    school_year_id uuid not null references school_years(id),
    name text not null,
    starts_on date not null,
    ends_on date not null,
    created_at timestamptz not null default now(),
    constraint terms_name_not_blank check (length(trim(name)) > 0),
    constraint terms_date_order check (ends_on >= starts_on)
);

create table grading_periods (
    id uuid primary key default gen_random_uuid(),
    term_id uuid not null references terms(id),
    name text not null,
    starts_on date not null,
    ends_on date not null,
    created_at timestamptz not null default now(),
    constraint grading_periods_name_not_blank check (length(trim(name)) > 0),
    constraint grading_periods_date_order check (ends_on >= starts_on)
);

create table classes (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references workspaces(id),
    term_id uuid not null references terms(id),
    teacher_user_id uuid not null references app_users(id),
    subject text not null,
    section text not null,
    room text not null default '',
    auto_release boolean not null default false,
    created_at timestamptz not null default now(),
    constraint classes_subject_not_blank check (length(trim(subject)) > 0),
    constraint classes_section_not_blank check (length(trim(section)) > 0)
);

create table class_enrollments (
    class_id uuid not null references classes(id),
    student_user_id uuid not null references app_users(id),
    status text not null default 'invited',
    created_at timestamptz not null default now(),
    primary key (class_id, student_user_id),
    constraint class_enrollments_status check (status in ('invited', 'active'))
);

create table assessments (
    id uuid primary key default gen_random_uuid(),
    class_id uuid not null references classes(id),
    grading_period_id uuid not null references grading_periods(id),
    title text not null,
    category_name text not null,
    max_points numeric(9, 3) not null,
    released_at timestamptz,
    created_by_user_id uuid not null references app_users(id),
    created_at timestamptz not null default now(),
    constraint assessments_title_not_blank check (length(trim(title)) > 0),
    constraint assessments_category_not_blank check (length(trim(category_name)) > 0),
    constraint assessments_max_points_positive check (max_points > 0)
);

create table scores (
    assessment_id uuid not null references assessments(id),
    student_user_id uuid not null references app_users(id),
    points numeric(9, 3),
    comment text not null default '',
    updated_after_release_at timestamptz,
    updated_by_user_id uuid not null references app_users(id),
    updated_at timestamptz not null default now(),
    primary key (assessment_id, student_user_id),
    constraint scores_points_non_negative check (points is null or points >= 0)
);

create table score_audit_events (
    id uuid primary key default gen_random_uuid(),
    assessment_id uuid not null references assessments(id),
    student_user_id uuid not null references app_users(id),
    actor_user_id uuid not null references app_users(id),
    event_type text not null,
    old_points numeric(9, 3),
    new_points numeric(9, 3),
    old_comment text,
    new_comment text,
    note text not null default '',
    occurred_at timestamptz not null default now(),
    constraint score_audit_events_type check (
        event_type in ('created', 'updated', 'deleted')
    )
);

create index school_years_workspace_id_idx on school_years(workspace_id);
create index classes_workspace_id_idx on classes(workspace_id);
create index classes_teacher_user_id_idx on classes(teacher_user_id);
create index class_enrollments_student_user_id_idx on class_enrollments(student_user_id);
create index assessments_class_id_idx on assessments(class_id);
create index assessments_grading_period_id_idx on assessments(grading_period_id);
create index scores_student_user_id_idx on scores(student_user_id);
create index score_audit_events_assessment_student_idx
    on score_audit_events(assessment_id, student_user_id);
create index score_audit_events_occurred_at_idx on score_audit_events(occurred_at);

alter table app_users enable row level security;
alter table workspaces enable row level security;
alter table workspace_members enable row level security;
alter table school_years enable row level security;
alter table terms enable row level security;
alter table grading_periods enable row level security;
alter table classes enable row level security;
alter table class_enrollments enable row level security;
alter table assessments enable row level security;
alter table scores enable row level security;
alter table score_audit_events enable row level security;

create function reject_score_audit_event_changes()
returns trigger
language plpgsql
as $$
begin
    raise exception 'score audit events are append-only';
end;
$$;

create trigger score_audit_events_are_append_only
before update or delete on score_audit_events
for each row
execute function reject_score_audit_event_changes();

commit;
