'use strict';
const http=require('node:http'), fs=require('node:fs/promises'), path=require('node:path');
const {MODEL,makePrompt,makeSchema,parsePlan}=require('./local-planner');
const files={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/engine.js':'engine.js','/style.css':'style.css'};
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
async function readLimited(stream, limit) {
  let size=0; const chunks=[];
  for await (const part of stream) { size+=part.length; if(size>limit) throw Error('Request or response too large'); chunks.push(part); }
  return Buffer.concat(chunks).toString('utf8');
}
async function ollama(prompt,format) {
  const tags=await fetch('http://127.0.0.1:11434/api/tags',{signal:AbortSignal.timeout(5000)});
  if(!tags.ok) throw Error('Local Ollama is unavailable');
  const list=JSON.parse(await readLimited(tags.body,1000000));
  if(!list.models?.some(m=>m.name===MODEL && Number(m.size)>0)) throw Error('The local model '+MODEL+' is not installed');
  const r=await fetch('http://127.0.0.1:11434/api/generate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:MODEL,prompt,format,stream:false,options:{temperature:0.2,num_predict:2048}}),signal:AbortSignal.timeout(120000)});
  const data=JSON.parse(await readLimited(r.body,2000000));
  if(!r.ok || typeof data.response!=='string') throw Error('Local model did not return a plan');
  return data.response;
}
function createServer(generate=ollama) {
  const server=http.createServer(async (req,res)=>{
    const port=server.address().port, host='127.0.0.1:'+port;
    function send(status,body,type='application/json; charset=utf-8') { res.writeHead(status,{'content-type':type,'cache-control':'no-store','x-content-type-options':'nosniff'}); res.end(body); }
    try {
      if(req.headers.host!==host) return send(403,JSON.stringify({error:'Invalid host'}));
      if(req.method==='GET' && files[req.url]) { const file=files[req.url]; const data=await fs.readFile(path.join(__dirname,file)); return send(200,data,mime[path.extname(file)]); }
      if(req.method!=='POST' || req.url!=='/api/ai-plan') return send(404,JSON.stringify({error:'Not found'}));
      if(req.headers.origin!=='http://'+host || !/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) return send(403,JSON.stringify({error:'Same-origin JSON required'}));
      const input=JSON.parse(await readLimited(req,1000000));
      const prompt=makePrompt(input.project,input.brief), schema=makeSchema(input.project);
      let clips, attempts=1;
      const raw=await generate(prompt,schema);
      try { clips=parsePlan(raw,input.project); }
      catch(first) {
        attempts=2;
        const reason=/^Clip \d+: timing must be within/.test(first.message) ? 'A clip had invalid timing. Use fewer or longer clips, all within the show duration.' : 'The previous draft had invalid JSON or fields. Follow the schema exactly.';
        const retry=await generate(prompt+'\n'+reason+' Return a new complete JSON plan.',schema);
        try { clips=parsePlan(retry,input.project); }
        catch(last) { throw Error('Two drafts failed validation; last: '+last.message); }
      }
      return send(200,JSON.stringify({clips,attempts}));
    } catch(e) { return send(400,JSON.stringify({error:String(e.message||'Planning failed').slice(0,300)})); }
  });
  return server;
}
if(require.main===module) { const server=createServer(); server.listen(8768,'127.0.0.1',()=>console.log('GlowScore local planner: http://127.0.0.1:8768')); }
module.exports={createServer,ollama};
