// The local preview serves the frontend and connects to Gemini.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { handleRequest } from './worker/index.js';
const vars = Object.fromEntries((await readFile(new URL('./worker/.dev.vars',import.meta.url),'utf8')).split(/\r?\n/).filter(line => /^[A-Z_]+=/.test(line)).map(line => { const index = line.indexOf('='); return [line.slice(0,index),line.slice(index+1)]; }));
vars.ALLOWED_ORIGINS = 'http://localhost:8000,http://127.0.0.1:8000';
const staticFiles = {'/':['index.html','text/html; charset=utf-8'],'/index.html':['index.html','text/html; charset=utf-8'],'/styles.css':['styles.css','text/css; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/calendar.js':['calendar.js','text/javascript; charset=utf-8'],'/config.js':['config.js','text/javascript; charset=utf-8'],
  '/time-zones.js':['time-zones.js','text/javascript; charset=utf-8'], '/share.js':['share.js','text/javascript; charset=utf-8']};
createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost:8000');
    if (['/extract','/places'].includes(url.pathname)) {
      const chunks = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 8_000_000) { res.writeHead(413); res.end(); return; } chunks.push(chunk); }
      const request = new Request(url,{method:req.method,headers:req.headers,body:['POST','PUT'].includes(req.method) ? Buffer.concat(chunks) : undefined});
      const response = await handleRequest(request,vars,async () => null); res.writeHead(response.status,Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); return;
    }
    const entry = staticFiles[url.pathname]; if (req.method !== 'GET' || !entry) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200,{'Content-Type':entry[1],'Cache-Control':'no-store'}); res.end(await readFile(new URL(entry[0],import.meta.url)));
  } catch { res.writeHead(500); res.end('Local server error'); }
}).listen(8000,'127.0.0.1',() => console.log('Patro is running at http://localhost:8000'));
