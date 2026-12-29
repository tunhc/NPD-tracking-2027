-- NPD tracking 2027. Runs by itself the first time the API meets an empty database (lib/db.js).
-- Only the API talks to the database; writes go through npd_save_*, which record who changed what.
-- NOTE: the email is self-declared, not verified. It is an audit label, not real security.

create table npd_step_defs (
  key  text primary key,
  pos  int  not null unique,
  name text not null
);

-- Columns M..AI of the "Step-In-Progess" tab
insert into npd_step_defs (pos, key, name) values
  (1,'market_research','Market Research (BA Report)'),
  (2,'patent_check','Patent Check'),
  (3,'product_design','Product Design'),
  (4,'rfq','Request for Quotation (RFQ)'),
  (5,'quotation','Quotation'),
  (6,'internal_meeting','Y4A''s Internal Meeting'),
  (7,'financial_analysis','Financial Analysis'),
  (8,'bod_approval','BOD Approval'),
  (9,'prototype_3d','3D Printed Prototype'),
  (10,'mold','Mold'),
  (11,'sample','Sample'),
  (12,'sample_review','Sample Review'),
  (13,'performance_test','Performance Test'),
  (14,'vendor_confirmation','Vendor Implementation Confirmation'),
  (15,'pd_handover','PD Handover'),
  (16,'chemical_test','Chemical Test'),
  (17,'sioc_test','SIOC Test'),
  (18,'technical_doc','Technical Doc'),
  (19,'initial_order_plan','Initial Order Plan'),
  (20,'po_issued','PO Issued'),
  (21,'first_mass_production','First Mass Production'),
  (22,'shipment','Shipment'),
  (23,'commercialized','Commercialized');

create table npd_projects (
  id                 bigint generated always as identity primary key,
  idea_code          int  not null unique,
  product_name       text not null check (length(trim(product_name)) between 1 and 200),
  product_line       text,
  objective_group    text,
  activity_type      text check (activity_type in
                       ('New Design - New pattern','New Design - New variation','New Upgrade','New Product','PVIA')),
  activity_source    text,           -- value in the Excel file, before the new 5-item list
  -- Sales requirements
  sale_target        text,
  market             text,
  platform           text,
  packaging_tier     text,
  channel            text,
  sale_priority      int,
  sales_request_date date,
  target_launch      date,
  actual_launch      date,
  sale_pic           text,
  ref_link           text,
  -- PD&D implementation plan
  proposed_solution  text,
  pdd_comment        text,
  sku_qty            int,
  impl_priority      int,
  pdd_pic            text,
  pdd_start          date,
  handover_target    date,
  handover_actual    date,
  risk_flag          boolean not null default false,
  ba_report          text,
  document_link      text,
  comments           text,
  mail_title         text,
  my_comment         text,
  my_priority        text,
  -- Meeting Notes tab
  market_size        text,
  priority_seq       text,           -- '[Mar] - 02': the order cards are sorted in
  on_hold            boolean not null default false,
  -- Where a team put the card when that differs from the Sales plan (target_launch), and who last moved or held it
  board_month        date check (board_month between '2027-03-01' and '2027-12-31'),
  moved_by           text,
  moved_at           timestamptz,
  archived           boolean not null default false,
  image              text check (image is null or (image like 'data:image/jpeg;base64,%' and length(image) < 200000)),
  image_rev          int not null default 0,
  excel              jsonb,          -- values last seen in the Excel file, so a sync only applies what changed there
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint launch_in_plan check (on_hold or archived or
    (target_launch is not null and target_launch between '2027-03-01' and '2027-12-31'))
);

create table npd_steps (
  project_id bigint not null references npd_projects(id) on delete cascade,
  step_key   text   not null,  -- npd_step_defs.key, or 'x…' for a step added to this card only
  name       text check (length(trim(name)) between 1 and 120),
  after_key  text references npd_step_defs(key),
  status     text   not null default 'Not yet' check (status in ('Not yet','In progress','Done','Hold','Cancel')),
  due        date,  -- manual override; null = automatic deadline (public/js/logic.js)
  note       text check (length(note) <= 2000),
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (project_id, step_key),
  check ((step_key like 'x%') = (name is not null))
);

