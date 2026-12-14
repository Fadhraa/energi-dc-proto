-- GridWatch: Device Learning, otomatisasi, dan analisis energi.
-- Jalankan SETELAH setup.sql, seluruh isi file, di Supabase SQL Editor.
-- Aman dijalankan berulang. Tidak mengubah tabel atau fungsi dari setup.sql.
-- Logika perhitungan ada di backend/lib/learning.ts dan backend/lib/automation.ts.
-- File ini hanya menyimpan dan membaca data.
begin;

-- Status pembelajaran per kanal. "rev" mencegah dua proses saling menimpa.
create table if not exists public.gridwatch_learning(
 channel smallint primary key check(channel between 1 and 4),
 state jsonb not null default '{}',
 rev integer not null default 0,
 updated_at timestamptz not null default now());
insert into public.gridwatch_learning(channel) select generate_series(1,4) on conflict do nothing;

-- Kejadian dari Device Learning dan otomatisasi. Satu kejadian aktif per kanal per jenis.
create table if not exists public.gridwatch_learning_events(
 id bigint generated always as identity primary key,
 channel smallint not null check(channel between 0 and 4),
 kind text not null,
 severity text not null check(severity in('info','warning','critical')),
 title text not null,
 message text not null,
 details jsonb not null default '{}',
 opened_at timestamptz not null default now(),
 last_seen_at timestamptz not null default now(),
 closed_at timestamptz,
 read_at timestamptz,
 hidden_at timestamptz,
 notified_at timestamptz);
create unique index if not exists gridwatch_learning_one_active
 on public.gridwatch_learning_events(channel,kind) where closed_at is null;
create index if not exists gridwatch_learning_events_time
 on public.gridwatch_learning_events(opened_at desc,id desc);

-- Aturan otomatisasi. "config" diisi pengguna, "state" diisi mesin aturan.
create table if not exists public.gridwatch_rules(
 id uuid primary key,
 config jsonb not null,
 state jsonb not null default '{}',
 created_at timestamptz not null default now());

-- Pengaturan tambahan yang tidak ikut divalidasi /api/settings (misalnya anggaran energi).
create table if not exists public.gridwatch_extra(
 key text primary key,
 value jsonb not null,
 updated_at timestamptz not null default now());

-- Ringkasan energi per hari per kanal. Hari yang sudah lewat dihitung sekali dari data mentah lalu disimpan,
-- supaya prediksi bisa membaca histori panjang tanpa memindai jutaan baris pengukuran setiap kali.
create table if not exists public.gridwatch_energy_daily(
 day date not null,
 channel smallint not null check(channel between 1 and 4),
 kwh double precision not null check(kwh>=0),
 covered_s double precision not null check(covered_s>=0),
 primary key(day,channel));

-- Prediksi yang pernah dibuat, lengkap dengan tanggal pembuatannya, untuk dibandingkan dengan hasil aktual.
create table if not exists public.gridwatch_forecast_log(
 id bigint generated always as identity primary key,
 kind text not null check(kind in('tomorrow','month_end','next_month')),
 target text not null,
 created_on date not null,
 created_at timestamptz not null default now(),
 model text not null,
 predicted_kwh double precision not null check(predicted_kwh>=0),
 detail jsonb not null default '{}',
 unique(kind,target,created_on));
create index if not exists gridwatch_forecast_log_time on public.gridwatch_forecast_log(created_at desc);

do $$declare t text;begin foreach t in array array['gridwatch_learning','gridwatch_learning_events','gridwatch_rules','gridwatch_extra','gridwatch_energy_daily','gridwatch_forecast_log'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on table public.%I from public,anon,authenticated',t);
 execute format('grant select,insert,update,delete on table public.%I to service_role',t);
 end loop;end$$;
grant usage,select on sequence public.gridwatch_learning_events_id_seq to service_role;
do $$begin if to_regclass('public.gridwatch_forecast_log_id_seq') is not null then execute 'grant usage,select on sequence public.gridwatch_forecast_log_id_seq to service_role'; end if;end$$;

-- Dibaca sekali tiap kiriman ESP32.
create or replace function public.dc_engine_load() returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'learning',(select coalesce(jsonb_object_agg(channel::text,jsonb_build_object('state',state,'rev',rev)),'{}'::jsonb) from public.gridwatch_learning),
  'rules',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'config',config,'state',state) order by created_at,id),'[]'::jsonb) from public.gridwatch_rules),
  'settings',(select value from public.gridwatch_settings where id),
  'perintah',(select jsonb_object_agg(target,nilai) from public.perintah));$$;

