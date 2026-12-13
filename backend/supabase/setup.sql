-- Run the WHOLE file in Supabase SQL Editor. Compatible with prototype setup.sql.
-- Three core tables + three supporting tables for the existing frontend features.
begin;
create table if not exists public.pengukuran(
 id bigint generated always as identity primary key,created_at timestamptz not null default now(),
 channel smallint not null check(channel between 1 and 4),voltage_v real not null,current_a real not null,power_w real not null);
alter table public.pengukuran enable row level security;
alter table public.pengukuran add column if not exists temperature_c real;
alter table public.pengukuran add column if not exists relay_on boolean;
create index if not exists pengukuran_created_at_idx on public.pengukuran(created_at desc);
create index if not exists pengukuran_channel_time_idx on public.pengukuran(channel,created_at desc,id desc);
create table if not exists public.status_perangkat(
 id smallint primary key default 1 check(id=1),last_seen timestamptz not null default now(),led_on boolean not null default false,rssi integer,uptime_s bigint);
alter table public.status_perangkat enable row level security;
alter table public.status_perangkat add column if not exists relay_on jsonb not null default '{}';
create table if not exists public.perintah(
 target text primary key,nilai boolean not null default false,updated_at timestamptz not null default now());
alter table public.perintah enable row level security;
alter table public.perintah add column if not exists command_id uuid;
alter table public.perintah add column if not exists confirmed_at timestamptz;
insert into public.perintah(target,nilai) values('led',false),('relay1',false),('relay2',false),('relay3',false),('relay4',false) on conflict do nothing;
create table if not exists public.gridwatch_settings(
 id boolean primary key default true check(id),value jsonb not null,alerts_enabled boolean not null default false,updated_at timestamptz not null default now());
alter table public.gridwatch_settings enable row level security;
insert into public.gridwatch_settings(id,value) values(true,'{"totalThresholdW":50,"channelThresholds":{"1":15,"2":15,"3":15,"4":15},"channelNames":{"1":"Ruang Keluarga","2":"Ruang Kerja","3":"Kamar Tidur","4":"Taman"},"tariffPerKwh":1500,"cooldownSeconds":30}') on conflict do nothing;
create table if not exists public.gridwatch_alerts(
 id bigint generated always as identity primary key,channel smallint not null check(channel between 0 and 4),severity text not null check(severity in('warning','critical')),
 measured_w real not null,threshold_w real not null,opened_at timestamptz not null default now(),last_seen_at timestamptz not null default now(),resolved_at timestamptz,acknowledged_at timestamptz,hidden_at timestamptz);
alter table public.gridwatch_alerts enable row level security;
alter table public.gridwatch_alerts add column if not exists last_notified_at timestamptz;
alter table public.gridwatch_alerts add column if not exists last_notified_severity text;
alter table public.gridwatch_alerts add column if not exists resolved_notified_at timestamptz;
create unique index if not exists gridwatch_one_active_alert on public.gridwatch_alerts(channel) where resolved_at is null;
create index if not exists gridwatch_alert_time on public.gridwatch_alerts(opened_at desc,id desc);
create table if not exists public.gridwatch_activity_logs(
 id bigint generated always as identity primary key,channel smallint check(channel between 1 and 4),event text not null,message text not null,tone text not null default 'normal',details jsonb not null default '{}',created_at timestamptz not null default now());
alter table public.gridwatch_activity_logs enable row level security;
create index if not exists gridwatch_activity_time on public.gridwatch_activity_logs(created_at desc,id desc);
create table if not exists public.gridwatch_users(
 id uuid primary key default gen_random_uuid(),username text unique not null,password_hash text not null,
 role text not null default 'admin' check(role in('admin')),is_active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now());
alter table public.gridwatch_users enable row level security;
create table if not exists public.gridwatch_sessions(
 id uuid primary key,user_id uuid not null references public.gridwatch_users(id) on delete cascade,
 token_hash text not null,expires_at timestamptz not null,revoked_at timestamptz,created_at timestamptz not null default now());
alter table public.gridwatch_sessions enable row level security;
create index if not exists gridwatch_sessions_user_idx on public.gridwatch_sessions(user_id);
create index if not exists gridwatch_sessions_exp_idx on public.gridwatch_sessions(expires_at);
create table if not exists public.gridwatch_login_attempts(
 key text primary key,attempts integer not null default 0,window_started_at timestamptz not null default now(),locked_until timestamptz);
