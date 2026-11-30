import {test} from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {nodeHandler} from '../lib/node-handler.js';
import {createApp} from '../lib/app.js';import {makeToken,validToken} from '../lib/auth.js';import {validateReading} from '../lib/validation.js';import {createSupabase} from '../lib/supabase.js';
const env={DEVICE_TOKEN:'device-token-test',ADMIN_PASSWORD:'admin-password-test',SESSION_SECRET:'session-secret-test'};
const calls=[];const db={rpc:async(name,params)=>{calls.push({name,params});return{ok:true,perintah:{led:false,relay1:false}};}};
const app=createApp({env,db,delay:async()=>{},logger:{error(){}}});
const req=(path,method='GET',body,headers={})=>new Request(`http://local${path}`,{method,headers:{'content-type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});
const payload={kanal:[{ch:1,v:12,i:0.2,p:2.4}],led_on:false};const token=makeToken(env.SESSION_SECRET);const admin={Authorization:`Bearer ${token}`};
test('exact README payload accepted with 200',async()=>{const r=await app(req('/api/ingest','POST',payload,{'x-device-token':env.DEVICE_TOKEN}));assert.equal(r.status,200);assert.ok((await r.json()).perintah);});
test('wrong device token rejected before DB call',async()=>{const count=calls.length;assert.equal((await app(req('/api/ingest','POST',payload,{'x-device-token':'salah'}))).status,401);assert.equal(calls.length,count);});
test('password-only login returns 12-hour token',async()=>{const r=await app(req('/api/login','POST',{password:env.ADMIN_PASSWORD}));assert.equal(r.status,200);const data=await r.json();assert.equal(data.expires_in,43200);assert.ok(validToken(data.token,env.SESSION_SECRET));});
test('wrong password rejected',async()=>assert.equal((await app(req('/api/login','POST',{password:'wrong'}))).status,401));
test('login does not need Supabase Auth or extra env vars',async()=>{const isolated=createApp({env:{ADMIN_PASSWORD:'pw',SESSION_SECRET:'secret'},delay:async()=>{}});assert.equal((await isolated(req('/api/login','POST',{password:'pw'}))).status,200);});
test('token expires exactly after 12 hours',()=>{const now=1700000000000;const t=makeToken('secret',now);assert.ok(validToken(t,'secret',now+43199000));assert.equal(validToken(t,'secret',now+43200000),false);});
test('tampered token or extra token segments rejected',()=>{assert.equal(validToken(token+'x',env.SESSION_SECRET),false);assert.equal(validToken(token+'.extra',env.SESSION_SECRET),false);assert.equal(validToken(token,'another-secret'),false);});
test('commands require admin token',async()=>assert.equal((await app(req('/api/perintah','POST',{target:'led',nilai:true}))).status,401));
test('LED and all 4 relays supported',async()=>{for(const target of ['led','relay1','relay2','relay3','relay4'])assert.equal((await app(req('/api/perintah','POST',{target,nilai:true},admin))).status,200);});
test('invalid target or string boolean rejected',async()=>{for(const b of [{target:'relay5',nilai:true},{target:'led',nilai:'true'}])assert.equal((await app(req('/api/perintah','POST',b,admin))).status,400);});
test('duplicate/invalid channels rejected',()=>{for(const b of [{kanal:[]},{kanal:[payload.kanal[0],payload.kanal[0]]},{kanal:[{ch:5,v:12,i:0.2}]},null,[]])assert.throws(()=>validateReading(b));});
test('sensor numeric data must be finite and numeric',()=>{for(const v of ['12',null,true,NaN,Infinity,101])assert.throws(()=>validateReading({kanal:[{ch:1,v,i:0.2}]}));});
test('missing p is calculated, temperature and relay reports optional',()=>{const r=validateReading({kanal:[{ch:1,v:12,i:0.2}]});assert.ok(Math.abs(r.kanal[0].p-2.4)<1e-10);assert.deepEqual(r.relay_on,{});assert.equal(r.kanal[0].temperature_c,null);});
test('optional relay state validates booleans',()=>{assert.equal(validateReading({...payload,relay_on:{relay1:true}}).relay_on.relay1,true);assert.throws(()=>validateReading({...payload,relay_on:{relay1:'true'}}));});
test('CORS preflight supported without env/database',async()=>{const a=createApp({env:{}});const r=await a(req('/api/perintah','OPTIONS',undefined,{Origin:'https://frontend-ten-rho-31.vercel.app'}));assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),'https://frontend-ten-rho-31.vercel.app');});
test('unknown origin rejected',async()=>assert.equal((await app(req('/api/pengukuran','GET',undefined,{Origin:'https://evil.example'}))).status,403));
test('public readings do not require login by default',async()=>assert.equal((await app(req('/api/pengukuran'))).status,200));
test('private read opt-in requires login',async()=>{const a=createApp({env:{...env,PUBLIC_READ:'false'},db});assert.equal((await a(req('/api/pengukuran'))).status,401);});
test('body size and content type validated',async()=>{assert.equal((await app(req('/api/login','POST',{password:'x'.repeat(9000)}))).status,413);assert.equal((await app(req('/api/login','POST',{password:'x'},{'content-type':'text/plain'}))).status,415);});
test('method returns Allow header',async()=>{const r=await app(req('/api/pengukuran','POST',{}));assert.equal(r.status,405);assert.equal(r.headers.get('allow'),'GET');});
test('query limits and ranges validated',async()=>{for(const path of ['/api/pengukuran?limit=2.5','/api/pengukuran?limit=1001','/api/history?range=bad'])assert.equal((await app(req(path))).status,400);});
test('Vercel rewrite uses same route',async()=>assert.equal((await app(req('/api/index?endpoint=pengukuran'))).status,200));
test('settings write requires admin',async()=>assert.equal((await app(req('/api/settings','PUT',{}))).status,401));
test('unexpected error does not leak secrets',async()=>{const a=createApp({env,db:{rpc:async()=>{throw Error('SECRET_LEAK');}},logger:{error(){}}});const r=await a(req('/api/pengukuran'));assert.equal(r.status,500);assert.ok(!(await r.text()).includes('SECRET_LEAK'));});
test('new Supabase keys are sent only as apikey',async()=>{let headers;const sb=createSupabase({SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_test'},async(_,options)=>{headers=options.headers;return Response.json({ok:true});});await sb.rpc('dc_health');assert.equal(headers.apikey,'sb_secret_test');assert.equal(headers.Authorization,undefined);});
test('invalid upstream JSON is a server failure, not a false successful response',async()=>{
 const sb=createSupabase({SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_test'},async()=>new Response('not-json'));
 await assert.rejects(sb.rpc('dc_snapshot'),error=>error.status===503&&error.code==='respons_database_tidak_valid');
});
test('real HTTP server accepts the documented request through Node adapter',async()=>{
 const server=createServer((req,res)=>nodeHandler(req,res,app));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try {
  const response=await fetch(`http://127.0.0.1:${server.address().port}/api/ingest`,{method:'POST',headers:{'content-type':'application/json','x-device-token':env.DEVICE_TOKEN},body:JSON.stringify(payload)});
  assert.equal(response.status,200);assert.equal((await response.json()).ok,true);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
