'use strict';
const assert=require('node:assert/strict'), E=require('./engine');
const {makePrompt,makeSchema,parsePlan}=require('./local-planner'), {createServer}=require('./server');
const p=E.demo(); p.name='private-show-sentinel'; p.tracks=[{id:'track',name:'private-file-sentinel'}];
const brief='soft blue opening', prompt=makePrompt(p,brief);
assert(prompt.includes(brief)); assert(prompt.includes('Roofline')); assert(!prompt.includes('private-file-sentinel')); assert(!prompt.includes('private-show-sentinel'));
const schema=makeSchema(p); assert.equal(schema.properties.clips.maxItems,16); assert.deepEqual(schema.properties.clips.items.properties.target.enum,[...p.models,...p.groups].map(x=>x.id)); assert(!JSON.stringify(schema).includes('private-file-sentinel'));
const raw=JSON.stringify({clips:[{target:'roof',type:'fade-in',start:0,end:5,color:'#00aaff',speed:1,extra:'ignored'}]});
const clips=parsePlan(raw,p); assert.equal(clips.length,1); assert.equal(clips[0].type,'fade-in'); assert(!('extra' in clips[0])); E.validate({...p,clips});
assert.throws(()=>parsePlan('not json',p)); assert.throws(()=>parsePlan('{"clips":[]}',p));
assert.throws(()=>parsePlan(JSON.stringify({clips:[{target:'missing',type:'on',start:0,end:1,color:'#ffffff',speed:1}]}),p));
assert.throws(()=>parsePlan(JSON.stringify({clips:[{target:'roof',type:'audio',start:0,end:1,color:'#ffffff',speed:1}]}),p));
assert.throws(()=>parsePlan(JSON.stringify({clips:[{target:'roof',type:'on',start:5,end:1,color:'#ffffff',speed:1}]}),p));
assert.throws(()=>makePrompt(p,'x'.repeat(1001)));
(async()=>{
  let calls=0, result=raw;
  const server=createServer(async (request,format)=>{calls++; assert.deepEqual(format,schema); assert(request.includes(brief)); return result;});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const base='http://127.0.0.1:'+server.address().port;
    assert.equal((await fetch(base+'/')).status,200);
    assert.equal((await fetch(base+'/server.js')).status,404);
    const payload=JSON.stringify({project:p,brief});
    assert.equal((await fetch(base+'/api/ai-plan',{method:'POST',headers:{'content-type':'application/json'},body:payload})).status,403);
    assert.equal((await fetch(base+'/api/ai-plan',{method:'POST',headers:{origin:'http://evil.example','content-type':'application/json'},body:payload})).status,403);
    const opts={method:'POST',headers:{origin:base,'content-type':'application/json'},body:payload};
    const ok=await fetch(base+'/api/ai-plan',opts); assert.equal(ok.status,200); assert.equal((await ok.json()).clips[0].target,'roof'); assert.equal(calls,1);
    result='{"clips":[]}'; assert.equal((await fetch(base+'/api/ai-plan',opts)).status,400);
    console.log('Local planner mock and validation tests passed');
  } finally { await new Promise(resolve=>server.close(resolve)); }
})().catch(e=>{console.error(e);process.exitCode=1;});
