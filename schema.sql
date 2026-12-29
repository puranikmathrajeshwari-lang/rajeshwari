-- Run once in Supabase: SQL Editor > New query > Run
create table if not exists staff(user_id uuid primary key references auth.users(id) on delete cascade);
create or replace function is_staff() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from staff where user_id=auth.uid()) $$;

create table if not exists technicians(id bigint generated always as identity primary key, name text not null unique check(length(trim(name))>0));

create table if not exists jobs(
 id bigint generated always as identity primary key,
 code text not null unique default upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
 customer text not null check(length(trim(customer))>0),
 phone text not null check(phone ~ '^[0-9]{10}$'),
 model text not null check(length(trim(model))>0),
 imei text check(imei ~ '^[0-9]{15}$'),
 problem text not null check(length(trim(problem))>0),
 accessories text not null default '',
 technician_id bigint references technicians(id),
 status text not null default 'Received' check(status in('Received','Diagnosing','Awaiting approval','Repairing','Ready','Delivered','Cancelled')),
 due date,
 estimate numeric(10,2) not null default 0 check(estimate>=0),
 parts numeric(10,2) not null default 0 check(parts>=0),
 labour numeric(10,2) not null default 0 check(labour>=0),
 advance numeric(10,2) not null default 0 check(advance>=0),
 paid boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
-- the same phone cannot have two open job cards
create unique index if not exists one_open_job on jobs(imei) where status not in('Delivered','Cancelled');

alter table jobs alter column imei drop not null;

create table if not exists history(id bigint generated always as identity primary key, job_id bigint not null references jobs(id) on delete cascade, status text not null, at timestamptz not null default now());

create or replace function guard_job() returns trigger language plpgsql as $$
begin
 if tg_op='INSERT' then
   if new.status<>'Received' then raise exception 'A new job must start as Received'; end if;
 else
   if old.status in('Delivered','Cancelled') then raise exception 'This job is closed'; end if;
   if new.status<>old.status and new.status<>'Cancelled' and not (
     (old.status='Received' and new.status='Diagnosing') or
     (old.status='Diagnosing' and new.status in('Awaiting approval','Repairing')) or
     (old.status='Awaiting approval' and new.status='Repairing') or
     (old.status='Repairing' and new.status in('Ready','Awaiting approval')) or
     (old.status='Ready' and new.status in('Delivered','Repairing')))
   then raise exception 'Cannot move from % to %',old.status,new.status; end if;
   if new.status in('Repairing','Ready') and new.technician_id is null then raise exception 'Assign a technician first'; end if;
   if new.status='Delivered' and not new.paid then raise exception 'Mark the bill as paid before delivery'; end if;
 end if;
 new.updated_at=clock_timestamp(); return new;
end $$;
drop trigger if exists guard_job on jobs;
create trigger guard_job before insert or update on jobs for each row execute function guard_job();

create or replace function log_status() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if tg_op='INSERT' or new.status<>old.status then insert into history(job_id,status) values(new.id,new.status); end if;
 return new;
end $$;
drop trigger if exists log_status on jobs;
create trigger log_status after insert or update on jobs for each row execute function log_status();

alter table staff enable row level security;
alter table technicians enable row level security;
alter table jobs enable row level security;
alter table history enable row level security;
drop policy if exists s on technicians; drop policy if exists r on jobs; drop policy if exists i on jobs; drop policy if exists u on jobs; drop policy if exists h on history;
create policy s on technicians for all to authenticated using(is_staff()) with check(is_staff());
create policy r on jobs for select to authenticated using(is_staff());
create policy i on jobs for insert to authenticated with check(is_staff());
create policy u on jobs for update to authenticated using(is_staff()) with check(is_staff());
create policy h on history for select to authenticated using(is_staff());
grant select,insert,update,delete on technicians to authenticated;
grant select,insert,update on jobs to authenticated;
grant select on history to authenticated;

-- customer lookup: needs job code AND last 4 digits of phone; returns no name, phone or IMEI
create or replace function track_job(p_code text,p_last4 text) returns json language sql stable security definer set search_path=public as $$
 select json_build_object('code',j.code,'model',j.model,'status',j.status,'due',j.due,'estimate',j.estimate,
  'total',j.parts+j.labour,'advance',j.advance,'paid',j.paid,
  'history',(select json_agg(json_build_object('status',h.status,'at',h.at) order by h.id) from history h where h.job_id=j.id))
 from jobs j where j.code=upper(trim(p_code)) and right(j.phone,4)=p_last4 $$;
grant execute on function track_job(text,text) to anon,authenticated;
