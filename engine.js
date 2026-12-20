'use strict';
const Engine = (() => {
  const shapes = ['roof','window','arch','tree','line'], types = ['on','pulse','chase','audio','fade-in','fade-out'];
  const uid = () => Math.random().toString(36).slice(2,10);
  const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
  function demo() {
    const models = [
      {id:'roof',name:'Roofline',shape:'roof',x:130,y:67,w:530,h:103},
      {id:'left',name:'Left window',shape:'window',x:195,y:195,w:70,h:76},
      {id:'right',name:'Right window',shape:'window',x:523,y:195,w:70,h:76},
      {id:'door',name:'Front door',shape:'window',x:365,y:224,w:60,h:96},
      {id:'arch1',name:'Left arch',shape:'arch',x:90,y:310,w:110,h:35},
      {id:'arch2',name:'Right arch',shape:'arch',x:600,y:310,w:110,h:35},
      {id:'tree1',name:'Left tree',shape:'tree',x:45,y:210,w:95,h:110},
      {id:'tree2',name:'Right tree',shape:'tree',x:660,y:210,w:95,h:110}
    ];
    const groups = [{id:'all',name:'All models',members:models.map(m=>m.id)}];
    return {version:1,name:'Untitled show',duration:60,models,groups,tracks:[],clips:[]};
  }
  function validate(p) {
    if (!p || p.version!==1 || typeof p.name!=='string' || !Number.isFinite(p.duration) || p.duration<1 || p.duration>3600) throw Error('Invalid project header');
    for (const key of ['models','groups','tracks','clips']) if (!Array.isArray(p[key])) throw Error('Missing '+key);
    if (p.models.length>500 || p.groups.length>500 || p.clips.length>10000 || p.tracks.length>100) throw Error('Project is too large');
    const ids = new Set();
    function checkId(o) { if (!o || typeof o.id!=='string' || !o.id || ids.has(o.id)) throw Error('Invalid or duplicate ID'); ids.add(o.id); }
    function checkName(o) { if (typeof o.name!=='string' || !o.name.trim() || o.name.length>200) throw Error('Invalid name'); }
    p.models.forEach(m=>{ checkId(m); checkName(m); if (!shapes.includes(m.shape) || !['x','y','w','h'].every(k=>Number.isFinite(m[k])) || m.w<=0 || m.h<=0) throw Error('Invalid model'); });
    const modelIds = new Set(p.models.map(m=>m.id));
    p.groups.forEach(g=>{ checkId(g); checkName(g); if (!Array.isArray(g.members) || g.members.some(id=>!modelIds.has(id))) throw Error('Invalid group'); });
    p.tracks.forEach(t=>{ checkId(t); checkName(t); if(t.hash!==undefined && (typeof t.hash!=='string' || !/^[0-9a-f]{64}$/.test(t.hash))) throw Error('Invalid track fingerprint'); });
    const targets = new Set([...modelIds,...p.groups.map(g=>g.id)]), tracks = new Set(p.tracks.map(t=>t.id));
    p.clips.forEach(c=>{ checkId(c); if (!targets.has(c.target) || !types.includes(c.type) || !Number.isFinite(c.start) || !Number.isFinite(c.end) || c.start<0 || c.end<=c.start || c.end>p.duration || !Number.isFinite(c.speed) || c.speed<0.1 || c.speed>20 || !/^#[0-9a-f]{6}$/i.test(c.color) || (c.driver && !tracks.has(c.driver)) || (c.band && !['full','bass','mid','treble'].includes(c.band))) throw Error('Invalid effect'); });
    return p;
  }
  // Match detached media conservatively; legacy name-only matches require explicit consent.
  function reconnectCandidate(tracks,connected,name,hash) {
    const matches=tracks.filter(t=>t.name===name && !connected.has(t.id));
    const verified=matches.filter(t=>t.hash===hash);
    if(verified.length) return {kind:'verified',id:verified[0].id};
    const legacy=matches.filter(t=>t.hash===undefined);
    if(matches.length===1 && legacy.length===1) return {kind:'legacy',id:legacy[0].id};
    if(matches.length) return {kind:legacy.length?'ambiguous':'mismatch'};
    return {kind:'new'};
  }
  // Move an effect within the show, snapping its start to tenths while preserving length.
  function shiftClip(c,delta,duration) {
    if(!c || !Number.isFinite(c.start) || !Number.isFinite(c.end) || !Number.isFinite(delta) || !Number.isFinite(duration) || c.start<0 || c.end<=c.start || c.end>duration) throw Error('Invalid timing');
    const length=c.end-c.start, start=clamp(Math.round((c.start+delta)*10)/10,0,duration-length);
    return {...c,start,end:Math.min(duration,start+length)};
  }
  // Coarse bounded first-channel envelope for timeline guidance, not transient-accurate.
  function waveform(data,bins=512) {
    if (!data || !Number.isInteger(bins) || bins<1 || bins>2048) throw Error('Invalid waveform input');
    const peaks=new Float32Array(bins), n=data.length;
    for (let i=0;i<bins;i++) {
      const start=Math.floor(i*n/bins), end=Math.floor((i+1)*n/bins);
      if (end<=start) continue;
      const stride=Math.max(1,Math.ceil((end-start)/64)); let peak=0;
      for(let j=start;j<end;j+=stride) peak=Math.max(peak,Math.abs(data[j])||0);
      peaks[i]=Math.min(1,peak);
    }
    return peaks;
  }
  // Mean sRGB color from RGBA thumbnail; not light detection or camera calibration.
  function meanColor(data) {
    if(!data || !data.length || data.length%4) throw Error('Invalid pixels');
    const sums=[0,0,0]; let count=0;
    for(let i=0;i<data.length;i+=4){for(let k=0;k<3;k++) sums[k]+=data[i+k]; count++;}
    return '#'+sums.map(n=>Math.round(n/count).toString(16).padStart(2,'0')).join('');
  }
  function targets(p,id) { const g=p.groups.find(g=>g.id===id); return g ? g.members : [id]; }
  // Diagnostic only: later clips win on shared models during overlapping intervals.
  function overlapPairs(p,clips) {
    const expanded=clips.map(c=>new Set(targets(p,c.target))), pairs=[];
    for (let i=0;i<clips.length;i++) for (let j=i+1;j<clips.length;j++)
      if (clips[i].start<clips[j].end && clips[j].start<clips[i].end && [...expanded[i]].some(id=>expanded[j].has(id))) pairs.push([i+1,j+1]);
    return pairs;
  }

  // Approximate broad frequency energy, not source separation.
  function bandLevel(data, sampleRate, time, band='full') {
    const center=Math.floor(time*sampleRate);
    if (!data || !Number.isFinite(center) || center<0 || center>=data.length) return 0;
    const aLow=1-Math.exp(-2*Math.PI*250/sampleRate), aHigh=1-Math.exp(-2*Math.PI*4000/sampleRate);
    const start=Math.max(0,center-2560), measure=Math.max(0,center-512), end=Math.min(data.length,center+512);
    let low=0, high=0, sum=0, count=0;
    for (let i=start;i<end;i++) {
      const x=data[i]; low+=aLow*(x-low); high+=aHigh*(x-high);
      if (i>=measure) { const v=band==='bass'?low:band==='mid'?high-low:band==='treble'?x-high:x; sum+=v*v; count++; }
    }
    return count?clamp(Math.sqrt(sum/count)*3,0,1):0;
  }
  function scene(p,time,level) {
    const result = Object.fromEntries(p.models.map(m=>[m.id,{color:'#344358',intensity:0.16,type:'off',phase:0}]));
    for (const c of p.clips) {
      if (time<c.start || time>=c.end) continue;
      const phase=(time-c.start)*c.speed;
      const intensity=c.type==='fade-in' ? clamp((time-c.start)/(c.end-c.start),0,1) : c.type==='fade-out' ? 1-clamp((time-c.start)/(c.end-c.start),0,1) : c.type==='pulse' ? 0.15+0.85*(0.5+0.5*Math.sin(phase*2*Math.PI)) : c.type==='audio' ? clamp(level(c.driver,c.band||'full')||0,0,1) : 1;
      for (const id of targets(p,c.target)) if (result[id]) result[id]={color:c.color,intensity,type:c.type,phase};
    }
    return result;
  }
  function plan(p) {
    const colors=['#61e5d1','#ff6b78','#ffe38f','#78a9ff'], types=['pulse','chase','on','pulse'];
    return p.models.flatMap((m,i)=>Array.from({length:4},(_,j)=>({id:uid(),target:m.id,type:types[(i+j)%4],start:p.duration*j/4,end:p.duration*(j+1)/4,color:colors[(i+j)%4],speed:0.6+i%3*0.3,driver:''})));
  }
  return {shapes,types,uid,clamp,demo,validate,targets,overlapPairs,reconnectCandidate,shiftClip,waveform,meanColor,bandLevel,scene,plan};
})();
if (typeof module !== 'undefined') module.exports=Engine;
