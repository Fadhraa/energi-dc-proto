-- GridWatch frontend-aligned schema. Execute this whole file as postgres.
-- Private tables + service-role-only RPC. Does not modify prototype tables.
begin;
create schema if not exists gridwatch;
revoke all on schema gridwatch from public,anon,authenticated;
grant usage on schema gridwatch to service_role;
create table if not exists gridwatch.devices(
 id text primary key check(id in ('NODE-01','NODE-02','NODE-03')),name text not null,enabled boolean not null default true,
 last_seen timestamptz,last_received_at timestamptz,boot_id text,rssi integer,uptime_s bigint);
insert into gridwatch.devices(id,name,enabled) values('NODE-01','ESP32 Utama',true),('NODE-02','ESP32 Cabang B',false),('NODE-03','ESP32 Cabang C',false) on conflict do nothing;
create table if not exists gridwatch.channels(
 id smallint primary key check(id between 1 and 4),device_id text references gridwatch.devices(id),name text not null,
 last_seen timestamptz,latest jsonb,relay_on boolean,relay_observed_at timestamptz);
-- Default matches repository firmware. Re-map to actual wiring before use.
insert into gridwatch.channels(id,device_id,name) values(1,'NODE-01','Ruang Keluarga'),(2,'NODE-01','Ruang Kerja'),(3,'NODE-01','Kamar Tidur'),(4,'NODE-01','Taman') on conflict do nothing;
create index if not exists gw_channel_device on gridwatch.channels(device_id);
create table if not exists gridwatch.sensor_readings(
 id bigint generated always as identity primary key,device_id text not null references gridwatch.devices(id),channel smallint not null references gridwatch.channels(id),
 boot_id text not null check(boot_id ~ '^[A-Za-z0-9_-]{8,64}$'),sequence integer not null check(sequence>=0),observed_at timestamptz not null,received_at timestamptz not null default now(),sensor_ok boolean not null,
 voltage_v double precision check(voltage_v between 0 and 32),current_a double precision check(current_a between -50 and 50),power_w double precision check(power_w between -1600 and 1600),temperature_c double precision check(temperature_c between -55 and 125),relay_on boolean not null,payload jsonb not null,
 unique(device_id,boot_id,sequence,channel),check(not sensor_ok or(voltage_v is not null and current_a is not null and power_w is not null)));
create index if not exists gw_readings_channel_time on gridwatch.sensor_readings(channel,observed_at desc,id desc);
create index if not exists gw_readings_time on gridwatch.sensor_readings(observed_at desc,id desc);
create index if not exists gw_readings_device_time on gridwatch.sensor_readings(device_id,observed_at desc);
create table if not exists gridwatch.thresholds(
 channel smallint not null check(channel between 0 and 4),metric text not null check(metric in ('power_w','current_a','voltage_v','temperature_c')),enabled boolean not null default false,
 warning_value double precision not null,critical_value double precision not null,hysteresis double precision not null default 0,consecutive_samples integer not null default 3 check(consecutive_samples between 1 and 30),pending_severity text,pending_count integer not null default 0,updated_at timestamptz not null default now(),primary key(channel,metric),
 check(warning_value<critical_value and hysteresis>=0 and hysteresis<=critical_value-warning_value));
insert into gridwatch.thresholds(channel,metric,warning_value,critical_value,hysteresis)
select c.id,v.metric,v.w,v.c,v.h from gridwatch.channels c cross join(values('power_w',15.0,17.25,0.5),('current_a',1.0,1.5,0.1),('voltage_v',14.0,15.0,0.2),('temperature_c',45.0,60.0,2.0))v(metric,w,c,h) on conflict do nothing;
insert into gridwatch.thresholds(channel,metric,warning_value,critical_value,hysteresis) values(0,'power_w',50,57.5,1) on conflict do nothing;
create table if not exists gridwatch.settings(id boolean primary key default true check(id),value jsonb not null,updated_at timestamptz not null default now());
-- Example thresholds disabled until calibrated/saved by admin.
insert into gridwatch.settings(id,value) values(true,'{"totalThresholdW":50,"channelThresholds":{"1":15,"2":15,"3":15,"4":15},"channelNames":{"1":"Ruang Keluarga","2":"Ruang Kerja","3":"Kamar Tidur","4":"Taman"},"tariffPerKwh":1500,"cooldownSeconds":30}') on conflict do nothing;
create table if not exists gridwatch.alerts(
 id bigint generated always as identity primary key,channel smallint check(channel between 0 and 4),metric text not null,severity text not null check(severity in ('warning','critical')),
 measured_value double precision,threshold_value double precision,opened_at timestamptz not null,last_seen_at timestamptz not null,resolved_at timestamptz,resolution text,acknowledged_at timestamptz,acknowledged_by uuid,hidden_at timestamptz);
