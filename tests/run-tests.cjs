const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {Worker}=require('node:worker_threads');
const {spawn}=require('node:child_process');
const Q=require('../quality.js');
const root=path.resolve(__dirname,'..');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let proc,worker;
let passed=0;
function pass(name){console.log('PASS',name);passed++;}
async function startServer(){
  proc=spawn(process.env.PYTHON||'python3',[path.join(root,'server.py'),'--no-open'],{cwd:__dirname,stdio:['ignore','pipe','pipe']});
  return new Promise((resolve,reject)=>{
    const t=setTimeout(()=>reject(new Error('server startup timeout')),10000);
    let out='';proc.stdout.on('data',b=>{out+=b;const m=out.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(t);resolve(m[0]);}});
    proc.on('error',e=>{clearTimeout(t);reject(e);});
    proc.stderr.on('data',b=>console.error(String(b)));
  });
}
function openWorker(base){
  worker=new Worker(path.join(__dirname,'worker-adapter.cjs'),{workerData:{base}});
  return new Promise((resolve,reject)=>{
    const t=setTimeout(()=>reject(Error('worker init timeout')),120000);
    const onMessage=m=>{
      if(m.type==='ready'||m.type==='error'){
        clearTimeout(t);worker.off('message',onMessage);
        if(m.type==='error')reject(Error(m.message));else resolve(m);
      }
    };
    worker.on('message',onMessage);worker.once('error',reject);
  });
}
let job=0;
function run(text,industrial=true,protectNumbers=true,onProgress){
  return new Promise((resolve,reject)=>{
    const id=++job,t=setTimeout(()=>reject(Error('job timeout')),120000);
    const receive=m=>{
      if(m.id!==id)return;
      if(m.type==='progress'){onProgress?.(m);return;}
      if(m.type==='result'||m.type==='error'){
        clearTimeout(t);worker.off('message',receive);
        if(m.type==='error')reject(Error(m.message));else resolve(m);
      }
    };
    worker.on('message',receive);
    worker.postMessage({type:'translate',id,text,industrial,protectNumbers});
  });
}
function fakeDOM(){
  const elements=new Map();
  class El{
    constructor(){this.value='';this.textContent='';this.className='';this.hidden=false;this.disabled=false;this.checked=true;this.listeners={};this.children=[];}
    addEventListener(n,fn){this.listeners[n]=fn;}
    emit(n,e={}){this.listeners[n]?.(e);}
    append(...els){this.children.push(...els);}
    replaceChildren(){this.children=[];}
    click(){this.emit('click');}
    focus(){}
    select(){}
  }
  const get=id=>{if(!elements.has(id))elements.set(id,new El());return elements.get(id);};
  const instances=[];
  class MockWorker{
    constructor(){this.posts=[];instances.push(this);}
    postMessage(m){this.posts.push(m);}
    terminate(){this.terminated=true;}
    receive(data){this.onmessage({data});}
  }
  const ctx=vm.createContext({
    document:{getElementById:get,createElement:()=>new El(),execCommand:()=>true},
    navigator:{clipboard:{writeText:async()=>{}}},location:{protocol:'http:'},
    Worker:MockWorker,setTimeout,clearTimeout,URL,Blob
  });
  vm.runInContext(fs.readFileSync(path.join(root,'app.js'),'utf8'),ctx);
  return {get,instances};
}
async function main(){
  assert.equal(Q.normalizeWords('One hundred and twenty three units passed.').text,'123 units passed.');
  assert.equal(Q.normalizeWords('Twenty-one units passed.').text,'21 units passed.');
  assert.equal(Q.normalizeWords('one hundred million units').text,'one hundred million units');
  assert.equal(Q.normalizeWords('one hundred and a half').text,'one hundred and a half');
  assert.equal(Q.normalizeWords('minus one hundred units').text,'minus one hundred units');
  assert.equal(Q.normalizeWords('one hundred and twenty three point five').text,'one hundred and twenty three point five');
  assert.equal(Q.normalizeWords('twenty-one-year-old').text,'twenty-one-year-old');
  pass('compound numbers: targeted normalization and complex-case exclusions');
  assert(Q.review('0.25 N·m','2.5 N·m').length===2);
  assert(Q.review('85°C','85°F').some(x=>x.type==='单位'));
  assert(Q.review('from 5 to 10','从10到5').some(x=>x.type==='数字顺序'));
  assert(Q.review('One hundred million units','一亿件').some(x=>x.type==='英文数字词'));
  assert(Q.review('lower spec limit','规格上限').some(x=>x.type==='规格'));
  assert(Q.review('123 units, -70 dBFS','123 件，-70 dBFS').length===0);
  assert.equal(Q.applyGlossary('Yield','收益',false).text,'收益');
  assert.equal(Q.applyGlossary('Yield dropped below the lower spec limit after retest.','收益率在重新测试后跌破了较低的规格上限。',true).text,'良率在重新测试后跌破了规格下限。');
  pass('quality checks and glossary toggle');
  const f=fakeDOM(),get=f.get;
  f.instances[0].receive({type:'ready'});
  get('src').value='Hello world.';get('src').emit('input');
  get('go').click();get('go').click();
  assert.equal(f.instances[0].posts.length,1);
  assert.equal(get('go').disabled,true);
  f.instances[0].receive({type:'result',id:1,output:'你好，世界。',elapsedMs:15,warningCount:0,warnings:[],changes:[]});
  assert.equal(get('dst').value,'你好，世界。');
  get('src').value='';get('src').emit('input');assert.equal(get('dst').value,'');assert.equal(get('go').disabled,true);
  get('src').value='A\0B';get('src').emit('input');assert.equal(get('go').disabled,true);
  get('src').value='Hello again.';get('src').emit('input');get('go').click();get('cancel').click();
  assert.equal(f.instances[0].terminated,true);assert.equal(f.instances.length,2);
  f.instances[0].receive({type:'result',id:2,output:'stale',elapsedMs:1,warningCount:0,warnings:[],changes:[]});
  assert.equal(get('dst').value,'');
  f.instances[1].receive({type:'ready'});assert.equal(get('go').disabled,false);
  pass('UI logic: single-job gating, stale-result clearing, control-character validation, cancellation and reload');
  const base=await startServer();
  let resp=await fetch(base);assert.equal(resp.status,200);assert((await resp.text()).includes('工业增强版'));
  resp=await fetch(base+'engine/bergamot-translator.wasm',{method:'HEAD'});assert.equal(resp.status,200);assert.equal(resp.headers.get('content-type'),'application/wasm');
  assert.equal(resp.headers.get('content-length'),'4960506');
  assert(resp.headers.get('content-security-policy').includes("connect-src 'self'"));
  assert.equal((await fetch(base+'server.py')).status,404);
  assert.equal((await fetch(base+'model/')).status,404);
  assert.equal((await fetch(base+'index.html',{method:'POST'})).status,405);
  const badHost=await new Promise((resolve,reject)=>{
    require('node:http').get(base,{headers:{Host:'example.invalid'}},r=>{r.resume();resolve(r.statusCode);}).on('error',reject);
  });assert.equal(badHost,403);
  pass('real HTTP server: working-directory independence, MIME, restricted routes, POST denied, host validation');
  const init=await openWorker(base);console.log('INFO init heap:',init.heapBytes);
  pass('original engine and all four models initialized over local HTTP inside a worker thread');
  const input='Export the distribution chart and apply the filter.\nThe noise floor failed at the temple mic station.\nDisable ANC before measuring the microphone response.\nYield dropped below the lower spec limit after retest.\nOne hundred and twenty three units passed.\nSet the torque to 0.25 N·m, not 2.5 N·m.';
  let r=await run(input);
  console.log('INFO corrected sample:\n'+r.output);
  console.log('INFO changes:',r.changedTerms,r.changedNumbers,'warnings:',r.warningCount);
  assert(r.output.includes('噪声底测试未通过'));assert(r.output.includes('镜腿麦克风'));assert(r.output.includes('主动降噪'));assert(r.output.includes('良率'));assert(r.output.includes('规格下限'));assert(r.output.includes('123'));assert(!r.output.includes('非国大'));assert(r.output.includes('0.25'));assert(r.output.includes('2.5'));
  assert.equal(r.output.split('\n').length,input.split('\n').length);
  pass('real model: industrial glossary, 123 correction, numbers, units, newline preservation');
  r=await run('One hundred and twenty three units passed.',false,false);
  console.log('INFO raw model:',r.output);assert(r.output.includes('一百二十二'));assert(r.warnings.some(w=>w.type==='英文数字词'));
  pass('original model behavior available with optimizations off');
  r=await run('A\n\nB');assert.equal(r.output.split('\n').length,3);
  pass('blank lines preserved');
  // A real independent thread: timers on the caller continue while the model runs.
  let ticks=0,progressEvents=0;const timer=setInterval(()=>ticks++,15);
  try{r=await run('Check the unit and record the result. '.repeat(350),true,true,()=>progressEvents++);}
  finally{clearInterval(timer);}
  console.log('INFO long chars:',38*350,'elapsed ms:',r.elapsedMs,'main ticks:',ticks,'progress events:',progressEvents);
  assert(ticks>5);assert(progressEvents>1);assert(r.output.includes('检查'));pass('long text: live main-thread timer and incremental progress during worker processing');
  const heapBefore=r.heapBytes;
  for(let i=0;i<120;i++){r=await run('Export the distribution chart and apply the filter.');assert(r.output.length>0);}
  console.log('INFO 120 repeat translations: heap before',heapBefore,'after',r.heapBytes);pass('120 consecutive translations without crash');
  await assert.rejects(run('A\0B'),/NUL/);pass('worker rejects NUL instead of silently truncating');
  await worker.terminate();worker=null;
  await openWorker(base);r=await run('Hello world.');assert(r.output.length>0);pass('worker restart after invalid input');
  console.log('ALL PASSED:',passed);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(worker)await worker.terminate();if(proc)proc.kill();});
