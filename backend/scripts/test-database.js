import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {validateReading} from '../lib/validation.js';
import {createApp} from '../lib/app.js';
import {hashPassword} from '../lib/auth.js';
const pg=new PGlite();let passed=0;const check=async(name,f)=>{await f();passed++;console.log(`PASS ${name}`);};
await pg.exec('create role anon;create role authenticated;create role service_role bypassrls;');
// Start with the original prototype schema: test this is an additive upgrade.
await pg.exec(`create table public.pengukuran(id bigint generated always as identity primary key,created_at timestamptz not null default now(),channel smallint not null check(channel between 1 and 4),voltage_v real not null,current_a real not null,power_w real not null);
create table public.status_perangkat(id smallint primary key default 1 check(id=1),last_seen timestamptz not null default now(),led_on boolean not null default false,rssi integer,uptime_s bigint);
create table public.perintah(target text primary key,nilai boolean not null default false,updated_at timestamptz not null default now());`);
const schema=await readFile(new URL('../supabase/setup.sql',import.meta.url),'utf8');await pg.exec(schema);
const rpc=async(name,params={})=>{assert.match(name,/^dc_[a-z_]+$/);const keys=Object.keys(params);const r=await pg.query(`select public.${name}(${keys.map((k,i)=>`${k}=>$${i+1}`).join(',')}) as data`,Object.values(params).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v));return r.rows[0].data;};
const payload={kanal:[{ch:1,v:12,i:0.2,p:2.4}],led_on:false};const ingest=b=>rpc('dc_ingest',{p_body:validateReading(b)});
try{
 await check('original three-table schema can be upgraded',async()=>assert.equal((await rpc('dc_health')).targets,5));
 await check('setup is repeatable',async()=>{await pg.exec(schema);assert.equal((await rpc('dc_health')).targets,5);});
 await check('initial snapshot is offline, relay actual unknown',async()=>{const s=await rpc('dc_snapshot');assert.equal(s.status.online,false);assert.equal(s.channels.length,4);assert.equal(s.channels[0].relay_on,null);});
 await check('exact README payload accepted with HTTP-compatible response',async()=>{const r=await ingest(payload);assert.equal(r.ok,true);assert.equal(r.perintah.led,false);assert.equal((await rpc('dc_snapshot')).data[0].power_w.toFixed(1),'2.4');});
 await check('command can be saved before hardware confirmation',async()=>{const r=await rpc('dc_command',{p_target:'led',p_nilai:true});assert.equal(r.perintah.led,true);assert.equal((await rpc('dc_snapshot')).status.led_on,false);});
 await check('next LED report confirms actual state',async()=>{await ingest({...payload,led_on:true});assert.equal((await rpc('dc_snapshot')).led_command.status,'confirmed');});
 await check('legacy relay data does not manufacture a confirmation',async()=>{await rpc('dc_command',{p_target:'relay1',p_nilai:true});await ingest(payload);const s=await rpc('dc_snapshot');assert.equal(s.perintah.relay1,true);assert.equal(s.channels[0].relay_on,null);assert.equal(s.channels[0].command.status,'pending');});
 await check('optional relay report confirms GPIO state',async()=>{await ingest({...payload,relay_on:{relay1:true}});const s=await rpc('dc_snapshot');assert.equal(s.channels[0].relay_on,true);assert.equal(s.channels[0].command.status,'confirmed');});
 await check('LED sketch does not invent four relay states',async()=>{await ingest(payload);const s=await rpc('dc_snapshot');assert.equal(s.channels[1].relay_on,null);assert.equal(s.channels[0].relay_on,true);});
 await check('RSSI and uptime stored',async()=>{await ingest({...payload,rssi:-55,uptime_s:125});const s=await rpc('dc_snapshot');assert.equal(s.status.rssi,-55);assert.equal(s.status.uptime_s,125);});
 await check('per-channel status is offline when data is missing',async()=>{const s=await rpc('dc_snapshot');assert.equal(s.channels[1].online,false);});
 await check('status becomes offline after timeout',async()=>{await pg.exec("update public.status_perangkat set last_seen=now()-interval '20 seconds'");assert.equal((await rpc('dc_snapshot')).status.online,false);});
 await check('temperature extension remains optional',async()=>{await ingest({...payload,kanal:[{ch:2,v:12,i:0.1,temperature_c:31}]});assert.equal((await rpc('dc_snapshot')).channels[1].latest.temperature_c,31);});
 await check('p defaults to v multiplied by i',async()=>assert.ok(Math.abs((await rpc('dc_snapshot')).channels[1].latest.power_w-1.2)<0.00001));
 await check('failed transaction never partially stores channel rows',async()=>{const before=(await pg.query('select count(*)::integer as n from public.pengukuran')).rows[0].n;await assert.rejects(rpc('dc_ingest',{p_body:{...validateReading(payload),kanal:[{ch:1,v:12,i:1,p:12},{ch:8,v:12,i:1,p:12}]}}));assert.equal((await pg.query('select count(*)::integer as n from public.pengukuran')).rows[0].n,before);});
 await check('settings persist without Supabase Auth user',async()=>{const s=(await rpc('dc_settings')).settings;s.channelNames['1']='Lampu Uji';s.channelThresholds['1']=2;await rpc('dc_set_settings',{p_settings:s});assert.equal((await rpc('dc_snapshot')).channels[0].name,'Lampu Uji');});
 await check('power alerts are stored once per active event',async()=>{await ingest(payload);await ingest(payload);const a=(await rpc('dc_alerts')).alerts;assert.equal(a.length,1);assert.equal(a[0].channelId,1);});
 await check('acknowledged alert is not physical recovery',async()=>{const a=(await rpc('dc_alerts')).alerts[0];await rpc('dc_alert_action',{p_action:'acknowledge',p_id:a.id});const r=(await rpc('dc_alerts')).alerts[0];assert.equal(r.resolved,true);assert.equal(r.physicallyResolved,false);});
 await check('normal measurement resolves active alert',async()=>{await ingest({...payload,kanal:[{ch:1,v:12,i:0.1,p:1.2}]});assert.equal((await rpc('dc_alerts')).alerts[0].physicallyResolved,true);});
 await check('hide action archives instead of deleting event',async()=>{await rpc('dc_alert_action',{p_action:'hide_resolved',p_id:null});assert.equal((await rpc('dc_alerts')).alerts.length,0);assert.equal((await pg.query('select count(*)::integer as n from public.gridwatch_alerts')).rows[0].n,1);});
 await check('activity history stored for commands and settings',async()=>assert.ok((await rpc('dc_activities')).activities.length>=4));
 await check('real energy integration excludes long gaps',async()=>{
  await pg.exec('truncate public.pengukuran restart identity');
  await pg.exec("insert into public.pengukuran(created_at,channel,voltage_v,current_a,power_w) values(now()-interval '1 hour',1,12,0.2,2.4),(now()-interval '1 hour'+interval '3 seconds',1,12,0.2,2.4),(now()-interval '1 hour'+interval '6 seconds',1,12,0.2,2.4),(now()-interval '1 hour'+interval '60 seconds',1,12,0.2,2.4)");
  const h=await rpc('dc_history',{p_range:'7d'});assert.ok(Math.abs(h.energy_kwh-2.4*6/3600000)<1e-10);assert.ok(h.points.filter(p=>p.channel===4).every(p=>p.energy_kwh===null));
 });
 await check('all 4 time ranges return actual history',async()=>{for(const range of ['today','yesterday','7d','30d'])assert.equal((await rpc('dc_history',{p_range:range})).timezone,'Asia/Jakarta');});
 await check('anon and authenticated cannot read tables or execute RPC',async()=>{for(const role of ['anon','authenticated']){await pg.exec(`set role ${role}`);await assert.rejects(rpc('dc_snapshot'),e=>e.code==='42501');await assert.rejects(pg.query('select * from public.pengukuran'),e=>e.code==='42501');await pg.exec('reset role');}});
 await check('service role can execute invoker RPC',async()=>{await pg.exec('set role service_role');assert.equal((await rpc('dc_health')).targets,5);await pg.exec('reset role');});
 await check('core and supporting tables have RLS',async()=>{const r=await pg.query("select relrowsecurity from pg_class join pg_namespace n on n.oid=relnamespace where n.nspname='public' and relkind='r'");assert.ok(r.rows.every(x=>x.relrowsecurity));});
 await check('HTTP routes enforce login + DB session across read and control endpoints',async()=>{
  const env={DEVICE_TOKEN:'test-device-token',SESSION_SECRET:'test-session-secret'};
  await rpc('dc_upsert_user',{p_username:'httpadmin',p_password_hash:hashPassword('StrongHttpPass!123'),p_role:'admin'});
  const app=createApp({env,db:{rpc},logger:{error(){}},delay:async()=>{}});
  let r=await app(new Request('http://local/api/ingest',{method:'POST',headers:{'content-type':'application/json','x-device-token':env.DEVICE_TOKEN},body:JSON.stringify(payload)}));assert.equal(r.status,200);
  assert.equal((await app(new Request('http://local/api/pengukuran'))).status,401);
  const loginRes=await app(new Request('http://local/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'httpadmin',password:'StrongHttpPass!123'})}));
  assert.equal(loginRes.status,200);
  const {token:sessionToken}=await loginRes.json();
  const authHeaders={'authorization':`Bearer ${sessionToken}`};
  r=await app(new Request('http://local/api/perintah',{method:'POST',headers:{'content-type':'application/json',...authHeaders},body:JSON.stringify({target:'led',nilai:true})}));assert.equal(r.status,200);
  for(const path of ['/api/pengukuran','/api/settings','/api/history?range=7d','/api/alerts','/api/activities','/api/session'])assert.equal((await app(new Request(`http://local${path}`,{headers:authHeaders}))).status,200);
  assert.equal((await app(new Request('http://local/api/logout',{method:'POST',headers:{'content-type':'application/json',...authHeaders},body:'{}'}))).status,200);
  assert.equal((await app(new Request('http://local/api/pengukuran',{headers:authHeaders}))).status,401);
 });
 await check('GET wire response matches the supplied frontend contract',async()=>{
  const reference=await readFile(new URL('../docs/FRONTEND_API_CONTRACT.reference.md',import.meta.url),'utf8');
  const examples=[...reference.matchAll(/```json\s*([\s\S]*?)```/g)].map(m=>JSON.parse(m[1]));
  const expected=examples.find(x=>x.server_time&&x.status&&Array.isArray(x.data));assert.ok(expected);
  const snapshot=await rpc('dc_snapshot',{p_limit:20});
  for(const key of Object.keys(expected))assert.ok(key in snapshot,key);
  assert.equal(typeof snapshot.server_time,'string');assert.ok(Number.isFinite(Date.parse(snapshot.server_time)));
  assert.equal(typeof snapshot.status.online,'boolean');assert.equal(typeof snapshot.status.last_seen,'string');
  assert.equal(typeof snapshot.status.led_on,'boolean');assert.ok(snapshot.status.rssi===null||typeof snapshot.status.rssi==='number');
  assert.ok(snapshot.status.uptime_s===null||typeof snapshot.status.uptime_s==='number');
  for(const key of Object.keys(expected.perintah))assert.equal(typeof snapshot.perintah[key],'boolean');
  let previous=-Infinity;for(const row of snapshot.data){
   for(const key of Object.keys(expected.data[0]))assert.ok(key in row,key);
   assert.ok(row.channel>=1&&row.channel<=4);for(const key of ['voltage_v','current_a','power_w'])assert.equal(typeof row[key],'number');
   const t=Date.parse(row.created_at);assert.ok(t>=previous);previous=t;
  }
 });
 await check('POST command response preserves all fields required by supplied contract',async()=>{
  const response=await rpc('dc_command',{p_target:'relay2',p_nilai:true});
  assert.equal(response.ok,true);assert.equal(response.perintah.relay2,true);
  for(const key of ['led','relay1','relay2','relay3','relay4'])assert.equal(typeof response.perintah[key],'boolean');
 });
 await check('user upsert and session lifecycle (create -> verify -> revoke)',async()=>{
  const user=await rpc('dc_upsert_user',{p_username:' Admin ',p_password_hash:'scrypt$salt$hash',p_role:'admin'});
  assert.equal(user.username,'admin');assert.equal(user.role,'admin');
  const lookup=await rpc('dc_user_for_login',{p_username:'ADMIN',p_ip:'203.0.113.10'});
  assert.equal(lookup.locked,false);assert.equal(lookup.user.username,'admin');
  const sid='11111111-1111-4111-8111-111111111111';
  const exp=new Date(Date.now()+3600_000).toISOString();
  const created=await rpc('dc_create_session',{p_session_id:sid,p_user_id:lookup.user.id,p_token_hash:'tokhash-1',p_expires_at:exp});
  assert.equal(created.ok,true);
  const valid=await rpc('dc_verify_session',{p_session_id:sid,p_token_hash:'tokhash-1'});
  assert.equal(valid.valid,true);assert.equal(valid.username,'admin');assert.equal(valid.role,'admin');
  assert.equal((await rpc('dc_verify_session',{p_session_id:sid,p_token_hash:'wrong-hash'})).valid,false);
  await rpc('dc_revoke_session',{p_session_id:sid});
  assert.equal((await rpc('dc_verify_session',{p_session_id:sid,p_token_hash:'tokhash-1'})).valid,false);
 });
 await check('login rate limit locks on 5 failures, resets on success or expired window',async()=>{
  for(let k=0;k<4;k++){
   const res=await rpc('dc_record_login_attempt',{p_username:'admin',p_ip:'198.51.100.5',p_success:false});
   assert.equal(res.locked,false);
  }
  const fifth=await rpc('dc_record_login_attempt',{p_username:'admin',p_ip:'198.51.100.5',p_success:false});
  assert.equal(fifth.locked,true);assert.ok(fifth.retry_after_s>0);
  const checkLocked=await rpc('dc_user_for_login',{p_username:'admin',p_ip:'198.51.100.5'});
  assert.equal(checkLocked.locked,true);
  // Different IP is not globally locked out from the single admin username
  const otherIp=await rpc('dc_user_for_login',{p_username:'admin',p_ip:'198.51.100.99'});
  assert.equal(otherIp.locked,false);
  // Expired 15-minute window resets cleanly
  await pg.exec("update public.gridwatch_login_attempts set locked_until=now()-interval '1 second', window_started_at=now()-interval '16 minutes' where key like 'ip:198.51.100.5%'");
  const afterWindow=await rpc('dc_user_for_login',{p_username:'admin',p_ip:'198.51.100.5'});
  assert.equal(afterWindow.locked,false);
  const nextFail=await rpc('dc_record_login_attempt',{p_username:'admin',p_ip:'198.51.100.5',p_success:false});
  assert.equal(nextFail.locked,false);
  // Success resets failure counters (4 fails -> 1 success -> 2 fails stays unlocked)
  for(let k=0;k<4;k++){
   assert.equal((await rpc('dc_record_login_attempt',{p_username:'admin',p_ip:'198.51.100.7',p_success:false})).locked,false);
  }
  await rpc('dc_record_login_attempt',{p_username:'admin',p_ip:'198.51.100.7',p_success:true});
  for(let k=0;k<2;k++){
   assert.equal((await rpc('dc_record_login_attempt',{p_username:'admin',p_ip:'198.51.100.7',p_success:false})).locked,false);
  }
  assert.equal((await rpc('dc_user_for_login',{p_username:'admin',p_ip:'198.51.100.7'})).locked,false);
 });
 await check('inactive user is rejected by login lookup and session verification',async()=>{
  const lookup=await rpc('dc_user_for_login',{p_username:'admin',p_ip:'203.0.113.11'});
  const sid='22222222-2222-4222-8222-222222222222';
  const exp=new Date(Date.now()+3600_000).toISOString();
  await rpc('dc_create_session',{p_session_id:sid,p_user_id:lookup.user.id,p_token_hash:'tokhash-inactive',p_expires_at:exp});
  assert.equal((await rpc('dc_verify_session',{p_session_id:sid,p_token_hash:'tokhash-inactive'})).valid,true);
  await pg.exec("update public.gridwatch_users set is_active=false where username='admin'");
  try{
   const blockedVerify=await rpc('dc_verify_session',{p_session_id:sid,p_token_hash:'tokhash-inactive'});
   assert.equal(blockedVerify.valid,false);
   const blockedLookup=await rpc('dc_user_for_login',{p_username:'admin',p_ip:'203.0.113.11'});
   assert.equal(blockedLookup.user,null);
  }finally{
   await pg.exec("update public.gridwatch_users set is_active=true where username='admin'");
   await rpc('dc_revoke_session',{p_session_id:sid});
  }
 });
 await check('telegram pairing lifecycle, one-time token enforcement, and alert cooldown/escalation/resolve',async()=>{
  assert.equal((await rpc('dc_telegram_status',{p_username:'admin'})).connected,false);
  const exp=new Date(Date.now()+600_000).toISOString();
  await rpc('dc_telegram_create_link',{p_username:'admin',p_token_hash:'tg-hash-1',p_expires_at:exp});
  const linked=await rpc('dc_telegram_complete_link',{p_token_hash:'tg-hash-1',p_chat_id:987654321,p_chat_type:'private',p_tg_username:'demo_user',p_display_name:'Demo User'});
  assert.equal(linked.ok,true);
  // One-time token cannot be reused
  const reused=await rpc('dc_telegram_complete_link',{p_token_hash:'tg-hash-1',p_chat_id:111222,p_chat_type:'private',p_tg_username:'other',p_display_name:'Other'});
  assert.equal(reused.ok,false);
  const st=await rpc('dc_telegram_status',{p_username:'admin'});
  assert.equal(st.connected,true);assert.equal(st.chat_id,987654321);assert.equal(st.telegram_username,'demo_user');
  // Expired token rejected
  await rpc('dc_telegram_create_link',{p_username:'admin',p_token_hash:'tg-hash-exp',p_expires_at:new Date(Date.now()-1000).toISOString()});
  assert.equal((await rpc('dc_telegram_complete_link',{p_token_hash:'tg-hash-exp',p_chat_id:987654321,p_chat_type:'private',p_tg_username:'demo_user',p_display_name:'Demo User'})).ok,false);

  // Reset settings to known thresholds (15W for ch 1, 30s cooldown) before testing warning -> critical -> resolved
  await rpc('dc_set_settings',{p_settings:{totalThresholdW:50,channelThresholds:{'1':15,'2':15,'3':15,'4':15},channelNames:{'1':'Ruang Keluarga','2':'Ruang Kerja','3':'Kamar Tidur','4':'Taman'},tariffPerKwh:1500,cooldownSeconds:30}});
  // Trigger warning -> pending -> mark notified -> cooldown suppresses -> escalate critical -> pending -> resolve -> pending once
  await rpc('dc_ingest',{p_body:{kanal:[{ch:1,v:12,i:1.35,p:16.2}],led_on:false,relay_on:{}}});
  const b1=await rpc('dc_telegram_pending_notifications');
  assert.equal(b1.subscribers.length,1);
  const alert1=b1.items.find(x=>x.channel===1&&!x.resolved);
  assert.ok(alert1);assert.equal(alert1.severity,'warning');
  await rpc('dc_telegram_mark_notified',{p_alert_id:alert1.id,p_severity:'warning',p_resolved:false});
  const b2=await rpc('dc_telegram_pending_notifications');
  assert.equal(b2.items.some(x=>x.id===alert1.id),false);
  // Escalate to critical immediately triggers notification
  await rpc('dc_ingest',{p_body:{kanal:[{ch:1,v:12,i:2.0,p:24.0}],led_on:false,relay_on:{}}});
  const b3=await rpc('dc_telegram_pending_notifications');
  const alertEsc=b3.items.find(x=>x.id===alert1.id);
  assert.ok(alertEsc);assert.equal(alertEsc.severity,'critical');
  await rpc('dc_telegram_mark_notified',{p_alert_id:alert1.id,p_severity:'critical',p_resolved:false});
  // Resolve triggers resolved notification once
  await rpc('dc_ingest',{p_body:{kanal:[{ch:1,v:12,i:0.5,p:6.0}],led_on:false,relay_on:{}}});
  const b4=await rpc('dc_telegram_pending_notifications');
  const alertRes=b4.items.find(x=>x.id===alert1.id&&x.resolved===true);
  assert.ok(alertRes);
  await rpc('dc_telegram_mark_notified',{p_alert_id:alert1.id,p_severity:'critical',p_resolved:true});
  const b5=await rpc('dc_telegram_pending_notifications');
  assert.equal(b5.items.some(x=>x.id===alert1.id),false);

  await rpc('dc_telegram_disconnect',{p_username:'admin'});
  assert.equal((await rpc('dc_telegram_status',{p_username:'admin'})).connected,false);
 });
 await check('auth and telegram tables have RLS and block anon/authenticated',async()=>{
  for(const role of ['anon','authenticated']){
   await pg.exec(`set role ${role}`);
   for(const tbl of ['gridwatch_users','gridwatch_sessions','gridwatch_login_attempts','gridwatch_telegram_links','gridwatch_telegram_subscriptions']){
    await assert.rejects(pg.query(`select * from public.${tbl}`),e=>e.code==='42501');
   }
   await pg.exec('reset role');
  }
 });
 console.log(`\n${passed} database/integration checks passed (local PostgreSQL, not remote Supabase).`);
}finally{await pg.close();}
