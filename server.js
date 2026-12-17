// Public Gemini proxy for a single free Render instance. Never serves local files.
import {createServer} from 'node:http';
import {handleRequest} from './worker/index.js';
import {isIP} from 'node:net';
import {createRenderGuard} from './render-guard.js';
import {reserveGeminiRequest} from './gemini-budget.js';

const env = {
  ALLOWED_ORIGINS: 'https://prasunshrestha.github.io',
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  TURNSTILE_SECRET: process.env.TURNSTILE_SECRET?.trim(),
  GEMINI_QUOTA_URL: process.env.GEMINI_QUOTA_URL?.trim(),
  QUOTA_SECRET: process.env.QUOTA_SECRET?.trim(),
};
const guard = createRenderGuard();
const server=createServer(async (req,res)=>{
  if (req.method === 'GET' && req.url === '/health') {
    const ready = Boolean(env.GEMINI_API_KEY && env.TURNSTILE_SECRET && env.GEMINI_QUOTA_URL && env.QUOTA_SECRET);
    const headers = {'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin'};
    if (req.headers.origin === env.ALLOWED_ORIGINS) {
      headers['Access-Control-Allow-Origin'] = env.ALLOWED_ORIGINS;
    }
    res.writeHead(ready ? 200 : 503, headers);
    res.end(JSON.stringify({ready}));
    return;
  }
  if(!['/extract'].includes(req.url)) {res.writeHead(404);res.end();return;}
  try {
    const chunks=[]; let size=0;
    for await(const chunk of req){ size+=chunk.length; if(size>8_000_000){res.writeHead(413);res.end();return;} chunks.push(chunk); }
    const headers=new Headers();
    for(const [key,value] of Object.entries(req.headers)) if(value!==undefined) headers.set(key,Array.isArray(value)?value.join(', '):value);
    const request=new Request('https://service.invalid'+req.url,{method:req.method,headers,body:['POST','PUT'].includes(req.method)?Buffer.concat(chunks):undefined});
    const forwardedIp = String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim();
    const ip = isIP(forwardedIp) ? forwardedIp : req.socket.remoteAddress ?? '';
    const response = await handleRequest(request, env, (_request, config, body, origin) =>
      guard(config, body, origin, ip), reserveGeminiRequest);
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  } catch { if(!res.headersSent) res.writeHead(500);res.end('Request failed'); }
});
server.listen(Number(process.env.PORT)||3000,'0.0.0.0');