create unique index if not exists gw_one_active_alert on gridwatch.alerts(channel,metric) where resolved_at is null;
create index if not exists gw_alerts_time on gridwatch.alerts(opened_at desc,id desc);
create table if not exists gridwatch.relay_commands(
 id uuid primary key default gen_random_uuid(),channel smallint not null references gridwatch.channels(id),device_id text not null references gridwatch.devices(id),boot_id text not null,desired boolean not null,
 status text not null default 'pending' check(status in ('pending','confirmed','failed','expired','superseded')),requested_by uuid not null,issued_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '10 seconds',ack_at timestamptz,actual boolean);
create unique index if not exists gw_pending_command on gridwatch.relay_commands(channel) where status='pending';
create index if not exists gw_commands_device on gridwatch.relay_commands(device_id,status,expires_at);
create table if not exists gridwatch.activity_logs(
 id bigint generated always as identity primary key,channel smallint references gridwatch.channels(id),actor_id uuid,event text not null,message text not null,tone text not null default 'normal',details jsonb not null default '{}',created_at timestamptz not null default now());
create index if not exists gw_activity_time on gridwatch.activity_logs(created_at desc,id desc);
do $$ declare t text;begin
 foreach t in array array['devices','channels','sensor_readings','thresholds','settings','alerts','relay_commands','activity_logs'] loop
 execute format('alter table gridwatch.%I enable row level security',t);end loop;end $$;