alter table public.gridwatch_login_attempts enable row level security;
create table if not exists public.gridwatch_telegram_links(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.gridwatch_users(id) on delete cascade,
 token_hash text unique not null,expires_at timestamptz not null,used_at timestamptz,created_at timestamptz not null default now());
alter table public.gridwatch_telegram_links enable row level security;
create index if not exists gridwatch_telegram_links_user_idx on public.gridwatch_telegram_links(user_id);
create table if not exists public.gridwatch_telegram_subscriptions(
 user_id uuid primary key references public.gridwatch_users(id) on delete cascade,
 chat_id bigint unique not null,chat_type text not null default 'private',telegram_username text,display_name text,
 is_active boolean not null default true,linked_at timestamptz not null default now(),updated_at timestamptz not null default now());
alter table public.gridwatch_telegram_subscriptions enable row level security;
do $$declare t text;begin foreach t in array array['pengukuran','status_perangkat','perintah','gridwatch_settings','gridwatch_alerts','gridwatch_activity_logs','gridwatch_users','gridwatch_sessions','gridwatch_login_attempts','gridwatch_telegram_links','gridwatch_telegram_subscriptions'] loop
 execute format('revoke all on table public.%I from public,anon,authenticated',t);
 execute format('grant select,insert,update,delete on table public.%I to service_role',t);
 end loop;end$$;
grant usage,select on sequence public.pengukuran_id_seq,public.gridwatch_alerts_id_seq,public.gridwatch_activity_logs_id_seq to service_role;

create or replace function public.dc_health() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('schema_version','1.1.0','targets',count(*)) from public.perintah;$$;
create or replace function public.dc_command(p_target text,p_nilai boolean) returns jsonb language plpgsql security invoker set search_path='' as $$
declare cmd public.perintah%rowtype;
begin perform pg_advisory_xact_lock(741903);
 if p_target not in('led','relay1','relay2','relay3','relay4') or p_nilai is null then raise exception 'invalid command';end if;
 insert into public.perintah(target,nilai,updated_at,command_id,confirmed_at) values(p_target,p_nilai,now(),gen_random_uuid(),null)
 on conflict(target) do update set nilai=excluded.nilai,updated_at=excluded.updated_at,command_id=excluded.command_id,confirmed_at=null returning * into cmd;
 insert into public.gridwatch_activity_logs(channel,event,message,details)
 values(case when p_target='led' then null else right(p_target,1)::smallint end,'command_requested','Perintah '||p_target||case when p_nilai then ' ON disimpan' else ' OFF disimpan' end,jsonb_build_object('command_id',cmd.command_id));
 return jsonb_build_object('ok',true,'perintah',(select jsonb_object_agg(target,nilai) from public.perintah),
  'command',jsonb_build_object('id',cmd.command_id,'target',cmd.target,'desired',cmd.nilai,'status','pending','issued_at',cmd.updated_at));
