// Public Gemini proxy for a single free Render instance. Never serves local files.
import {createServer} from 'node:http';
import {handleRequest} from './worker/index.js';
import {createHash} from 'node:crypto';

const env = {ALLOWED_ORIGINS:'https://prasunshrestha.github.io', GEMINI_API_KEY:process.env.GEMINI_API_KEY};
const perIp = new Map();
let total = [];
const MINUTE = 60_000, DAY = 86_400_000;
function limiter(ip) {
  const now=Date.now();
  total=total.filter(time=>time>now-DAY);
  for(const [key,times] of perIp) { const recent=times.filter(time=>time>now-MINUTE); if(recent.length) perIp.set(key,recent); else perIp.delete(key); }
  const key=createHash('sha256').update(ip).digest('hex');
  const requests=perIp.get(key)||[];
  if(requests.length>=4 || total.filter(time=>time>now-MINUTE).length>=12 || total.length>=100) return false;
  requests.push(now); perIp.set(key,requests); total.push(now); return true;
}
const server=createServer(async (req,res)=>{
  if (req.method === 'GET' && req.url === '/health') {
    const ready = Boolean(env.GEMINI_API_KEY);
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
    // Render appends the directly connected client to X-Forwarded-For. Take the last entry.
    const ip=String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',').at(-1).trim();
    const response=await handleRequest(request,env,async()=>limiter(ip)?null:{status:429,error:'Too many requests. Please try again later.'});
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  } catch { if(!res.headersSent) res.writeHead(500);res.end('Request failed'); }
});
server.listen(Number(process.env.PORT)||3000,'0.0.0.0');