revoke all on all tables in schema gridwatch from public,anon,authenticated;
revoke all on all sequences in schema gridwatch from public,anon,authenticated;
grant select,insert,update,delete on all tables in schema gridwatch to service_role;
grant usage,select on all sequences in schema gridwatch to service_role;
-- A single transaction lock is deliberate for this four-channel prototype.
create or replace function gridwatch.lock_state() returns void language plpgsql security invoker set search_path='' as $$begin perform pg_advisory_xact_lock(741902);end$$;
create or replace function gridwatch.evaluate_threshold(p_channel smallint,p_metric text,p_value double precision,p_observed timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare t gridwatch.thresholds%rowtype;a gridwatch.alerts%rowtype;wanted text;active text;n integer;
begin
 select * into t from gridwatch.thresholds where channel=p_channel and metric=p_metric and enabled for update;if not found then return;end if;
 if p_value is null then update gridwatch.thresholds set pending_count=0,pending_severity=null where channel=p_channel and metric=p_metric;return;end if;
 select * into a from gridwatch.alerts where channel=p_channel and metric=p_metric and resolved_at is null;active:=coalesce(a.severity,'normal');
 wanted:=case when p_value>=t.critical_value then 'critical' when p_value>=t.warning_value then 'warning' else 'normal' end;
 if active='critical' and p_value>=t.critical_value-t.hysteresis then wanted:='critical';elsif active in('warning','critical') and wanted='normal' and p_value>=t.warning_value-t.hysteresis then wanted:='warning';end if;
 if wanted=active then update gridwatch.thresholds set pending_count=0,pending_severity=null where channel=p_channel and metric=p_metric;update gridwatch.alerts set last_seen_at=p_observed,measured_value=p_value where id=a.id;return;end if;
 n:=case when t.pending_severity=wanted then t.pending_count+1 else 1 end;
 if n>=t.consecutive_samples then
 update gridwatch.alerts set resolved_at=p_observed,resolution='threshold_transition' where id=a.id;
 if wanted<>'normal' then
 insert into gridwatch.alerts(channel,metric,severity,measured_value,threshold_value,opened_at,last_seen_at) values(p_channel,p_metric,wanted,p_value,case when wanted='critical' then t.critical_value else t.warning_value end,p_observed,p_observed);
 insert into gridwatch.activity_logs(channel,event,message,tone) values(nullif(p_channel,0),'threshold_alert',format('%s %s: %s',case when p_channel=0 then 'Total' else 'Kanal '||p_channel end,p_metric,wanted),wanted);end if;
 update gridwatch.thresholds set pending_count=0,pending_severity=null where channel=p_channel and metric=p_metric;
 else update gridwatch.thresholds set pending_count=n,pending_severity=wanted where channel=p_channel and metric=p_metric;end if;
end$$;
create or replace function public.gw_ingest(p_reading jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare d gridwatch.devices%rowtype;c gridwatch.channels%rowtype;old gridwatch.sensor_readings%rowtype;obs timestamptz:=(p_reading->>'gateway_received_at')::timestamptz;ch smallint:=(p_reading->>'channel')::smallint;valid boolean:=(p_reading->>'sensor_ok')::boolean;rid bigint;m text;total double precision;fresh boolean;
begin
 perform gridwatch.lock_state();select * into strict d from gridwatch.devices where id=p_reading->>'device_id';select * into strict c from gridwatch.channels where id=ch;
 if not d.enabled or c.device_id is distinct from d.id then raise exception 'channel ownership' using errcode='GW403';end if;
 if obs>now()+interval '5 seconds' or obs<now()-interval '31 days' then raise exception 'invalid timestamp' using errcode='22023';end if;
 select * into old from gridwatch.sensor_readings where device_id=d.id and channel=ch and boot_id=p_reading->>'boot_id' and sequence=(p_reading->>'sequence')::integer;
 if found then if old.payload<>(p_reading-'gateway_received_at') then raise exception 'sample conflict' using errcode='GW409';end if;return jsonb_build_object('duplicate',true,'reading_id',old.id::text);end if;
 insert into gridwatch.sensor_readings(device_id,channel,boot_id,sequence,observed_at,sensor_ok,voltage_v,current_a,power_w,temperature_c,relay_on,payload)
 values(d.id,ch,p_reading->>'boot_id',(p_reading->>'sequence')::integer,obs,valid,(p_reading->>'voltage_v')::double precision,(p_reading->>'current_a')::double precision,(p_reading->>'power_w')::double precision,(p_reading->>'temperature_c')::double precision,(p_reading->>'relay_on')::boolean,p_reading-'gateway_received_at') returning id into rid;
 if c.last_seen is not null and obs<=c.last_seen then return jsonb_build_object('duplicate',false,'reading_id',rid::text,'historical',true);end if;
 update gridwatch.channels set last_seen=obs,latest=p_reading where id=ch;
 if c.relay_observed_at is null or obs>c.relay_observed_at then update gridwatch.channels set relay_on=(p_reading->>'relay_on')::boolean,relay_observed_at=obs where id=ch;end if;
 if d.last_seen is null or obs>=d.last_seen then
 if d.boot_id is distinct from p_reading->>'boot_id' then update gridwatch.relay_commands set status='superseded' where device_id=d.id and status='pending';end if;
 update gridwatch.devices set last_seen=obs,last_received_at=now(),boot_id=p_reading->>'boot_id',rssi=(p_reading->>'rssi')::integer,uptime_s=(p_reading->>'uptime_s')::bigint where id=d.id;end if;
 fresh:=obs>=now()-interval '15 seconds';
 if not fresh or c.last_seen is null or obs-c.last_seen>interval '10 seconds' then update gridwatch.thresholds set pending_count=0,pending_severity=null where channel in(ch,0);end if;
 if not fresh then return jsonb_build_object('duplicate',false,'reading_id',rid::text,'historical',true);end if;
 if not valid then insert into gridwatch.alerts(channel,metric,severity,opened_at,last_seen_at) values(ch,'sensor','warning',obs,obs) on conflict(channel,metric) where resolved_at is null do update set last_seen_at=excluded.last_seen_at;
 else update gridwatch.alerts set resolved_at=obs,resolution='sensor_recovered' where channel=ch and metric='sensor' and resolved_at is null;end if;
 foreach m in array array['power_w','current_a','voltage_v','temperature_c'] loop perform gridwatch.evaluate_threshold(ch,m,case when valid then(p_reading->>m)::double precision else null end,obs);end loop;
 select case when count(*)=4 and bool_and(last_seen>=now()-interval '5 seconds' and coalesce((latest->>'sensor_ok')::boolean,false)) then sum((latest->>'power_w')::double precision) else null end into total from gridwatch.channels;
 perform gridwatch.evaluate_threshold(0::smallint,'power_w',total,obs);
 return jsonb_build_object('duplicate',false,'reading_id',rid::text,'historical',false);
end$$;
create or replace function public.gw_health() returns jsonb language sql stable security invoker set search_path='' as $$select jsonb_build_object('schema_version',1,'channels',(select count(*) from gridwatch.channels));$$;
create or replace function public.gw_settings() returns jsonb language sql stable security invoker set search_path='' as $$select jsonb_build_object('settings',value,'updated_at',updated_at) from gridwatch.settings where id;$$;
create or replace function public.gw_devices() returns jsonb language sql stable security invoker set search_path='' as $$select jsonb_build_object('devices',coalesce(jsonb_agg(to_jsonb(d)||jsonb_build_object('online',coalesce(d.last_seen>=now()-interval '15 seconds',false)) order by id),'[]'::jsonb)) from gridwatch.devices d where enabled;$$;
create or replace function public.gw_snapshot(p_limit integer default 240) returns jsonb language sql stable security invoker set search_path='' as $$
with recent as(select * from gridwatch.sensor_readings order by observed_at desc,id desc limit greatest(1,least(p_limit,1000))),commands as(select distinct on(channel)* from gridwatch.relay_commands order by channel,issued_at desc,id desc)
select jsonb_build_object('server_time',now(),'status',jsonb_build_object('online',(select coalesce(bool_or(last_seen>=now()-interval '15 seconds'),false) from gridwatch.devices where enabled),'last_seen',(select max(last_seen) from gridwatch.devices where enabled),'rssi',(select rssi from gridwatch.devices where id='NODE-01'),'uptime_s',(select uptime_s from gridwatch.devices where id='NODE-01'),'led_on',false),
'perintah',(select jsonb_object_agg('relay'||id,relay_on) from gridwatch.channels),
'channels',(select jsonb_agg(to_jsonb(c)||jsonb_build_object('online',coalesce(c.last_seen>=now()-interval '15 seconds',false),'command',case when r.id is null then null else to_jsonb(r)||jsonb_build_object('status',case when r.status='pending' and r.expires_at<now() then 'expired' else r.status end) end) order by c.id) from gridwatch.channels c left join commands r on r.channel=c.id),
'devices',public.gw_devices()->'devices','capabilities',jsonb_build_object('relay_control',true,'temperature',true,'channel_count',4),'data',(select coalesce(jsonb_agg(jsonb_build_object('created_at',observed_at,'received_at',received_at,'device_id',device_id,'channel',channel,'voltage_v',voltage_v,'current_a',current_a,'power_w',power_w,'temperature_c',temperature_c,'sensor_ok',sensor_ok) order by observed_at,id),'[]'::jsonb) from recent));$$;
create or replace function public.gw_command(p_channel smallint,p_desired boolean,p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c gridwatch.channels%rowtype;d gridwatch.devices%rowtype;cmd gridwatch.relay_commands%rowtype;
begin perform gridwatch.lock_state();select * into strict c from gridwatch.channels where id=p_channel;select * into d from gridwatch.devices where id=c.device_id;
if d.id is null or not d.enabled or d.last_seen is null or d.last_seen<now()-interval '15 seconds' or c.last_seen is null or c.last_seen<now()-interval '15 seconds' or d.boot_id is null then raise exception 'offline/unconfigured' using errcode='GW408';end if;
update gridwatch.relay_commands set status=case when expires_at<now() then 'expired' else 'superseded' end where channel=p_channel and status='pending';
insert into gridwatch.relay_commands(channel,device_id,boot_id,desired,requested_by) values(p_channel,d.id,d.boot_id,p_desired,p_actor) returning * into cmd;
insert into gridwatch.activity_logs(channel,actor_id,event,message,details) values(p_channel,p_actor,'relay_requested',format('Perintah relay kanal %s dikirim',p_channel),jsonb_build_object('command_id',cmd.id));
return jsonb_build_object('ok',true,'command',to_jsonb(cmd),'perintah',(select jsonb_object_agg('relay'||id,relay_on) from gridwatch.channels));end$$;
create or replace function public.gw_poll_commands(p_device_id text,p_boot_id text) returns jsonb language plpgsql security invoker set search_path='' as $$
begin perform gridwatch.lock_state();update gridwatch.relay_commands set status='expired' where device_id=p_device_id and status='pending' and expires_at<now();
return jsonb_build_object('server_time',now(),'commands',coalesce((select jsonb_agg(to_jsonb(r) order by issued_at) from gridwatch.relay_commands r where device_id=p_device_id and boot_id=p_boot_id and status='pending' and expires_at>=now() and exists(select 1 from gridwatch.devices d where d.id=p_device_id and d.enabled and d.boot_id=p_boot_id and d.last_seen>=now()-interval '15 seconds')),'[]'::jsonb));end$$;
create or replace function public.gw_ack(p_ack jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c gridwatch.relay_commands%rowtype;state boolean:=(p_ack->>'relay_on')::boolean;success boolean:=(p_ack->>'success')::boolean;
begin perform gridwatch.lock_state();select * into c from gridwatch.relay_commands where id=(p_ack->>'command_id')::uuid;
if not found then raise exception 'unknown command' using errcode='GW404';end if;
if c.device_id<>p_ack->>'device_id' or c.boot_id<>p_ack->>'boot_id' then raise exception 'ownership' using errcode='GW403';end if;
if c.status in('confirmed','failed') then
if c.actual is distinct from state or((c.status='confirmed') is distinct from(success and state=c.desired)) then raise exception 'conflicting ACK' using errcode='GW409';end if;
return jsonb_build_object('ok',true,'duplicate',true,'status',c.status);end if;
if c.status<>'pending' or c.expires_at<now() or not exists(select 1 from gridwatch.devices d where d.id=c.device_id and d.boot_id=c.boot_id and d.enabled) then raise exception 'stale command' using errcode='GW408';end if;
update gridwatch.relay_commands set status=case when success and state=desired then 'confirmed' else 'failed' end,actual=state,ack_at=now() where id=c.id returning * into c;
update gridwatch.channels set relay_on=state,relay_observed_at=now() where id=c.channel;
insert into gridwatch.activity_logs(channel,event,message,tone,details) values(c.channel,'relay_'||c.status,format('Relay kanal %s: %s',c.channel,c.status),case when c.status='failed' then 'warning' else 'normal' end,jsonb_build_object('command_id',c.id));
return jsonb_build_object('ok',true,'duplicate',false,'status',c.status);end$$;
create or replace function public.gw_thresholds() returns jsonb language sql stable security invoker set search_path='' as $$select jsonb_build_object('thresholds',coalesce(jsonb_agg(to_jsonb(t)-'pending_count'-'pending_severity' order by channel,metric),'[]'::jsonb)) from gridwatch.thresholds t;$$;
create or replace function public.gw_set_threshold(p_threshold jsonb,p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare ch smallint:=(p_threshold->>'channel')::smallint;m text:=p_threshold->>'metric';
begin perform gridwatch.lock_state();update gridwatch.thresholds set enabled=(p_threshold->>'enabled')::boolean,warning_value=(p_threshold->>'warning_value')::double precision,critical_value=(p_threshold->>'critical_value')::double precision,hysteresis=(p_threshold->>'hysteresis')::double precision,consecutive_samples=(p_threshold->>'consecutive_samples')::integer,pending_count=0,pending_severity=null,updated_at=now() where channel=ch and metric=m;
if not found then raise exception 'unknown threshold' using errcode='GW404';end if;
update gridwatch.alerts set resolved_at=now(),resolution='configuration_changed' where channel=ch and metric=m and resolved_at is null;
if m='power_w' then update gridwatch.settings set value=jsonb_set(value,array['channelThresholds',ch::text],p_threshold->'warning_value'),updated_at=now() where id;end if;
insert into gridwatch.activity_logs(channel,actor_id,event,message,details) values(ch,p_actor,'threshold_updated','Batas sensor diperbarui',p_threshold);return jsonb_build_object('ok',true,'threshold',p_threshold);end$$;
create or replace function public.gw_set_settings(p_settings jsonb,p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare ch smallint;v double precision;
begin perform gridwatch.lock_state();update gridwatch.settings set value=p_settings,updated_at=now() where id;
for ch in 1..4 loop update gridwatch.channels set name=p_settings->'channelNames'->>ch::text where id=ch;v:=(p_settings->'channelThresholds'->>ch::text)::double precision;
update gridwatch.thresholds set enabled=v>0,warning_value=v,critical_value=case when v>0 then v*1.15 else 0.01 end,hysteresis=v*0.03,pending_count=0,pending_severity=null,updated_at=now() where channel=ch and metric='power_w';end loop;
v:=(p_settings->>'totalThresholdW')::double precision;update gridwatch.thresholds set enabled=v>0,warning_value=v,critical_value=case when v>0 then v*1.15 else 0.01 end,hysteresis=v*0.03,pending_count=0,pending_severity=null,updated_at=now() where channel=0 and metric='power_w';
update gridwatch.alerts set resolved_at=now(),resolution='configuration_changed' where metric='power_w' and resolved_at is null;
insert into gridwatch.activity_logs(actor_id,event,message,details) values(p_actor,'settings_updated','Pengaturan bersama diperbarui',p_settings);return public.gw_settings();end$$;
create or replace function public.gw_activities(p_limit integer default 100) returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object('activities',coalesce(jsonb_agg(jsonb_build_object('id',id::text,'channelId',channel,'message',message,'tone',tone,'occurredAt',created_at) order by created_at desc,id desc),'[]'::jsonb)) from(select * from gridwatch.activity_logs order by created_at desc,id desc limit greatest(1,least(p_limit,500)))a;$$;
create or replace function public.gw_alerts(p_state text default 'all',p_device_id text default null,p_limit integer default 100,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object('alerts',coalesce(jsonb_agg(jsonb_build_object('id',a.id::text,'channelId',nullif(a.channel,0),'severity',a.severity,'metric',a.metric,'title',case when a.channel=0 then 'Total daya melewati batas' when a.metric='sensor' then 'Sensor tidak tersedia' else 'Kanal '||a.channel||' melewati batas' end,'description',a.metric||' - '||a.severity,'measuredW',a.measured_value,'thresholdW',a.threshold_value,'measuredValue',a.measured_value,'thresholdValue',a.threshold_value,'occurredAt',a.opened_at,'lastSeenAt',a.last_seen_at,'resolved',a.resolved_at is not null or a.acknowledged_at is not null,'physicallyResolved',a.resolved_at is not null,'acknowledged',a.acknowledged_at is not null) order by opened_at desc,id desc),'[]'::jsonb))
from(select a.* from gridwatch.alerts a left join gridwatch.channels c on c.id=a.channel where a.hidden_at is null and(p_device_id is null or c.device_id=p_device_id) and(p_state='all' or(p_state='active' and a.resolved_at is null and a.acknowledged_at is null) or(p_state='resolved' and(a.resolved_at is not null or a.acknowledged_at is not null))) order by a.opened_at desc,a.id desc limit greatest(1,least(p_limit,500)) offset greatest(0,p_offset))a;$$;
create or replace function public.gw_alert_action(p_action text,p_id text,p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
begin perform gridwatch.lock_state();if p_action='acknowledge' then update gridwatch.alerts set acknowledged_at=coalesce(acknowledged_at,now()),acknowledged_by=coalesce(acknowledged_by,p_actor) where id=p_id::bigint;if not found then raise exception 'unknown alert' using errcode='GW404';end if;
elsif p_action='hide_resolved' then update gridwatch.alerts set hidden_at=now() where hidden_at is null and(resolved_at is not null or acknowledged_at is not null);else raise exception 'invalid action';end if;
insert into gridwatch.activity_logs(actor_id,event,message,details) values(p_actor,'alert_'||p_action,'Daftar peringatan diperbarui',jsonb_build_object('id',p_id));return jsonb_build_object('ok',true);end$$;
-- Exact trapezoidal integration across bucket boundaries. Missing/invalid intervals are NOT zero energy.
create or replace function public.gw_history(p_range text default 'today',p_device_id text default null) returns jsonb language sql stable security invoker set search_path='' as $$
with bounds as(
select(date_trunc('day',now() at time zone 'Asia/Jakarta')-case p_range when '7d' then interval '6 days' when '30d' then interval '29 days' when 'yesterday' then interval '1 day' else interval '0 days' end) at time zone 'Asia/Jakarta' as start_at,case when p_range='yesterday' then date_trunc('day',now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta' else now() end as end_at,case when p_range in('today','yesterday') then interval '1 hour' else interval '1 day' end as step
),ordered as(
select r.channel,r.observed_at as t1,r.power_w as p1,r.sensor_ok as ok1,lag(r.observed_at) over w as t0,lag(r.power_w) over w as p0,lag(r.sensor_ok) over w as ok0 from gridwatch.sensor_readings r cross join bounds b where r.observed_at>=b.start_at-interval '10 seconds' and r.observed_at<=b.end_at and(p_device_id is null or r.device_id=p_device_id) window w as(partition by r.channel order by r.observed_at,r.id)
),intervals as(select *,extract(epoch from(t1-t0)) as seconds from ordered where ok0 and ok1 and p0 is not null and p1 is not null and t1>t0 and t1-t0<=interval '10 seconds'),
buckets as(select s as bucket_start,least(s+b.step,b.end_at) as bucket_end,b.* from bounds b cross join lateral generate_series(b.start_at,b.end_at,b.step)s),
segments as(select i.channel,b.bucket_start,extract(epoch from(least(i.t1,b.bucket_end)-greatest(i.t0,b.bucket_start))) as covered_seconds,(i.p0+(i.p1-i.p0)*extract(epoch from(greatest(i.t0,b.bucket_start)-i.t0))/i.seconds) as power_start,(i.p0+(i.p1-i.p0)*extract(epoch from(least(i.t1,b.bucket_end)-i.t0))/i.seconds) as power_end from intervals i join buckets b on i.t1>b.bucket_start and i.t0<b.bucket_end),
aggregated as(select channel,bucket_start,sum(covered_seconds) as covered_seconds,sum((power_start+power_end)/2*covered_seconds)/3600000 as energy_kwh from segments group by channel,bucket_start),
counts as(select r.channel,b.bucket_start,count(*) as samples,count(*) filter(where r.sensor_ok) as valid_samples from buckets b join gridwatch.sensor_readings r on r.observed_at>=b.bucket_start and r.observed_at<b.bucket_end where p_device_id is null or r.device_id=p_device_id group by r.channel,b.bucket_start),
points as(select c.id as channel,b.bucket_start,b.bucket_end,a.energy_kwh,case when a.covered_seconds>0 then a.energy_kwh*3600000/a.covered_seconds else null end as average_power_w,coalesce(a.covered_seconds,0) as covered_seconds,coalesce(n.samples,0) as samples,coalesce(n.valid_samples,0) as valid_samples from gridwatch.channels c cross join buckets b left join aggregated a on a.channel=c.id and a.bucket_start=b.bucket_start left join counts n on n.channel=c.id and n.bucket_start=b.bucket_start where b.bucket_end>b.bucket_start and(p_device_id is null or c.device_id=p_device_id))
select jsonb_build_object('range',p_range,'timezone','Asia/Jakarta','start_at',b.start_at,'end_at',b.end_at,'max_integration_gap_s',10,'energy_kwh',(select sum(energy_kwh) from points),'points',coalesce((select jsonb_agg(to_jsonb(p) order by bucket_start,channel) from points p),'[]'::jsonb)) from bounds b;$$;
-- Explicit ACL, including helper functions: never SECURITY DEFINER.
do $$declare r record;begin for r in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where(n.nspname='public' and p.proname like 'gw_%') or n.nspname='gridwatch' loop
execute format('revoke all on function %s from public,anon,authenticated',r.signature);execute format('grant execute on function %s to service_role',r.signature);end loop;end$$;
notify pgrst,'reload schema';
commit;
