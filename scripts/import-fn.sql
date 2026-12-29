-- One-off loader for the initial data. Create it, call it once, then remove the function.
create or replace function npd_import(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r jsonb; pid bigint; n int := 0;
  cols text := 'idea_code,product_name,product_line,objective_group,activity_type,activity_source,sale_target,market,platform,packaging_tier,channel,sale_priority,sales_request_date,target_launch,actual_launch,sale_pic,ref_link,proposed_solution,pdd_comment,sku_qty,impl_priority,pdd_pic,pdd_start,handover_target,handover_actual,risk_flag,ba_report,document_link,comments,mail_title,my_comment,my_priority,on_hold,image';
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
