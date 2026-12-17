import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {handleRequest} from '../worker/index.js';
const limiter = {limit:async()=>({success:true})};
const env = {ALLOWED_ORIGINS:'https://example.github.io',TURNSTILE_SECRET:'test-secret',IP_LIMITER:limiter,GLOBAL_LIMITER:limiter,GEMINI_API_KEY:'test-key',GOOGLE_MAPS_API_KEY:'test-maps'};
function request(path, body={}, origin='https://example.github.io') {return new Request('https://worker.example'+path,{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':'192.0.2.1','Content-Type':'application/json'},body:JSON.stringify(body)});}
const payload={text:'Dinner',images:[],today:'2027-01-01',turnstileToken:'sample-token'};
test('fails closed for unknown origin, missing security configuration and missing token',async()=>{
  assert.equal((await worker.fetch(request('/extract',payload,'https://attacker.example'),env)).status,403);
  assert.equal((await worker.fetch(request('/extract',payload),{...env,TURNSTILE_SECRET:''})).status,503);
  assert.equal((await worker.fetch(request('/extract',{...payload,turnstileToken:''}),env)).status,403);
});
test('rejects rate-limited requests before reaching external services',async()=>{
  const response=await worker.fetch(request('/extract',payload),{...env,IP_LIMITER:{limit:async()=>({success:false})}});
  assert.equal(response.status,429);
});
test('rejects invalid verification, hostname and action',async()=>{
  const original=globalThis.fetch;
  try {
    for(const result of [{success:false},{success:true,hostname:'evil.example',action:'event_creator'},{success:true,hostname:'example.github.io',action:'other'}]) {
      globalThis.fetch=async()=>Response.json(result);
      assert.equal((await worker.fetch(request('/extract',payload),env)).status,403);
    }
  } finally {globalThis.fetch=original;}
});
test('validates each challenge before calling Gemini and Maps',async()=>{
  const original=globalThis.fetch; const calls=[];
  globalThis.fetch=async (url,options)=>{calls.push([url,options]); if(url.includes('siteverify')) return Response.json({success:true,hostname:'example.github.io',action:'event_creator'}); return url.includes('generativelanguage') ? Response.json({candidates:[{content:{parts:[{text:JSON.stringify({title:'Dinner'})}]}}]}) : Response.json({places:[{id:'1',displayName:{text:'Venue'},formattedAddress:'Address',timeZone:{id:'Asia/Kathmandu'}}]});};
  try {
    const extract=await worker.fetch(request('/extract',payload),env); assert.equal((await extract.json()).event.title,'Dinner'); assert.equal(calls[1][1].headers['x-goog-api-key'],'test-key'); assert.equal(JSON.parse(calls[1][1].body).generationConfig.responseMimeType,'application/json');
    const places=await worker.fetch(request('/places',{query:'Venue',turnstileToken:'second-token'}),env); assert.equal((await places.json()).places[0].timeZone,'Asia/Kathmandu'); assert.match(calls[3][1].headers['X-Goog-FieldMask'],/places.timeZone/); assert.equal(JSON.parse(calls[2][1].body).response,'second-token');
  } finally {globalThis.fetch=original;}
});

test('times out a stalled Gemini request without automatically retrying', async t => {
  const timeout = AbortSignal.abort(new DOMException('Timeout', 'TimeoutError'));
  t.mock.method(AbortSignal, 'timeout', milliseconds => {
    assert.equal(milliseconds, 30_000);
    return timeout;
  });
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url, /gemini-3\.5-flash-lite:generateContent$/);
    assert.equal(options.signal, timeout);
    throw timeout.reason;
  });
  const response = await handleRequest(request('/extract', payload), env, async () => null);
  assert.equal(response.status, 504);
  assert.match((await response.json()).error, /Gemini took too long/);
  assert.equal(fetchMock.mock.callCount(), 1);
});
