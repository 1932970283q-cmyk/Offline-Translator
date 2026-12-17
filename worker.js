'use strict';
importScripts('engine/bergamot-translator.js', 'quality.js');
const FILES = [
  ['wasm','engine/bergamot-translator.wasm',4960506,0],
  ['model','model/model.enzh.intgemm.alphas.bin',43849787,256],
  ['lex','model/lex.50.50.enzh.s2t.bin',6506248,64],
  ['srcvocab','model/srcvocab.enzh.spm',806952,64],
  ['trgvocab','model/trgvocab.enzh.spm',772004,64]
];
const MAX_CHARS=100000;
let bergamot, model, service, vocabulary;
const allocations=[];
let state='loading';
const emit=(type,data={})=>postMessage({type,...data});
function loadBinary(url,size){
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('GET',url,true);
    xhr.responseType='arraybuffer';
    xhr.timeout=60000;
    xhr.onload=()=>{
      if(xhr.status!==200||!xhr.response||xhr.response.byteLength!==size){
        reject(new Error('文件缺失或大小不符：'+url+'（HTTP '+xhr.status+'）'));return;
      }
      resolve(xhr.response);
    };
    xhr.onerror=()=>reject(new Error('无法读取本地文件：'+url));
    xhr.ontimeout=()=>reject(new Error('本地读取超时：'+url));
    xhr.onabort=()=>reject(new Error('本地读取已中断：'+url));
    xhr.send();
  });
}
function config(){
  return '\n            '+Object.entries({
    'beam-size':1,'normalize':'1.0','word-penalty':0,'max-length-break':128,
    'mini-batch-words':1024,'workspace':128,'max-length-factor':'2.0',
    'skip-cost':true,'cpu-threads':0,'quiet':true,'quiet-translation':true,
    'gemm-precision':'int8shiftAlphaAll','alignment':'soft'
  }).map(([k,v])=>k+': '+v).join('\n            ')+'\n            ';
}
let initReject=null;
async function initialize(){
  emit('loading',{message:'正在加载翻译引擎…',progress:0});
  const wasm=await loadBinary(FILES[0][1],FILES[0][2]);
  bergamot=await new Promise((resolve,reject)=>{
    initReject=reject;
    let b;
    try{
      b=loadBergamot({
        INITIAL_MEMORY:234291200,wasmBinary:wasm,print:()=>{},
        onAbort:what=>{ if(initReject)initReject(new Error('引擎初始化失败：'+what)); },
        onRuntimeInitialized:()=>Promise.resolve().then(()=>resolve(b))
      });
    }catch(e){reject(e);}
  });
  initReject=null;
  const mem={};
  const total=FILES.reduce((n,f)=>n+f[2],0);
  let loaded=FILES[0][2];
  for(const [key,url,size,alignment] of FILES.slice(1)){
    emit('loading',{message:'正在读取本地模型：'+key,progress:Math.round(loaded*100/total)});
    const data=await loadBinary(url,size);
    const am=new bergamot.AlignedMemory(size,alignment);
    allocations.push(am);
    am.getByteArrayView().set(new Uint8Array(data));
    mem[key]=am;loaded+=size;
  }
  emit('loading',{message:'正在初始化模型…',progress:99});
  vocabulary=new bergamot.AlignedMemoryList();
  vocabulary.push_back(mem.srcvocab);vocabulary.push_back(mem.trgvocab);
  model=new bergamot.TranslationModel('en','zh-Hans',config(),mem.model,mem.lex,vocabulary,null);
  service=new bergamot.BlockingService({cacheSize:0});
  state='ready';emit('ready',{heapBytes:bergamot.HEAPU8.length});
}
function translateBatch(inputs){
  let messages, options, responses, response;
  try {
    messages=new bergamot.VectorString();
    options=new bergamot.VectorResponseOptions();
    for (const s of inputs){
      messages.push_back(s);options.push_back({qualityScores:false,alignment:false,html:false});
    }
    responses=service.translate(model,messages,options);
    if(responses.size()!==inputs.length)throw new Error('翻译响应数与输入不一致');
    const out=[];
    for(let i=0;i<inputs.length;i++){
      response=responses.get(i);
      try {out.push(response.getTranslatedText());}
      finally {const owned=response;response=null;owned.delete();}
    }
    return out;
  } finally {
    if(response)response.delete();
    if(responses)responses.delete();
    if(options)options.delete();
    if(messages)messages.delete();
  }
}
function runJob(data){
  const {id,text,industrial,protectNumbers}=data;
  if(typeof text!=='string'||!text.trim())throw new Error('请输入英文原文。');
  if(text.includes('\0'))throw new Error('原文含 NUL 控制字符，请删除后重试。');
  if(text.length>MAX_CHARS)throw new Error('单次最多 100,000 字符，请分段翻译。');
  const start=performance.now();
  const parts=Quality.pieces(text);
  const tasks=parts.filter(p=>p.kind==='translate');
  const warnings=[], changes=[];
  const addWarning=(value)=>warnings.push(value);
  let done=0, changedNumbers=0, changedTerms=0;
  let cursor=0;
  while(cursor<tasks.length){
    const batch=[];let chars=0;
    while(cursor<tasks.length&&batch.length<12&&(chars+tasks[cursor].text.length<=2200||!batch.length)){
      const part=tasks[cursor++];
      const numeric=protectNumbers?Quality.normalizeWords(part.text):{text:part.text,changes:[]};
      changedNumbers+=numeric.changes.length;
      for(const c of numeric.changes)if(changes.length<30)changes.push({type:'数字预处理',...c});
      batch.push({part,source:numeric.text});chars+=part.text.length;
    }
    const outputs=translateBatch(batch.map(x=>x.source));
    for(let j=0;j<batch.length;j++){
      const {part,source}=batch[j];
      const result=Quality.applyGlossary(part.text,outputs[j],!!industrial);
      part.result=result.text;
      changedTerms+=result.changes.length;
      for(const c of result.changes)if(changes.length<30)changes.push({type:'术语替换',...c});
      for(const warning of Quality.review(source,result.text))addWarning({...warning,segment:done+1,source:part.text.slice(0,240),output:result.text.slice(0,240)});
      done++;
    }
    emit('progress',{id,done,total:tasks.length,progress:Math.round(done*100/tasks.length)});
  }
  const output=parts.map(p=>p.kind==='literal'?p.text:p.result).join('');
  emit('result',{id,output,warningCount:warnings.length,warnings:warnings.slice(0,50),
    changedNumbers,changedTerms,changes,elapsedMs:Math.round(performance.now()-start),heapBytes:bergamot.HEAPU8.length});
}
onmessage=event=>{
  const data=event.data||{};
  if(data.type!=='translate'||state!=='ready')return;
  state='busy';
  try{runJob(data);state='ready';}
  catch(e){
    // Dispose the entire worker after an unexpected failure to safely reset WASM.
    state='failed';emit('error',{id:data.id,message:String(e&&e.message||e),recover:true});
  }
};
initialize().catch(e=>{state='failed';emit('error',{message:String(e&&e.message||e),recover:true});});
