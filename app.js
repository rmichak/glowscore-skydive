'use strict';
(() => {
  const $ = id=>document.getElementById(id), NS='http://www.w3.org/2000/svg';
  let p, targetId, selected=null, pos=0, playing=false, clockStart=0, offset=0, raf=0, context=null, sources=[], videoURL=null;
  const buffers=new Map(), gains=new Map(), waveCache=new WeakMap();
  let recoveryRaw=null, readFailed=false, recoveryButton=null, storageBaseline=null;
  try { const raw=localStorage.getItem('glowscore.project'); storageBaseline=raw; if(raw===null) p=Engine.demo(); else { try { p=Engine.validate(JSON.parse(raw)); } catch (_) { recoveryRaw=raw; p=Engine.demo(); } } } catch (_) { readFailed=true; p=Engine.demo(); }
  targetId=p.models[0]?.id || p.groups[0]?.id;
  const history=[], redo=[]; let lastSaved=JSON.stringify(p);
  const targets=()=>[...p.models,...p.groups];
  const current=()=>p.clips.find(c=>c.id===selected);
  function persist() { try { Engine.validate(p); const data=JSON.stringify(p); if(data!==lastSaved){history.push(lastSaved); if(history.length>50)history.shift(); redo.length=0; lastSaved=data;} writeStored(data); $('undo').disabled=!history.length; $('redo').disabled=!redo.length; } catch(e) { $('saveState').textContent='Not saved: '+e.message; } }
  function writeStored(data) {
    if(recoveryRaw!==null){ $('saveState').textContent='Unreadable local project preserved; changes not saved'; return; }
    if(readFailed){ $('saveState').textContent='Local storage unavailable; changes not saved'; return; }
    try {
      const current=localStorage.getItem('glowscore.project');
      if(current!==storageBaseline){ $('saveState').textContent='Another tab changed the saved project. Export this tab, then reload; changes not saved.'; return; }
      localStorage.setItem('glowscore.project',data); storageBaseline=data; $('saveState').textContent='Saved locally';
    } catch(e) { $('saveState').textContent='Not saved: '+e.message; }

  }
  window.addEventListener('storage',e=>{
    try { if(e.storageArea!==localStorage)return; } catch (_) { return; }
    if((e.key==='glowscore.project' || e.key===null) && e.newValue!==storageBaseline && recoveryRaw===null && !readFailed) {
      $('saveState').textContent='Another tab changed the saved project. Export this tab, then reload; changes not saved.';
    }
  });
  function finishRecovery() {
    if(recoveryRaw===null) return true;
    if(!confirm('The local project is unreadable. Download its raw data first if needed. Replace it with this project?')) return false;
    recoveryRaw=null; recoveryButton.remove(); return true;
  }
  if(recoveryRaw!==null) {
    recoveryButton=document.createElement('button'); recoveryButton.type='button'; recoveryButton.textContent='Download unreadable local project';
    recoveryButton.onclick=()=>{ const url=URL.createObjectURL(new Blob([recoveryRaw],{type:'application/json'})); const a=document.createElement('a'); a.href=url; a.download='glowscore-recovery.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); };
    $('saveState').after(recoveryButton);
  }
  function element(tag,cls,label) { const e=document.createElement(tag); if(cls)e.className=cls; if(label!==undefined)e.textContent=label; return e; }
  function option(select,value,label) { const o=element('option','',label); o.value=value; select.append(o); }
  function renderModels() {
    $('models').replaceChildren();
    for(const t of targets()) { const b=element('button','model'+(t.id===targetId?' active':'')); b.type='button'; b.append(element('span','dot'),element('span','',t.name)); const meta=element('small','', 'members' in t ? 'GROUP' : t.shape); b.append(meta); b.onclick=()=>{targetId=t.id; renderModels();}; $('models').append(b); }
  }
  function renderTracks() {
    $('tracks').replaceChildren();
    for(const t of p.tracks) { const row=element('div','track'), box=document.createElement('input'); box.type='checkbox'; box.checked=!!t.audible; box.title='Hear this track'; box.onchange=()=>{t.audible=box.checked; if(gains.has(t.id))gains.get(t.id).gain.value=t.audible?1:0; persist();}; const label=element('span','',t.name+(buffers.has(t.id)?'':' (reconnect)')); const del=element('button','', '×'); del.type='button'; del.title='Remove track'; del.onclick=()=>{pause(); p.tracks=p.tracks.filter(x=>x.id!==t.id); p.clips.forEach(c=>{if(c.driver===t.id)c.driver='';}); buffers.delete(t.id); persist(); renderAll();}; row.append(box,label,del); $('tracks').append(row); }
  }
  function enableClipDrag(b,c,lane) {
    b.title='Drag horizontally to move (0.1s snap); use the inspector for exact times';
    b.onpointerdown=e=>{
      if(e.button!==0) return;
      const width=lane.getBoundingClientRect().width, x=e.clientX, original={...c}; if(!width) return;
      let moved=false, preview=original; b.setPointerCapture(e.pointerId);
      b.onpointermove=ev=>{ if(!moved && Math.abs(ev.clientX-x)<4) return; if(!moved) {moved=true; pause();} b.dataset.dragged='1'; preview=Engine.shiftClip(original,(ev.clientX-x)/width*p.duration,p.duration); b.style.left=(100*preview.start/p.duration)+'%'; };
      b.onpointerup=()=>{ b.onpointermove=null; if(!moved) return; Object.assign(c,preview); selected=c.id; targetId=c.target; persist(); setTimeout(renderAll,0); };
      b.onpointercancel=()=>{ b.onpointermove=null; delete b.dataset.dragged; b.style.left=(100*original.start/p.duration)+'%'; };
    };
  }
  function renderTimeline() {
    $('timeline').replaceChildren();
    for (const t of p.tracks) {
      const buffer=buffers.get(t.id), row=element('div','timeline-row'), label=element('div','timeline-label','Audio: '+t.name+(buffer?'':' (reconnect)')), lane=element('div','lane');
      lane.title=buffer?'Coarse first-channel waveform; click to seek':'Reconnect audio to see its waveform; click to seek';
      lane.onclick=e=>{const r=lane.getBoundingClientRect(); seek(Engine.clamp((e.clientX-r.left)/r.width,0,1)*p.duration);};
      if(buffer) {
        let peaks=waveCache.get(buffer); if(!peaks){peaks=Engine.waveform(buffer.getChannelData(0)); waveCache.set(buffer,peaks);}
        const canvas=document.createElement('canvas'); canvas.width=1024; canvas.height=28; canvas.className='waveform'; const ctx=canvas.getContext('2d');
        ctx.fillStyle='#66b5c3'; const dx=canvas.width*buffer.duration/p.duration/peaks.length;
        for(let i=0;i<peaks.length;i++){const x=i*dx; if(x>=canvas.width)break; const h=peaks[i]*13; ctx.fillRect(x,14-h,Math.max(1,dx),Math.max(1,2*h));}
        lane.append(canvas);
      }
      const head=element('div','playhead'); head.style.left=(100*pos/p.duration)+'%'; lane.append(head); row.append(label,lane); $('timeline').append(row);
    }

    for(const t of targets()) { const row=element('div','timeline-row'), label=element('div','timeline-label',t.name), lane=element('div','lane'); lane.title='Click to seek'; lane.onclick=e=>{const r=lane.getBoundingClientRect(); seek(Engine.clamp((e.clientX-r.left)/r.width,0,1)*p.duration);}; for(const c of p.clips.filter(c=>c.target===t.id)) {const b=element('button','clip'+(c.id===selected?' selected':''),c.type); b.type='button'; b.style.left=(100*c.start/p.duration)+'%'; b.style.width=(100*(c.end-c.start)/p.duration)+'%'; b.style.background=c.color; b.onclick=e=>{e.stopPropagation(); if(b.dataset.dragged==='1'){delete b.dataset.dragged; return;} selected=c.id; targetId=c.target; renderAll();}; enableClipDrag(b,c,lane); lane.append(b);} const head=element('div','playhead'); head.style.left=(100*pos/p.duration)+'%'; lane.append(head); row.append(label,lane); $('timeline').append(row); }
  }
  function renderForm() {
    const c=current(); $('emptyInspector').hidden=!!c; $('effectForm').hidden=!c; $('inspectorTitle').textContent=c?'Edit effect':'Choose an effect';
    if(!c)return; $('target').replaceChildren(); targets().forEach(t=>option($('target'),t.id,t.name)); $('target').value=c.target; $('effectType').value=c.type; $('start').value=c.start; $('end').value=c.end; $('color').value=c.color; $('speed').value=c.speed; $('driver').replaceChildren(); option($('driver'),'','None'); p.tracks.forEach(t=>option($('driver'),t.id,t.name+(buffers.has(t.id)?'':' (reconnect)'))); $('driver').value=c.driver||''; $('band').value=c.band||'full'; $('formError').textContent='';
  }
  function pathFor(m) { const {x,y,w,h}=m; if(m.shape==='roof')return `M ${x} ${y+h} L ${x+w/2} ${y} L ${x+w} ${y+h}`; if(m.shape==='window')return `M ${x} ${y} h ${w} v ${h} h ${-w} Z`; if(m.shape==='tree')return `M ${x} ${y+h} L ${x+w/2} ${y} L ${x+w} ${y+h} Z`; if(m.shape==='arch')return `M ${x} ${y+h} Q ${x+w/2} ${y-h} ${x+w} ${y+h}`; return `M ${x} ${y+h/2} h ${w}`; }
  function renderScene() {
    const cache=new Map(), scene=Engine.scene(p,pos,(id,band)=>{ const key=id+':'+band; if(!cache.has(key))cache.set(key,level(id,band)); return cache.get(key); }), layer=$('lights'); layer.replaceChildren();
    for(const m of p.models) { const s=scene[m.id], path=document.createElementNS(NS,'path'); path.setAttribute('d',pathFor(m)); path.setAttribute('fill','none'); path.setAttribute('stroke',s.color); path.setAttribute('stroke-width','6'); path.setAttribute('stroke-linecap','round'); path.setAttribute('stroke-linejoin','round'); path.setAttribute('opacity',String(s.intensity)); if(s.type==='chase'){path.setAttribute('stroke-dasharray','12 18');path.setAttribute('stroke-dashoffset',String(-s.phase*40));} if(s.type!=='off')path.setAttribute('filter','url(#glow)'); layer.append(path); }
    $('clock').textContent=String(Math.floor(pos/60)).padStart(2,'0')+':'+(pos%60).toFixed(1).padStart(4,'0');
    document.querySelectorAll('.playhead').forEach(h=>h.style.left=(100*pos/p.duration)+'%');
  }
  function renderAll() { $('projectName').value=p.name; $('duration').value=p.duration; renderModels(); renderTracks(); renderTimeline(); renderForm(); renderScene(); }
  function audioContext() { if(!context)context=new (window.AudioContext||window.webkitAudioContext)(); return context; }
  function level(id,band) { const buf=buffers.get(id); return buf?Engine.bandLevel(buf.getChannelData(0),buf.sampleRate,pos,band):0; }
  function stopSources() { for(const s of sources)try{s.stop();}catch(_){} sources=[]; gains.clear(); }
  async function play() {
    if(playing)return; const ctx=audioContext(); await ctx.resume(); if(pos>=p.duration)pos=0; offset=pos; clockStart=ctx.currentTime; playing=true; $('play').textContent='Pause';
    for(const t of p.tracks) { const b=buffers.get(t.id); if(!b||pos>=b.duration)continue; const s=ctx.createBufferSource(), g=ctx.createGain(); s.buffer=b; g.gain.value=t.audible?1:0; s.connect(g).connect(ctx.destination); s.start(0,pos); sources.push(s); gains.set(t.id,g); }
    tick();
  }
  function tick() { if(!playing)return; pos=Math.min(p.duration,offset+context.currentTime-clockStart); renderScene(); if(pos>=p.duration){pause(); return;} raf=requestAnimationFrame(tick); }
  function pause() { if(playing){pos=Math.min(p.duration,offset+context.currentTime-clockStart); playing=false; cancelAnimationFrame(raf); stopSources(); $('play').textContent='Play'; renderScene();} }
  function seek(t) { const was=playing; pause(); pos=Engine.clamp(t,0,p.duration); renderScene(); if(was)play().catch(e=>alert(e.message)); }
  function restoreHistory(raw) { p=Engine.validate(JSON.parse(raw)); lastSaved=JSON.stringify(p); writeStored(lastSaved); targetId=targets()[0]?.id; selected=null; pos=Math.min(pos,p.duration); $('undo').disabled=!history.length; $('redo').disabled=!redo.length; renderAll(); }
  $('undo').onclick=()=>{if(!history.length)return; pause(); redo.push(lastSaved); restoreHistory(history.pop());};
  $('redo').onclick=()=>{if(!redo.length)return; pause(); history.push(lastSaved); if(history.length>50)history.shift(); restoreHistory(redo.pop());};
  $('editTarget').onclick=()=>{const obj=targets().find(t=>t.id===targetId); if(!obj)return; const name=prompt('Name',obj.name); if(name===null)return; const next=JSON.parse(JSON.stringify(p)); const target=[...next.models,...next.groups].find(t=>t.id===targetId); target.name=name.trim(); if('members' in target){const list=next.models.map((m,i)=>`${i+1}: ${m.name}`).join('\n'); const input=prompt('Model numbers, comma separated:\n'+list,target.members.map(id=>next.models.findIndex(m=>m.id===id)+1).join(',')); if(input===null)return; const indexes=input.split(',').map(x=>Number(x.trim())-1); if(indexes.some(i=>!Number.isInteger(i)||i<0||i>=next.models.length)){alert('Invalid model numbers');return;} target.members=[...new Set(indexes.map(i=>next.models[i].id))];} else {const shape=prompt('Shape: '+Engine.shapes.join(', '),target.shape); if(shape===null)return; target.shape=shape; const input=prompt('x,y,width,height',`${target.x},${target.y},${target.w},${target.h}`); if(input===null)return; const n=input.split(',').map(Number); if(n.length!==4){alert('Enter four numbers');return;} [target.x,target.y,target.w,target.h]=n;} try{Engine.validate(next);p=next;persist();renderAll();}catch(e){alert('Invalid change: '+e.message);}};
  $('removeTarget').onclick=()=>{const obj=targets().find(t=>t.id===targetId); if(!obj||!confirm('Remove '+obj.name+' and its effects? You can undo this in this session.'))return; p.models=p.models.filter(m=>m.id!==targetId); p.groups=p.groups.filter(g=>g.id!==targetId); p.groups.forEach(g=>g.members=g.members.filter(id=>id!==targetId)); p.clips=p.clips.filter(c=>c.target!==targetId); targetId=targets()[0]?.id; selected=null; persist(); renderAll();};
  $('projectName').oninput=()=>{p.name=$('projectName').value; persist();};
  $('duration').onchange=()=>{const d=Number($('duration').value); if(!Number.isFinite(d)||d<1||d>3600||p.clips.some(c=>c.end>d)){alert('Duration must be 1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                seconds and include all effects.'); $('duration').value=p.duration; return;} p.duration=d; seek(Math.min(pos,d)); persist(); renderAll();};
  $('newProject').onclick=()=>{if(!confirm('Start a new project? Export the current project first if needed.'))return; if(!finishRecovery())return; pause(); buffers.clear(); p=Engine.demo(); targetId=p.models[0].id; selected=null; pos=0; persist(); renderAll();};
  $('saveProject').onclick=()=>{try{Engine.validate(p); const url=URL.createObjectURL(new Blob([JSON.stringify(p,null,2)],{type:'application/json'})); const a=document.createElement('a'); a.href=url; a.download=(p.name.trim()||'show').replace(/[^a-z0-9_-]+/gi,'-')+'.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){alert(e.message);}};
  $('loadProject').onclick=()=>$('projectFile').click();
  $('projectFile').onchange=async e=>{const file=e.target.files[0]; if(!file)return; try{const next=Engine.validate(JSON.parse(await file.text())); if(!confirm('Open this project? Export the current project first if needed.'))return; if(!finishRecovery())return; pause(); buffers.clear(); p=next; selected=null; targetId=targets()[0]?.id; pos=0; persist(); renderAll();}catch(err){alert('Could not open project: '+err.message);}finally{e.target.value='';}};
  $('addModel').onclick=()=>{const name=prompt('Model name'); if(!name?.trim())return; const shape=prompt('Shape: roof, window, arch, tree, or line','line'); if(!Engine.shapes.includes(shape)){alert('Unknown shape');return;} const values=prompt('Position and size: x,y,width,height (canvas is 800×400)','100,300,100,30'); if(values===null)return; const nums=values.split(',').map(Number); if(nums.length!==4||nums.some(n=>!Number.isFinite(n))||nums[2]<=0||nums[3]<=0){alert('Enter four numbers with positive width and height.');return;} const [x,y,w,h]=nums; const m={id:Engine.uid(),name:name.trim(),shape,x,y,w,h}; p.models.push(m); targetId=m.id; persist(); renderAll();};
  $('addGroup').onclick=()=>{const name=prompt('Group name'); if(!name?.trim())return; const list=p.models.map((m,i)=>`${i+1}: ${m.name}`).join('\n'); const input=prompt('Enter comma-separated model numbers:\n'+list,p.models.map((_,i)=>i+1).join(',')); if(input===null)return; const indexes=input.split(',').map(s=>Number(s.trim())-1); if(!indexes.length||indexes.some(i=>!Number.isInteger(i)||i<0||i>=p.models.length)){alert('Invalid model numbers');return;} const g={id:Engine.uid(),name:name.trim(),members:[...new Set(indexes.map(i=>p.models[i].id))]}; p.groups.push(g); targetId=g.id; persist(); renderAll();};
  $('addClip').onclick=()=>{if(!targetId)return; const start=Math.max(0,Math.min(pos,p.duration-0.1)), c={id:Engine.uid(),target:targetId,type:'on',start:Math.round(start*10)/10,end:Math.min(p.duration,Math.round((start+5)*10)/10),color:'#61e5d1',speed:1,driver:''}; if(c.end<=c.start)c.end=p.duration; p.clips.push(c); selected=c.id; persist(); renderAll();};
  $('effectForm').onsubmit=e=>{e.preventDefault(); const c=current(); if(!c)return; const next={...c,target:$('target').value,type:$('effectType').value,start:Number($('start').value),end:Number($('end').value),color:$('color').value,speed:Number($('speed').value),driver:$('driver').value,band:$('band').value}; try{Engine.validate({...p,clips:p.clips.map(x=>x.id===c.id?next:x)}); Object.assign(c,next); targetId=c.target; persist(); renderAll();}catch(err){$('formError').textContent=err.message+' check times, speed and target.';}};
  $('deleteClip').onclick=()=>{p.clips=p.clips.filter(c=>c.id!==selected); selected=null; persist(); renderAll();};
  // The optional planner only runs on the loopback Node server. Review before replacement.
  $('aiPlan').onclick=async()=>{
    if(location.origin!=='http://127.0.0.1:8768') { alert('Start node server.js and open http://127.0.0.1:8768 for the optional local planner.'); return; }
    const brief=prompt('Describe the lighting plan (up to 1000 characters). Model and group names and this brief are sent to the local Ollama service; no media is analyzed.','');
    if(brief===null) return;
    if(brief.length>1000) { alert('Brief is too long.'); return; }
    const snapshot=JSON.stringify(p), aiButton=$('aiPlan'), aiLabel=aiButton.textContent; aiButton.disabled=true; aiButton.textContent='Planning locally...';
    try {
      const r=await fetch('/api/ai-plan',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({project:p,brief})});
      const data=await r.json(); if(!r.ok) throw Error(data.error||'Planner failed');
      if(JSON.stringify(p)!==snapshot) throw Error('Project changed while planning; draft discarded.');
      Engine.validate({...p,clips:data.clips});
      const d=document.createElement('dialog'), heading=element('h2','','Review AI draft'), note=element('p','','Applying replaces all existing effects. Review every clip; this does not analyze music or video.');
      if (data.attempts===2) note.textContent+=' The first draft failed validation; this is the second attempt.';
    const pairs=Engine.overlapPairs(p,data.clips);
    if (pairs.length) note.textContent+=' Overlap on shared models: clips '+pairs.slice(0,8).map(pair=>pair.join(' & ')).join(', ')+(pairs.length>8?' ('+pairs.length+' pairs total)':'')+'. Later-listed clips override earlier ones in preview.';
    const pre=document.createElement('pre'); pre.style.cssText='white-space:pre-wrap;max-height:45vh;overflow:auto';
      const names=Object.fromEntries(targets().map(t=>[t.id,t.name]));
      pre.textContent=data.clips.map((c,i)=>`${i+1}. ${names[c.target]||c.target} | ${c.start}-${c.end}s | ${c.type} | ${c.color} | speed ${c.speed}`).join('\n');
      const apply=element('button','primary','Replace effects'), cancel=element('button','','Cancel'); apply.type=cancel.type='button';
      cancel.onclick=()=>d.close(); apply.onclick=()=>{ if(JSON.stringify(p)!==snapshot){alert('Project changed; draft discarded.'); d.close(); return;} try{Engine.validate({...p,clips:data.clips}); pause(); p.clips=data.clips; selected=null; persist(); renderAll(); d.close();}catch(e){alert('Invalid draft: '+e.message);} };
      d.onclose=()=>d.remove(); d.append(heading,note,pre,apply,cancel); document.body.append(d); d.showModal(); cancel.focus();
    } catch(e) { alert('Local AI draft unavailable: '+e.message); }
    finally { aiButton.disabled=false; aiButton.textContent=aiLabel; }
  };
  $('autoPlan').onclick=()=>{if(p.clips.length&&!confirm('Replace all effects with a rule-based starter plan?'))return; p.clips=Engine.plan(p); selected=null; persist(); renderAll();};
  $('play').onclick=()=>{if(playing)pause(); else play().catch(e=>alert('Playback failed: '+e.message));};
  $('rewind').onclick=()=>seek(0);
  let audioImportToken=0;
  $('audioFiles').onchange=async e=>{
    pause(); const files=[...e.target.files], project=p, token=++audioImportToken; let snapshot=JSON.stringify(p);
    const current=()=>token===audioImportToken && p===project && JSON.stringify(p)===snapshot;
    const discard=()=>{if(token===audioImportToken)alert('Project changed while importing audio; remaining files were discarded.');};
    try {
      for(const f of files){
        let b, hash;
      try {
        const bytes=await f.arrayBuffer();
        if(!globalThis.crypto || !globalThis.crypto.subtle) throw Error('SHA-256 requires a secure local context');
        const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
        hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
        b=await audioContext().decodeAudioData(bytes);
      } catch(err){ if(!current()){discard();return;} alert('Could not fingerprint or decode '+f.name+': '+err.message); continue; }
      if(!current()){discard();return;}
      const match=Engine.reconnectCandidate(p.tracks,buffers,f.name,hash);
      if(match.kind==='mismatch'){alert('File '+f.name+' has the same name as a detached saved track but different content. It was not connected. Reconnect the original or rename the new file.');continue;}
      if(match.kind==='ambiguous'){alert('Multiple detached tracks named '+f.name+' include legacy entries without fingerprints. Reconnection is ambiguous; this file was not connected.');continue;}
      if(match.kind==='legacy' && !confirm('The saved track '+f.name+' predates fingerprinting. Its content cannot be verified. Reconnect this file to it?')) continue;
      if(!current()){discard();return;}
      let t=match.id && p.tracks.find(t=>t.id===match.id);
      if(!t){t={id:Engine.uid(),name:f.name,audible:p.tracks.length===0,hash};p.tracks.push(t);}
      else if(!t.hash)t.hash=hash;
      buffers.set(t.id,b); if(b.duration>p.duration)p.duration=Math.min(3600,Math.ceil(b.duration));
        persist(); renderAll(); snapshot=JSON.stringify(p);
      }
    } finally { if(token===audioImportToken)e.target.value=''; }
  };
  // Manual, local video sampling: a user-selected region, not object detection.
  $('sampleVideo').onclick=()=>{
    if(!videoURL){alert('Import a reference video first.'); return;}
    const url=videoURL, target=targetId, snapshot=JSON.stringify(p);
    const targetName=(targets().find(t=>t.id===target)||{}).name;
    if(!targetName){alert('Select a model or group first.'); return;}
    const d=document.createElement('dialog'), heading=element('h2','','Sample video region');
    const note=element('p','','Select a rectangle over the lights for '+targetName+'. One average color per second, up to 60 seconds. This is not automatic light detection or a faithful reconstruction.');
    const wrap=document.createElement('div'); wrap.style.cssText='position:relative;width:min(640px,80vw)';
    const v=document.createElement('video'); v.muted=true; v.preload='auto'; v.style.cssText='display:block;width:100%;height:auto';
    const overlay=document.createElement('canvas'); overlay.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair';
    const slider=document.createElement('input'); slider.type='range'; slider.min='0'; slider.step='0.1'; slider.value='0'; slider.style.width='100%'; slider.disabled=true;
    const status=element('p','','Loading video...'), sample=element('button','primary','Sample'), cancel=element('button','','Cancel'); sample.type=cancel.type='button'; sample.disabled=true;
    let rect=null, anchor=null, busy=false;
    const point=e=>{const b=overlay.getBoundingClientRect(); return {x:Engine.clamp((e.clientX-b.left)/b.width,0,1),y:Engine.clamp((e.clientY-b.top)/b.height,0,1)};};
    const draw=()=>{const c=overlay.getContext('2d'); c.clearRect(0,0,overlay.width,overlay.height); if(rect){c.strokeStyle='#00ffff'; c.lineWidth=3; c.strokeRect(rect.x*overlay.width,rect.y*overlay.height,rect.w*overlay.width,rect.h*overlay.height);} };
    overlay.onpointerdown=e=>{if(busy || v.readyState<2)return; anchor=point(e); overlay.setPointerCapture(e.pointerId);};
    overlay.onpointermove=e=>{if(!anchor)return; const q=point(e); rect={x:Math.min(anchor.x,q.x),y:Math.min(anchor.y,q.y),w:Math.abs(q.x-anchor.x),h:Math.abs(q.y-anchor.y)}; draw();};
    overlay.onpointerup=e=>{if(!anchor)return; overlay.onpointermove(e); anchor=null; sample.disabled=!rect || rect.w<0.01 || rect.h<0.01;};
    overlay.onpointercancel=()=>{anchor=null; rect=null; draw(); sample.disabled=true;};
    slider.oninput=()=>{if(!busy) v.currentTime=Number(slider.value);};
    v.onloadedmetadata=()=>{if(!Number.isFinite(v.duration)||!v.videoWidth||!v.videoHeight){status.textContent='Unsupported video';return;} overlay.width=640; overlay.height=Math.max(1,Math.round(640*v.videoHeight/v.videoWidth)); slider.max=String(Math.min(v.duration,60,p.duration)); slider.disabled=false; status.textContent='Drag a rectangle on the frame. Use the slider to inspect another moment.';};
    v.onerror=()=>{status.textContent='Could not decode this video.'; sample.disabled=true;};
    function seek(t){return new Promise((resolve,reject)=>{if(Math.abs(v.currentTime-t)<0.0001 && !v.seeking && v.readyState>=2) return resolve(); let timer; const done=()=>{cleanup();resolve();}, fail=()=>{cleanup();reject(Error('Video seek failed'));}, cleanup=()=>{clearTimeout(timer);v.removeEventListener('seeked',done);v.removeEventListener('error',fail);}; v.addEventListener('seeked',done);v.addEventListener('error',fail);timer=setTimeout(fail,8000); try{v.currentTime=t;}catch(e){cleanup();reject(e);} });}
    sample.onclick=async()=>{
      if(!rect || rect.w<0.01 || rect.h<0.01)return; busy=true; sample.disabled=true; slider.disabled=true;
      try{
        const limit=Math.min(60,v.duration,p.duration); if(!Number.isFinite(limit)||limit<=0||v.readyState<2) throw Error('Video is not ready');
        const canvas=document.createElement('canvas'); canvas.width=canvas.height=32; const ctx=canvas.getContext('2d',{willReadFrequently:true}); const clips=[];
        for(let start=0;start<limit;start++){if(!d.open || videoURL!==url || JSON.stringify(p)!==snapshot) throw Error('Project or video changed; sample discarded'); const end=Math.min(start+1,limit); status.textContent='Sampling '+(start+1)+' of '+Math.ceil(limit); await seek((start+end)/2); ctx.drawImage(v,rect.x*v.videoWidth,rect.y*v.videoHeight,rect.w*v.videoWidth,rect.h*v.videoHeight,0,0,32,32); const color=Engine.meanColor(ctx.getImageData(0,0,32,32).data); clips.push({id:Engine.uid(),target,type:'on',start,end,color,speed:1,driver:''});}
        if(!d.open || videoURL!==url || JSON.stringify(p)!==snapshot) throw Error('Project or video changed; sample discarded');
        Engine.validate({...p,clips:[...p.clips,...clips]});
        const review=element('pre'); review.style.cssText='white-space:pre-wrap;max-height:40vh;overflow:auto'; review.textContent=clips.map(c=>`${c.start}-${c.end}s | ${c.color}`).join('\n');
        const apply=element('button','primary','Add sampled effects'), close=element('button','','Cancel'); apply.type=close.type='button'; close.onclick=()=>d.close();
        apply.onclick=()=>{try{if(JSON.stringify(p)!==snapshot || videoURL!==url) throw Error('Project or video changed'); Engine.validate({...p,clips:[...p.clips,...clips]}); pause(); p.clips.push(...clips); selected=null; persist(); renderAll(); d.close();}catch(e){alert('Could not apply: '+e.message);}};
        d.replaceChildren(element('h2','','Review sampled colors'),element('p','','These effects are appended to '+targetName+' and can override overlapping effects. Undo is available in this session.'),review,apply,close); close.focus();
      }catch(e){if(d.open){status.textContent='Sampling failed: '+e.message; sample.disabled=false; slider.disabled=false; busy=false;}}
    };
    cancel.onclick=()=>d.close(); d.onclose=()=>{v.removeAttribute('src');v.load();d.remove();}; wrap.append(v,overlay); d.append(heading,note,wrap,slider,status,sample,cancel); document.body.append(d); v.src=url; d.showModal(); cancel.focus();
  };
  $('videoFile').onchange=e=>{const f=e.target.files[0]; if(!f)return; if(videoURL)URL.revokeObjectURL(videoURL); videoURL=URL.createObjectURL(f); $('reference').src=videoURL; $('reference').hidden=false; e.target.value='';};
  $('clearVideo').onclick=()=>{const v=$('reference'); v.pause(); v.removeAttribute('src'); v.load(); v.hidden=true; if(videoURL)URL.revokeObjectURL(videoURL); videoURL=null;};
  persist(); renderAll();
})();