create table npd_log (
  id          bigint generated always as identity primary key,
  project_id  bigint not null references npd_projects(id) on delete cascade,
  at          timestamptz not null default now(),
  actor_email text not null,
  actor       text generated always as (split_part(actor_email, '@', 1)) stored,
  team        text not null,
  changes     jsonb not null
);
create index npd_log_project on npd_log (project_id, id desc);

create function npd_check_actor(p_email text, p_team text) returns text
language plpgsql immutable set search_path = '' as $$
declare e text := lower(trim(coalesce(p_email, '')));
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 then
    raise exception 'Email không hợp lệ' using errcode = '22023';
  end if;
  if p_team is null or p_team not in ('PD&D','Sourcing','Sales','SGD') then
    raise exception 'Team không hợp lệ' using errcode = '22023';
  end if;
  return e;
end $$;

-- Create (p_id null) or patch a card. Only the keys present in p_patch change.
create function npd_save_project(p_email text, p_team text, p_id bigint, p_patch jsonb) returns bigint
language plpgsql set search_path = '' as $$
declare
  e text := public.npd_check_actor(p_email, p_team);
  allowed text[] := array['product_name','product_line','objective_group','activity_type','sale_target','market',
    'platform','packaging_tier','channel','sale_priority','sales_request_date','target_launch','actual_launch','sale_pic',
    'ref_link','proposed_solution','pdd_comment','sku_qty','impl_priority','pdd_pic','pdd_start','handover_target',
    'handover_actual','risk_flag','ba_report','document_link','comments','mail_title','my_comment','my_priority','market_size','priority_seq',
    'on_hold','board_month','archived','image'];
  before jsonb; patch jsonb; cols text; pid bigint := p_id; diff jsonb; code int;
