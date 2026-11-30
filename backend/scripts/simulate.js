// Manual test only. Sends the exact legacy payload to the configured API.
const base=process.env.API_URL||'http://127.0.0.1:3002';
if(!process.env.DEVICE_TOKEN)throw new Error('Isi DEVICE_TOKEN di .env');
const body={kanal:[{ch:1,v:12,i:0.2,p:2.4}],led_on:false};
const response=await fetch(`${base}/api/ingest`,{method:'POST',headers:{'content-type':'application/json','x-device-token':process.env.DEVICE_TOKEN},body:JSON.stringify(body)});
console.log(`SIMULATION HTTP ${response.status}: ${await response.text()}`);if(!response.ok)process.exitCode=1;