-- Menyimpan hasil mesin: status kanal, kejadian, aturan, perintah relay, dan log aktivitas.
create or replace function public.dc_engine_save(p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
 item jsonb; conflicts jsonb:='[]'; opened jsonb:='[]'; event_id bigint; changed integer;
begin
 for item in select value from jsonb_array_elements(coalesce(p->'learning','[]')) loop
  update public.gridwatch_learning set state=item->'state',rev=rev+1,updated_at=now()
   where channel=(item->>'channel')::smallint and rev=(item->>'rev')::integer;
  get diagnostics changed=row_count;
  if changed=0 then conflicts:=conflicts||to_jsonb((item->>'channel')::integer); end if;
 end loop;

 for item in select value from jsonb_array_elements(coalesce(p->'events','[]')) loop
  if item->>'op'='close' then
   update public.gridwatch_learning_events set closed_at=now()
    where channel=(item->>'channel')::smallint and kind=item->>'kind' and closed_at is null;
  elsif exists(select 1 from public.gridwatch_learning_events
   where channel=(item->>'channel')::smallint and kind=item->>'kind' and closed_at is null) then
   update public.gridwatch_learning_events set last_seen_at=now(),severity=item->>'severity',
    title=item->>'title',message=item->>'message',details=coalesce(item->'details','{}')
    where channel=(item->>'channel')::smallint and kind=item->>'kind' and closed_at is null;
  else
   insert into public.gridwatch_learning_events(channel,kind,severity,title,message,details)
    values((item->>'channel')::smallint,item->>'kind',item->>'severity',item->>'title',item->>'message',coalesce(item->'details','{}'))
    returning id into event_id;
   opened:=opened||jsonb_build_object('id',event_id,'channel',(item->>'channel')::integer,
    'severity',item->>'severity','title',item->>'title','message',item->>'message');
   insert into public.gridwatch_activity_logs(channel,event,message,tone)
    values(nullif((item->>'channel')::smallint,0),'learning_'||(item->>'kind'),item->>'title',
     case when item->>'severity'='info' then 'info' else item->>'severity' end);
  end if;
 end loop;

 for item in select value from jsonb_array_elements(coalesce(p->'rules','[]')) loop
  update public.gridwatch_rules set state=item->'state' where id=(item->>'id')::uuid;
 end loop;
 delete from public.gridwatch_rules where id in(select (value#>>'{}')::uuid from jsonb_array_elements(coalesce(p->'rules_delete','[]')));

 for item in select value from jsonb_array_elements(coalesce(p->'commands','[]')) loop
  perform public.dc_command(item->>'target',(item->>'value')::boolean);
 end loop;

 for item in select value from jsonb_array_elements(coalesce(p->'logs','[]')) loop
  insert into public.gridwatch_activity_logs(channel,event,message,tone)
   values(nullif((item->>'channel')::smallint,0),'automation',item->>'message',coalesce(item->>'tone','normal'));
 end loop;

 return jsonb_build_object(
  'conflicts',conflicts,
  'opened',opened,
  'perintah',(select jsonb_object_agg(target,nilai) from public.perintah),
  'channelNames',(select value->'channelNames' from public.gridwatch_settings where id),
  'subscribers',case when jsonb_array_length(opened)=0 then '[]'::jsonb else
   (select coalesce(jsonb_agg(s.chat_id),'[]'::jsonb) from public.gridwatch_telegram_subscriptions s
    join public.gridwatch_users u on u.id=s.user_id where s.is_active and u.is_active) end);
end$$;

create or replace function public.dc_learning_mark_notified(p_ids jsonb) returns jsonb
language sql security invoker set search_path='' as $$
 update public.gridwatch_learning_events set notified_at=now()
  where id in(select (value#>>'{}')::bigint from jsonb_array_elements(p_ids));
 select jsonb_build_object('ok',true);$$;

-- Untuk halaman website: status kanal, kejadian, dan data arus terbaru kanal itu.
create or replace function public.dc_learning(p_channel integer default null,p_limit integer default 200) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'server_time',now(),
  'channels',(select coalesce(jsonb_object_agg(channel::text,jsonb_build_object('state',state,'rev',rev,'updated_at',updated_at)),'{}'::jsonb)
   from public.gridwatch_learning where p_channel is null or channel=p_channel),
  'events',(select coalesce(jsonb_agg(jsonb_build_object('id',id::text,'channel',channel,'kind',kind,'severity',severity,
    'title',title,'message',message,'details',details,'openedAt',opened_at,'lastSeenAt',last_seen_at,
    'closedAt',closed_at,'readAt',read_at) order by opened_at desc,id desc),'[]'::jsonb)
   from(select * from public.gridwatch_learning_events where hidden_at is null
    and(p_channel is null or channel=p_channel) order by opened_at desc,id desc limit 100)e),
  'samples',case when p_channel is null then '[]'::jsonb else
   (select coalesce(jsonb_agg(jsonb_build_object('t',created_at,'i',current_a,'p',power_w,'relay',relay_on) order by created_at,id),'[]'::jsonb)
    from(select * from public.pengukuran where channel=p_channel order by created_at desc,id desc
     limit greatest(1,least(p_limit,1200)))s) end);$$;

create or replace function public.dc_learning_event_action(p_action text,p_id text) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 if p_action='read' then update public.gridwatch_learning_events set read_at=coalesce(read_at,now()) where id=p_id::bigint;
 elsif p_action='read_all' then update public.gridwatch_learning_events set read_at=now() where read_at is null;
 elsif p_action='hide_closed' then update public.gridwatch_learning_events set hidden_at=now() where closed_at is not null or read_at is not null;
 else raise exception 'invalid action'; end if;
 return jsonb_build_object('ok',true);
end$$;

-- Simpan satu kanal dari aksi pengguna (mulai kalibrasi, simpan pola, dan sebagainya).
create or replace function public.dc_learning_set(p_channel integer,p_rev integer,p_state jsonb,p_message text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare changed integer;
begin
 update public.gridwatch_learning set state=p_state,rev=rev+1,updated_at=now() where channel=p_channel and rev=p_rev;
 get diagnostics changed=row_count;
 if changed=0 then return jsonb_build_object('ok',false,'error','conflict'); end if;
 -- Kejadian lama tidak relevan lagi setelah profil berubah.
 update public.gridwatch_learning_events set closed_at=now() where channel=p_channel and closed_at is null and kind<>'automation';
 if coalesce(p_message,'')<>'' then
  insert into public.gridwatch_activity_logs(channel,event,message,tone) values(p_channel,'learning_profile',p_message,'info');
 end if;
 return jsonb_build_object('ok',true);
end$$;

create or replace function public.dc_rule_change(p_action text,p_id uuid,p_config jsonb,p_state jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 if p_action='create' then
  if (select count(*) from public.gridwatch_rules)>=32 then return jsonb_build_object('error','limit'); end if;
  insert into public.gridwatch_rules(id,config,state) values(p_id,p_config,coalesce(p_state,'{}')) on conflict(id) do nothing;
 elsif p_action='update_state' then update public.gridwatch_rules set state=p_state where id=p_id;
 elsif p_action='delete' then delete from public.gridwatch_rules where id=p_id;
 elsif p_action<>'list' then raise exception 'invalid action'; end if;
 return jsonb_build_object('rules',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'config',config,'state',state) order by created_at,id),'[]'::jsonb) from public.gridwatch_rules));
end$$;

-- Energi per hari per kanal (kWh), metode trapesium. Jeda di atas 10 detik tidak diisi (dianggap data hilang, bukan nol).
create or replace function public.dc_energy_calc(p_from date,p_to date)
returns table(day date,channel smallint,kwh double precision,covered double precision)
language sql stable security invoker set search_path='' as $$
with bounds as(select (p_from::timestamp at time zone 'Asia/Jakarta') as start_at,
  least(now(),((p_to+1)::timestamp at time zone 'Asia/Jakarta')) as end_at),
ordered as(select r.channel,r.created_at t1,r.power_w p1,lag(r.created_at) over w t0,lag(r.power_w) over w p0
 from public.pengukuran r,bounds b where r.created_at>=b.start_at-interval '10 seconds' and r.created_at<b.end_at
 window w as(partition by r.channel order by r.created_at,r.id)),
seg as(select channel,(t1 at time zone 'Asia/Jakarta')::date as d,extract(epoch from t1-t0) s,(p0+p1)/2 w
 from ordered where t0 is not null and t1>t0 and t1-t0<=interval '10 seconds')
select d,channel::smallint,(sum(w*s)/3600000)::double precision,sum(s)::double precision
 from seg where d between p_from and p_to group by d,channel$$;

-- Hari lampau yang belum diringkas dihitung dari data mentah (paling banyak 31 hari per panggilan) lalu disimpan.
-- Hari ini selalu dihitung langsung. Bentuk keluaran sama seperti sebelumnya. Maksimal 800 hari.
create or replace function public.dc_daily_energy(p_days integer default 62) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare today date:=(now() at time zone 'Asia/Jakarta')::date; first_day date; d date;
begin
 first_day:=today-(greatest(1,least(p_days,800))-1);
 for d in select g::date from generate_series(first_day,today-1,interval '1 day') g
  where not exists(select 1 from public.gridwatch_energy_daily e where e.day=g::date)
  order by 1 desc limit 31 loop
  insert into public.gridwatch_energy_daily(day,channel,kwh,covered_s)
   select c.day,c.channel,c.kwh,c.covered from public.dc_energy_calc(d,d) c on conflict do nothing;
 end loop;
 return jsonb_build_object('timezone','Asia/Jakarta','today',today,'days',coalesce((
  select jsonb_agg(q.x order by q.x->>'day',(q.x->>'channel')::integer) from(
   select jsonb_build_object('day',e.day,'channel',e.channel,'kwh',e.kwh,'covered_s',e.covered_s) x
    from public.gridwatch_energy_daily e where e.day between first_day and today-1
   union all
   select jsonb_build_object('day',c.day,'channel',c.channel,'kwh',c.kwh,'covered_s',c.covered)
    from public.dc_energy_calc(today,today) c) q),'[]'::jsonb));
end$$;

-- Menyimpan prediksi (satu baris per jenis, target, dan tanggal pembuatan) dan menutup peringatan anggaran yang sudah tidak berlaku.
create or replace function public.dc_forecast_save(p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r jsonb; n integer:=0;
begin
 for r in select value from jsonb_array_elements(coalesce(p->'rows','[]')) loop
  insert into public.gridwatch_forecast_log(kind,target,created_on,model,predicted_kwh,detail)
   values(r->>'kind',r->>'target',(now() at time zone 'Asia/Jakarta')::date,r->>'model',(r->>'predicted_kwh')::double precision,coalesce(r->'detail','{}'))
   on conflict(kind,target,created_on) do update set model=excluded.model,predicted_kwh=excluded.predicted_kwh,detail=excluded.detail,created_at=now();
  n:=n+1;
 end loop;
 update public.gridwatch_learning_events set closed_at=now()
  where channel=0 and kind='forecast_budget' and closed_at is null
   and (coalesce((p->>'over')::boolean,false)=false or details->>'month' is distinct from p->>'month');
 return jsonb_build_object('saved',n);
end$$;

create or replace function public.dc_forecast_log(p_limit integer default 200) returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'target',target,'created_on',created_on,'created_at',created_at,
   'model',model,'predicted_kwh',predicted_kwh,'detail',detail) order by created_at desc),'[]'::jsonb)
 from(select * from public.gridwatch_forecast_log order by created_at desc limit greatest(1,least(p_limit,500))) l$$;

create or replace function public.dc_extra(p_key text,p_value jsonb default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 if p_value is not null then
  insert into public.gridwatch_extra(key,value,updated_at) values(p_key,p_value,now())
   on conflict(key) do update set value=excluded.value,updated_at=now();
 end if;
 return coalesce((select value from public.gridwatch_extra where key=p_key),'null'::jsonb);
end$$;

do $$declare r record;begin for r in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in('dc_engine_load','dc_engine_save','dc_learning_mark_notified','dc_learning','dc_learning_event_action','dc_learning_set','dc_rule_change','dc_daily_energy','dc_extra','dc_energy_calc','dc_forecast_save','dc_forecast_log') loop
 execute format('revoke all on function %s from public,anon,authenticated',r.signature);
 execute format('grant execute on function %s to service_role',r.signature);end loop;end$$;
notify pgrst,'reload schema';
commit;