begin
  select jsonb_object_agg(key, case when value = '""'::jsonb then 'null'::jsonb else value end) into patch
    from jsonb_each(p_patch) where key = any(allowed);
  if patch is null then raise exception 'Không có gì để lưu' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_each_text(patch) where key <> 'image' and length(value) > 4000) then
    raise exception 'Nội dung quá dài (tối đa 4000 ký tự)' using errcode = '22023';
  end if;

  if pid is null then
    perform pg_advisory_xact_lock(270000);
    select greatest(coalesce(max(idea_code), 0), 27000000) + 1 into code from public.npd_projects;
    insert into public.npd_projects (idea_code, product_name, target_launch, on_hold)
      values (code, patch->>'product_name', (patch->>'target_launch')::date, coalesce((patch->>'on_hold')::boolean, false))
      returning id into pid;
    before := '{}'::jsonb;
  else
    select to_jsonb(p) into before from public.npd_projects p where id = pid for update;
    if before is null then raise exception 'Không tìm thấy thẻ' using errcode = 'P0002'; end if;
  end if;

  select string_agg(format('%I', key), ',') into cols from jsonb_object_keys(patch) key;
  execute format('update public.npd_projects p set (%1$s) = (select %1$s from jsonb_populate_record(p, $1)),
    updated_at = now(), image_rev = image_rev + $3 where id = $2', cols)
    using patch, pid, (patch ? 'image')::int;

  update public.npd_projects p set moved_by = split_part(e,'@',1) || ' · ' || p_team, moved_at = now()
    where id = pid and p_id is not null and (p.on_hold is distinct from (before->>'on_hold')::boolean
      or p.board_month is distinct from (before->>'board_month')::date);

  -- Actual handover date and the "PD Handover" step are one fact
  if patch ? 'handover_actual' then
    if patch->>'handover_actual' is not null then
      insert into public.npd_steps (project_id, step_key, status, updated_by)
        values (pid, 'pd_handover', 'Done', split_part(e,'@',1) || ' · ' || p_team)
        on conflict (project_id, step_key) do update
          set status = 'Done', updated_at = now(), updated_by = excluded.updated_by;
    else
      update public.npd_steps set status = 'In progress', updated_at = now(),
        updated_by = split_part(e,'@',1) || ' · ' || p_team
        where project_id = pid and step_key = 'pd_handover' and status = 'Done';
    end if;
  end if;

  select jsonb_agg(jsonb_build_object('f', a.key,
           'from', case when a.key = 'image' then null else before->a.key end,
           'to',   case when a.key = 'image' then null else a.value end))
    into diff
    from public.npd_projects p, jsonb_each(to_jsonb(p)) a
    where p.id = pid and a.key = any(allowed)
      and a.value is distinct from coalesce(before->a.key, 'null'::jsonb)
      and (p_id is not null or a.key in ('product_name','target_launch'));
  if p_id is null then diff := jsonb_build_array(jsonb_build_object('f','created')) || coalesce(diff, '[]'); end if;
  if diff is not null then
    insert into public.npd_log (project_id, actor_email, team, changes) values (pid, e, p_team, diff);
  end if;
  return pid;
end $$;

create function npd_save_step(p_email text, p_team text, p_project bigint, p_step text, p_patch jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  e text := public.npd_check_actor(p_email, p_team);
  o public.npd_steps; n public.npd_steps; diff jsonb;
begin
  perform 1 from public.npd_projects where id = p_project for update;
  if not found then raise exception 'Không tìm thấy thẻ' using errcode = 'P0002'; end if;
  if exists (select 1 from public.npd_step_defs where key = p_step) then
    insert into public.npd_steps (project_id, step_key) values (p_project, p_step) on conflict do nothing;
  end if;
  select * into o from public.npd_steps where project_id = p_project and step_key = p_step;
  if o.step_key is null then raise exception 'Không tìm thấy step' using errcode = 'P0002'; end if;
  update public.npd_steps set
      status = case when p_patch ? 'status' then p_patch->>'status' else status end,
      due    = case when p_patch ? 'due'    then nullif(p_patch->>'due','')::date else due end,
      note   = case when p_patch ? 'note'   then nullif(p_patch->>'note','') else note end,
      updated_at = now(), updated_by = split_part(e,'@',1) || ' · ' || p_team
    where project_id = p_project and step_key = p_step returning * into n;

  if p_step = 'pd_handover' and n.status is distinct from o.status then
    update public.npd_projects set handover_actual = case
        when n.status = 'Done' then coalesce(handover_actual, (now() at time zone 'Asia/Ho_Chi_Minh')::date)
        else null end
      where id = p_project;
  end if;
  update public.npd_projects set updated_at = now() where id = p_project;

  select jsonb_agg(jsonb_build_object('f', k, 'step', p_step, 'name', o.name, 'from', to_jsonb(o)->k, 'to', to_jsonb(n)->k)) into diff
    from unnest(array['status','due','note']) k
    where to_jsonb(o)->k is distinct from to_jsonb(n)->k;
  if diff is not null then
    insert into public.npd_log (project_id, actor_email, team, changes) values (p_project, e, p_team, diff);
  end if;
end $$;

-- A step that only this product needs.
create function npd_add_step(p_email text, p_team text, p_project bigint, p_name text, p_after text) returns text
language plpgsql set search_path = '' as $$
declare e text := public.npd_check_actor(p_email, p_team); k text; nm text := trim(coalesce(p_name, ''));
begin
  perform 1 from public.npd_projects where id = p_project for update;
  if not found then raise exception 'Không tìm thấy thẻ' using errcode = 'P0002'; end if;
  if length(nm) not between 1 and 120 then raise exception 'Tên step từ 1 đến 120 ký tự' using errcode = '22023'; end if;
  if not exists (select 1 from public.npd_step_defs where key = p_after) then raise exception 'Chọn vị trí cho step' using errcode = '22023'; end if;
  select 'x' || (coalesce(max(substr(step_key, 2)::int), 0) + 1) into k
    from public.npd_steps where project_id = p_project and step_key like 'x%';
  insert into public.npd_steps (project_id, step_key, name, after_key, updated_by)
    values (p_project, k, nm, p_after, split_part(e,'@',1) || ' · ' || p_team);
  update public.npd_projects set updated_at = now() where id = p_project;
  insert into public.npd_log (project_id, actor_email, team, changes)
    values (p_project, e, p_team, jsonb_build_array(jsonb_build_object('f','step_added','to',nm)));
  return k;
end $$;

create function npd_drop_step(p_email text, p_team text, p_project bigint, p_step text) returns void
language plpgsql set search_path = '' as $$
declare e text := public.npd_check_actor(p_email, p_team); nm text;
begin
  delete from public.npd_steps where project_id = p_project and step_key = p_step and step_key like 'x%' returning name into nm;
  if nm is null then raise exception 'Chỉ xóa được step tự thêm; step có sẵn thì chọn Cancel' using errcode = '22023'; end if;
  update public.npd_projects set updated_at = now() where id = p_project;
  insert into public.npd_log (project_id, actor_email, team, changes)
    values (p_project, e, p_team, jsonb_build_array(jsonb_build_object('f','step_removed','from',nm)));
end $$;

-- One card of an Excel sync (lib/excel.js works out the patch), all or nothing.
create function npd_excel_card(p_email text, p_team text, p_id bigint, p_code int, p_patch jsonb, p_steps jsonb, p_excel jsonb) returns bigint
language plpgsql set search_path = '' as $$
declare pid bigint := p_id; k text; v text;
begin
  if pid is null then
    perform pg_advisory_xact_lock(270000);
    if exists (select 1 from public.npd_projects where excel->>'product_name' = p_excel->>'product_name' and excel->>'src' = p_excel->>'src' and excel->>'nth' = p_excel->>'nth'
        and (p_code is null or idea_code = p_code)) then return null; end if; -- another sync just made it
  end if;
  if pid is null or p_patch <> '{}' then pid := public.npd_save_project(p_email, p_team, pid, p_patch); end if;
  if p_id is null and p_code is not null then update public.npd_projects set idea_code = p_code where id = pid; end if;
  for k, v in select * from jsonb_each_text(p_steps) loop
    perform public.npd_save_step(p_email, p_team, pid, k, jsonb_build_object('status', v));
  end loop;
  update public.npd_projects set excel = p_excel, activity_source = p_excel->>'activity_source', updated_at = now() where id = pid;
  return pid;
end $$;

-- First load of the Excel data; refuses to run once any card exists.
create function npd_import(p jsonb) returns int
language plpgsql set search_path = '' as $$
declare r jsonb; pid bigint; n int := 0;
  cols text := 'idea_code,product_name,product_line,objective_group,activity_type,activity_source,sale_target,market,platform,packaging_tier,channel,sale_priority,sales_request_date,target_launch,actual_launch,sale_pic,ref_link,proposed_solution,pdd_comment,sku_qty,impl_priority,pdd_pic,pdd_start,handover_target,handover_actual,risk_flag,ba_report,document_link,comments,mail_title,my_comment,my_priority,market_size,priority_seq,on_hold,image,excel';
begin
  if exists (select 1 from public.npd_projects) then raise exception 'already loaded'; end if;
  for r in select * from jsonb_array_elements(p) loop
    execute format('insert into public.npd_projects (%1$s) select %1$s from jsonb_populate_record(null::public.npd_projects, $1) returning id', cols)
      into pid using r;
    insert into public.npd_steps (project_id, step_key, status, updated_by)
      select pid, key, value, 'Excel' from jsonb_each_text(r->'steps');
    n := n + 1;
  end loop;
  return n;
end $$;