end$$;
create or replace function public.dc_ingest(p_body jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare k jsonb;r jsonb:=coalesce(p_body->'relay_on','{}'::jsonb);target_key text;a record;settings public.gridwatch_settings%rowtype;
 watts double precision;lim double precision;latest_count integer;
begin perform pg_advisory_xact_lock(741903);
 for k in select value from jsonb_array_elements(p_body->'kanal') loop
 insert into public.pengukuran(channel,voltage_v,current_a,power_w,temperature_c,relay_on)
 values((k->>'ch')::smallint,(k->>'v')::real,(k->>'i')::real,(k->>'p')::real,(k->>'temperature_c')::real,(r->>('relay'||(k->>'ch')))::boolean);
 end loop;
 insert into public.status_perangkat(id,last_seen,led_on,rssi,uptime_s,relay_on)
 values(1,now(),(p_body->>'led_on')::boolean,(p_body->>'rssi')::integer,(p_body->>'uptime_s')::bigint,r)
 on conflict(id) do update set last_seen=excluded.last_seen,led_on=excluded.led_on,rssi=excluded.rssi,uptime_s=excluded.uptime_s,
 relay_on=public.status_perangkat.relay_on||excluded.relay_on;
 -- Reported GPIO/LED state confirms the requested state. No fabricated hardware ACK.
 for target_key in select key from jsonb_each(r) union all select 'led' loop
 for a in update public.perintah set confirmed_at=now()
 where target=target_key and command_id is not null and confirmed_at is null
 and nilai=case when target_key='led' then (p_body->>'led_on')::boolean else(r->>target_key)::boolean end
 returning * loop
 insert into public.gridwatch_activity_logs(channel,event,message,details) values(case when a.target='led' then null else right(a.target,1)::smallint end,'state_reported',a.target||' dikonfirmasi laporan ESP32',jsonb_build_object('command_id',a.command_id));
 end loop;end loop;
 select * into settings from public.gridwatch_settings where id;
 if settings.alerts_enabled then
 for k in select value from jsonb_array_elements(p_body->'kanal') loop
 lim:=(settings.value->'channelThresholds'->>(k->>'ch'))::double precision;watts:=(k->>'p')::double precision;
 if lim>0 and watts>lim then
 insert into public.gridwatch_alerts(channel,severity,measured_w,threshold_w) values((k->>'ch')::smallint,case when watts>=lim*1.15 then 'critical' else 'warning' end,watts,lim)
 on conflict(channel) where resolved_at is null do update set severity=excluded.severity,measured_w=excluded.measured_w,threshold_w=excluded.threshold_w,last_seen_at=now();
 else update public.gridwatch_alerts set resolved_at=now() where channel=(k->>'ch')::smallint and resolved_at is null;end if;
 end loop;
 select count(*),sum(power_w) into latest_count,watts from(select distinct on(channel) channel,power_w,created_at from public.pengukuran order by channel,created_at desc,id desc)s where created_at>=now()-interval '5 seconds';
 lim:=(settings.value->>'totalThresholdW')::double precision;
 if latest_count=4 and lim>0 and watts>lim then
 insert into public.gridwatch_alerts(channel,severity,measured_w,threshold_w) values(0,case when watts>=lim*1.15 then 'critical' else 'warning' end,watts,lim)
 on conflict(channel) where resolved_at is null do update set severity=excluded.severity,measured_w=excluded.measured_w,threshold_w=excluded.threshold_w,last_seen_at=now();
 elsif latest_count=4 then update public.gridwatch_alerts set resolved_at=now() where channel=0 and resolved_at is null;end if;
 end if;
 return jsonb_build_object('ok',true,'perintah',(select jsonb_object_agg(target,nilai) from public.perintah));
end$$;
create or replace function public.dc_snapshot(p_limit integer default 240) returns jsonb language sql stable security invoker set search_path='' as $$
with latest as(select distinct on(channel)* from public.pengukuran order by channel,created_at desc,id desc),
recent as(select * from public.pengukuran order by created_at desc,id desc limit greatest(1,least(p_limit,1000))),s as(select * from public.status_perangkat where id=1)
select jsonb_build_object('server_time',now(),'status',coalesce((select to_jsonb(s)||jsonb_build_object('online',last_seen>=now()-interval '15 seconds') from s),'{"online":false}'::jsonb),
 'perintah',(select jsonb_object_agg(target,nilai) from public.perintah),
 'led_command',(select case when command_id is null then null else jsonb_build_object('id',command_id,'desired',nilai,'status',case when confirmed_at is not null then 'confirmed' when updated_at<now()-interval '12 seconds' then 'timeout' else 'pending' end) end from public.perintah where target='led'),
 'channels',(select jsonb_agg(jsonb_build_object('id',ch,'name',settings.value->'channelNames'->>ch::text,'online',coalesce(l.created_at>=now()-interval '15 seconds',false),'last_seen',l.created_at,
 'relay_on',(select(relay_on->>('relay'||ch))::boolean from s),
 'latest',case when l.id is null then null else jsonb_build_object('voltage_v',l.voltage_v,'current_a',l.current_a,'power_w',l.power_w,'temperature_c',l.temperature_c,'sensor_ok',true) end,
 'command',case when p.command_id is null then null else jsonb_build_object('id',p.command_id,'desired',p.nilai,'status',case when p.confirmed_at is not null then 'confirmed' when p.updated_at<now()-interval '12 seconds' then 'timeout' else 'pending' end) end) order by ch)
 from generate_series(1,4)ch cross join public.gridwatch_settings settings left join latest l on l.channel=ch left join public.perintah p on p.target='relay'||ch where settings.id),
 'data',(select coalesce(jsonb_agg(to_jsonb(recent)-'id' order by created_at,id),'[]'::jsonb) from recent));$$;
create or replace function public.dc_settings() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('settings',value,'updated_at',updated_at) from public.gridwatch_settings where id;$$;
create or replace function public.dc_set_settings(p_settings jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
begin perform pg_advisory_xact_lock(741903);update public.gridwatch_settings set value=p_settings,alerts_enabled=true,updated_at=now() where id;
 update public.gridwatch_alerts set resolved_at=now() where resolved_at is null;
 insert into public.gridwatch_activity_logs(event,message) values('settings_updated','Pengaturan bersama diperbarui');return public.dc_settings();end$$;
create or replace function public.dc_alerts(p_limit integer default 100) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('alerts',coalesce(jsonb_agg(jsonb_build_object('id',id::text,'channelId',nullif(channel,0),'severity',severity,
 'title',case when channel=0 then 'Total daya melebihi batas' else 'Kanal '||channel||' melebihi batas' end,'description',measured_w||' W / batas '||threshold_w||' W',
 'measuredW',measured_w,'thresholdW',threshold_w,'occurredAt',opened_at,'lastSeenAt',last_seen_at,'resolved',resolved_at is not null or acknowledged_at is not null,'physicallyResolved',resolved_at is not null) order by opened_at desc,id desc),'[]'::jsonb))
 from(select * from public.gridwatch_alerts where hidden_at is null order by opened_at desc,id desc limit greatest(1,least(p_limit,500)))a;$$;
create or replace function public.dc_alert_action(p_action text,p_id text) returns jsonb language plpgsql security invoker set search_path='' as $$
begin perform pg_advisory_xact_lock(741903);if p_action='acknowledge' then update public.gridwatch_alerts set acknowledged_at=coalesce(acknowledged_at,now()) where id=p_id::bigint;
 elsif p_action='hide_resolved' then update public.gridwatch_alerts set hidden_at=now() where resolved_at is not null or acknowledged_at is not null;else raise exception 'invalid action';end if;return jsonb_build_object('ok',true);end$$;
create or replace function public.dc_activities(p_limit integer default 100) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('activities',coalesce(jsonb_agg(jsonb_build_object('id',id::text,'channelId',channel,'message',message,'tone',tone,'occurredAt',created_at) order by created_at desc,id desc),'[]'::jsonb))
 from(select * from public.gridwatch_activity_logs order by created_at desc,id desc limit greatest(1,least(p_limit,500)))a;$$;
-- Energi riil: trapezoidal, gap >10 detik tidak diisi, bucket WIB.
create or replace function public.dc_history(p_range text default 'today') returns jsonb language sql stable security invoker set search_path='' as $$
with bounds as(select(date_trunc('day',now() at time zone 'Asia/Jakarta')-case p_range when '7d' then interval '6 days' when '30d' then interval '29 days' when 'yesterday' then interval '1 day' else interval '0 days' end) at time zone 'Asia/Jakarta' as start_at,
case when p_range='yesterday' then date_trunc('day',now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta' else now() end as end_at,case when p_range in('today','yesterday') then interval '1 hour' else interval '1 day' end as step),
ordered as(select r.channel,r.created_at as t1,r.power_w as p1,lag(r.created_at) over w as t0,lag(r.power_w) over w as p0 from public.pengukuran r cross join bounds b where r.created_at>=b.start_at-interval '10 seconds' and r.created_at<=b.end_at window w as(partition by r.channel order by r.created_at,r.id)),
intervals as(select *,extract(epoch from(t1-t0)) as seconds from ordered where t1>t0 and t1-t0<=interval '10 seconds'),
buckets as(select s as bucket_start,least(s+b.step,b.end_at) as bucket_end,b.* from bounds b cross join lateral generate_series(b.start_at,b.end_at,b.step)s),
segments as(select i.channel,b.bucket_start,extract(epoch from(least(i.t1,b.bucket_end)-greatest(i.t0,b.bucket_start))) as covered_seconds,
(i.p0+(i.p1-i.p0)*extract(epoch from(greatest(i.t0,b.bucket_start)-i.t0))/i.seconds) as power_start,(i.p0+(i.p1-i.p0)*extract(epoch from(least(i.t1,b.bucket_end)-i.t0))/i.seconds) as power_end from intervals i join buckets b on i.t1>b.bucket_start and i.t0<b.bucket_end),
aggregated as(select channel,bucket_start,sum(covered_seconds) as covered_seconds,sum((power_start+power_end)/2*covered_seconds)/3600000 as energy_kwh from segments group by channel,bucket_start),
points as(select ch as channel,b.bucket_start,b.bucket_end,a.energy_kwh,case when a.covered_seconds>0 then a.energy_kwh*3600000/a.covered_seconds else null end as average_power_w,coalesce(a.covered_seconds,0) as covered_seconds from generate_series(1,4)ch cross join buckets b left join aggregated a on a.channel=ch and a.bucket_start=b.bucket_start where b.bucket_end>b.bucket_start)
select jsonb_build_object('range',p_range,'timezone','Asia/Jakarta','energy_kwh',(select sum(energy_kwh) from points),'points',coalesce((select jsonb_agg(to_jsonb(p) order by bucket_start,channel) from points p),'[]'::jsonb)) from bounds b;$$;
create or replace function public.dc_upsert_user(p_username text,p_password_hash text,p_role text default 'admin') returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_username text:=lower(trim(coalesce(p_username,'')));u public.gridwatch_users%rowtype;
begin perform pg_advisory_xact_lock(741903);
 if v_username='' or length(v_username)>64 or coalesce(p_password_hash,'')='' or p_role<>'admin' then raise exception 'invalid user';end if;
 insert into public.gridwatch_users(username,password_hash,role,is_active,updated_at) values(v_username,p_password_hash,p_role,true,now())
 on conflict(username) do update set password_hash=excluded.password_hash,role=excluded.role,is_active=true,updated_at=now() returning * into u;
 return jsonb_build_object('id',u.id,'username',u.username,'role',u.role);
end$$;
create or replace function public.dc_user_for_login(p_username text,p_ip text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_username text:=lower(trim(coalesce(p_username,'')));v_ip text:=coalesce(nullif(trim(p_ip),''),'unknown');
 v_locked timestamptz;u public.gridwatch_users%rowtype;
begin
 select max(locked_until) into v_locked from public.gridwatch_login_attempts
 where key in('ip:'||v_ip||':user:'||v_username,'ip:'||v_ip) and locked_until is not null and locked_until>now();
 if v_locked is not null then
  return jsonb_build_object('locked',true,'retry_after_s',greatest(1,ceil(extract(epoch from(v_locked-now())))::integer),'user',null);
 end if;
 select * into u from public.gridwatch_users where username=v_username and is_active;
 return jsonb_build_object('locked',false,'retry_after_s',0,
  'user',case when u.id is null then null else jsonb_build_object('id',u.id,'username',u.username,'password_hash',u.password_hash,'role',u.role,'is_active',u.is_active) end);
end$$;
create or replace function public.dc_record_login_attempt(p_username text,p_ip text,p_success boolean) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_username text:=lower(trim(coalesce(p_username,'')));v_ip text:=coalesce(nullif(trim(p_ip),''),'unknown');
 k_pair text:='ip:'||v_ip||':user:'||v_username;k_ip text:='ip:'||v_ip;v_locked timestamptz;rec record;
begin perform pg_advisory_xact_lock(741903);
 if p_success then
  delete from public.gridwatch_login_attempts where key in(k_pair,k_ip);
  return jsonb_build_object('locked',false,'retry_after_s',0);
 end if;
 for rec in select * from(values(k_pair,5),(k_ip,15)) as t(k,lim) loop
  insert into public.gridwatch_login_attempts(key,attempts,window_started_at,locked_until) values(rec.k,1,now(),null)
  on conflict(key) do update set
   attempts=case when public.gridwatch_login_attempts.window_started_at<now()-interval '15 minutes' then 1 else public.gridwatch_login_attempts.attempts+1 end,
   window_started_at=case when public.gridwatch_login_attempts.window_started_at<now()-interval '15 minutes' then now() else public.gridwatch_login_attempts.window_started_at end,
   locked_until=case when (case when public.gridwatch_login_attempts.window_started_at<now()-interval '15 minutes' then 1 else public.gridwatch_login_attempts.attempts+1 end)>=rec.lim
    then now()+interval '15 minutes' else null end;
 end loop;
 select max(locked_until) into v_locked from public.gridwatch_login_attempts where key in(k_pair,k_ip) and locked_until is not null and locked_until>now();
 return jsonb_build_object('locked',v_locked is not null,'retry_after_s',case when v_locked is null then 0 else greatest(1,ceil(extract(epoch from(v_locked-now())))::integer) end);
end$$;
create or replace function public.dc_create_session(p_session_id uuid,p_user_id uuid,p_token_hash text,p_expires_at timestamptz) returns jsonb language plpgsql security invoker set search_path='' as $$
begin perform pg_advisory_xact_lock(741903);
 delete from public.gridwatch_sessions where expires_at<=now()-interval '1 day';
 insert into public.gridwatch_sessions(id,user_id,token_hash,expires_at) values(p_session_id,p_user_id,p_token_hash,p_expires_at);
 insert into public.gridwatch_activity_logs(event,message) values('login_success','Sesi admin dimulai');
 return jsonb_build_object('ok',true,'session_id',p_session_id,'expires_at',p_expires_at);
end$$;
create or replace function public.dc_verify_session(p_session_id uuid,p_token_hash text) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(
  (select jsonb_build_object('valid',true,'username',u.username,'role',u.role,'expires_at',s.expires_at)
   from public.gridwatch_sessions s join public.gridwatch_users u on u.id=s.user_id
   where s.id=p_session_id and s.token_hash=p_token_hash and s.revoked_at is null and s.expires_at>now() and u.is_active),
  '{"valid":false}'::jsonb);$$;
create or replace function public.dc_revoke_session(p_session_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_id uuid;
begin perform pg_advisory_xact_lock(741903);
 update public.gridwatch_sessions set revoked_at=coalesce(revoked_at,now()) where id=p_session_id and revoked_at is null returning id into v_id;
 if v_id is not null then
  insert into public.gridwatch_activity_logs(event,message) values('logout','Sesi admin diakhiri (logout)');
 end if;
 return jsonb_build_object('ok',true);
end$$;
create or replace function public.dc_telegram_status(p_username text) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(
  (select jsonb_build_object('connected',true,'chat_id',s.chat_id,'chat_type',s.chat_type,'telegram_username',s.telegram_username,'display_name',s.display_name,'linked_at',s.linked_at)
   from public.gridwatch_telegram_subscriptions s join public.gridwatch_users u on u.id=s.user_id
   where u.username=lower(trim(coalesce(p_username,''))) and u.is_active and s.is_active),
  '{"connected":false}'::jsonb);$$;
create or replace function public.dc_telegram_create_link(p_username text,p_token_hash text,p_expires_at timestamptz) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_uid uuid;
begin perform pg_advisory_xact_lock(741903);
 select id into v_uid from public.gridwatch_users where username=lower(trim(coalesce(p_username,''))) and is_active;
 if v_uid is null or coalesce(p_token_hash,'')='' then raise exception 'invalid user or token';end if;
 delete from public.gridwatch_telegram_links where expires_at<=now()-interval '1 hour' or (user_id=v_uid and used_at is null);
 insert into public.gridwatch_telegram_links(user_id,token_hash,expires_at) values(v_uid,p_token_hash,p_expires_at);
 return jsonb_build_object('ok',true,'expires_at',p_expires_at);
end$$;
create or replace function public.dc_telegram_complete_link(p_token_hash text,p_chat_id bigint,p_chat_type text,p_tg_username text,p_display_name text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_link public.gridwatch_telegram_links%rowtype;v_username text;
begin perform pg_advisory_xact_lock(741903);
 select l.* into v_link from public.gridwatch_telegram_links l join public.gridwatch_users u on u.id=l.user_id
 where l.token_hash=p_token_hash and l.used_at is null and l.expires_at>now() and u.is_active;
 if v_link.id is null then return jsonb_build_object('ok',false,'reason','invalid_or_expired');end if;
 update public.gridwatch_telegram_links set used_at=now() where id=v_link.id;
 delete from public.gridwatch_telegram_subscriptions where chat_id=p_chat_id and user_id<>v_link.user_id;
 insert into public.gridwatch_telegram_subscriptions(user_id,chat_id,chat_type,telegram_username,display_name,is_active,linked_at,updated_at)
 values(v_link.user_id,p_chat_id,coalesce(nullif(trim(p_chat_type),''),'private'),nullif(trim(coalesce(p_tg_username,'')),''),nullif(trim(coalesce(p_display_name,'')),''),true,now(),now())
 on conflict(user_id) do update set chat_id=excluded.chat_id,chat_type=excluded.chat_type,telegram_username=excluded.telegram_username,display_name=excluded.display_name,is_active=true,linked_at=now(),updated_at=now();
 select username into v_username from public.gridwatch_users where id=v_link.user_id;
 insert into public.gridwatch_activity_logs(event,message) values('telegram_linked','Notifikasi Telegram berhasil dihubungkan');
 return jsonb_build_object('ok',true,'username',v_username);
end$$;
create or replace function public.dc_telegram_disconnect(p_username text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_uid uuid;v_deleted integer;
begin perform pg_advisory_xact_lock(741903);
 select id into v_uid from public.gridwatch_users where username=lower(trim(coalesce(p_username,'')));
 if v_uid is null then return jsonb_build_object('ok',true);end if;
 delete from public.gridwatch_telegram_links where user_id=v_uid and used_at is null;
 delete from public.gridwatch_telegram_subscriptions where user_id=v_uid;
 get diagnostics v_deleted=row_count;
 if v_deleted>0 then
  insert into public.gridwatch_activity_logs(event,message) values('telegram_disconnected','Koneksi Telegram diputuskan');
 end if;
 return jsonb_build_object('ok',true);
end$$;
create or replace function public.dc_telegram_pending_notifications() returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_settings jsonb;v_cooldown integer;v_subs jsonb;v_items jsonb;
begin
 select value into v_settings from public.gridwatch_settings where id;
 v_cooldown:=greatest(1,coalesce((v_settings->>'cooldownSeconds')::integer,30));
 select coalesce(jsonb_agg(s.chat_id),'[]'::jsonb) into v_subs
 from public.gridwatch_telegram_subscriptions s join public.gridwatch_users u on u.id=s.user_id
 where s.is_active and u.is_active;
 if jsonb_array_length(v_subs)=0 then
  return jsonb_build_object('subscribers','[]'::jsonb,'channelNames',coalesce(v_settings->'channelNames','{}'::jsonb),'items','[]'::jsonb);
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'channel',a.channel,'severity',a.severity,'measured_w',a.measured_w,'threshold_w',a.threshold_w,'resolved',a.resolved_at is not null,'opened_at',a.opened_at,'resolved_at',a.resolved_at) order by a.opened_at asc,a.id asc),'[]'::jsonb) into v_items
 from(
  select * from public.gridwatch_alerts
  where (resolved_at is null and (last_notified_at is null or (severity='critical' and coalesce(last_notified_severity,'')<>'critical') or last_notified_at<=now()-make_interval(secs=>v_cooldown)))
     or (resolved_at is not null and last_notified_at is not null and resolved_notified_at is null)
  order by opened_at asc,id asc limit 10
 )a;
 return jsonb_build_object('subscribers',v_subs,'channelNames',coalesce(v_settings->'channelNames','{}'::jsonb),'items',v_items);
end$$;
create or replace function public.dc_telegram_mark_notified(p_alert_id bigint,p_severity text,p_resolved boolean) returns jsonb language plpgsql security invoker set search_path='' as $$
begin perform pg_advisory_xact_lock(741903);
 if p_resolved then
  update public.gridwatch_alerts set resolved_notified_at=now() where id=p_alert_id;
 else
  update public.gridwatch_alerts set last_notified_at=now(),last_notified_severity=p_severity where id=p_alert_id;
 end if;
 return jsonb_build_object('ok',true);
end$$;
do $$declare r record;begin for r in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and left(p.proname,3)='dc_' loop
 execute format('revoke all on function %s from public,anon,authenticated',r.signature);execute format('grant execute on function %s to service_role',r.signature);end loop;end$$;
notify pgrst,'reload schema';
commit;
-- Retensi opsional, jalankan setelah kebijakan data disepakati:
-- delete from public.pengukuran where created_at < now()-interval '7 days';
