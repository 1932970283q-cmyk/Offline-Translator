'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const src=$('src'),dst=$('dst'),go=$('go'),cancel=$('cancel'),clear=$('clear'),sample=$('sample'),
    retry=$('retry'),copy=$('copy'),save=$('save'),industrial=$('industrial'),numbers=$('numbers'),
    status=$('status'),dot=$('status-dot'),progress=$('progress'),count=$('count'),
    elapsed=$('elapsed'),summary=$('summary'),tag=$('quality-tag'),details=$('details'),
    changes=$('changes'),changesTitle=$('changes-title'),changesList=$('changes-list');
  const LIMIT=100000;
  let worker=null,state='loading',active=0,sequence=0,watchdog=null;
  const sampleText='Export the distribution chart and apply the filter.\nThe noise floor failed at the temple mic station.\nDisable ANC before measuring the microphone response.\nYield dropped below the lower spec limit after retest.\nOne hundred and twenty three units passed.\nSet the torque to 0.25 N·m, not 2.5 N·m.';
  function setStatus(message,kind,percent){
    status.textContent=message;dot.className='dot '+kind;
    progress.hidden=percent===null||percent===undefined;
    if(!progress.hidden)progress.value=percent;
  }
  function controls(){
    const busy=state==='busy';
    src.readOnly=busy;industrial.disabled=numbers.disabled=busy;
    go.disabled=state!=='ready'||!src.value.trim()||src.value.length>LIMIT||src.value.includes('\0');
    clear.disabled=sample.disabled=busy;
    cancel.hidden=!busy;retry.hidden=state!=='error';
    copy.disabled=save.disabled=busy||!dst.value;
    count.textContent=src.value.length.toLocaleString('zh-CN')+' / 100,000';
  }
  function clearTimer(){if(watchdog!==null){clearTimeout(watchdog);watchdog=null;}}
  function resetTimer(){clearTimer();watchdog=setTimeout(()=>fail('引擎长时间未响应。可点击“重启引擎”后重试。'),120000);}
  function stopWorker(){clearTimer();if(worker){worker.terminate();worker=null;}active=0;}
  function resetResult(){
    dst.value='';elapsed.textContent='';summary.textContent='翻译后自动比对数字与部分计量单位。';
    tag.textContent='待翻译';tag.className='flag neutral';
    details.replaceChildren();changes.hidden=true;changes.open=false;changesList.replaceChildren();
  }
  function fail(message){
    stopWorker();state='error';setStatus(message,'error',null);controls();
  }
  function init(message='正在启动离线引擎…'){
    stopWorker();state='loading';setStatus(message,'loading',0);controls();
    if(location.protocol==='file:'){fail('请使用压缩包中的 start-chrome.bat 或 server.py 启动，而不是直接双击 HTML。');return;}
    if(typeof Worker!=='function'){fail('浏览器不支持 Web Worker，请使用新版 Chrome / Edge / Firefox。');return;}
    try{
      const w=new Worker('worker.js');worker=w;resetTimer();
      w.onerror=event=>{if(worker===w){event.preventDefault();fail('后台引擎出错：'+(event.message||'未知错误'));}};
      w.onmessageerror=()=>{if(worker===w)fail('后台通信失败，请重启引擎。');};
      w.onmessage=event=>{
        if(worker!==w)return;
        const m=event.data||{};
        if(m.type==='loading'&&state==='loading'){resetTimer();setStatus(m.message,'loading',m.progress);}
        else if(m.type==='ready'&&state==='loading'){
          clearTimer();state='ready';setStatus('已就绪 · 离线翻译','ready',null);controls();
        }else if(m.type==='progress'&&state==='busy'&&m.id===active){
          resetTimer();setStatus('正在翻译… '+m.done+' / '+m.total+' 段','busy',m.progress);
        }else if(m.type==='result'&&state==='busy'&&m.id===active){
          clearTimer();state='ready';active=0;renderResult(m);
          setStatus('翻译完成 · 引擎已就绪','ready',null);controls();
        }else if(m.type==='error'&&(m.id===undefined||m.id===active)){
          fail('离线引擎出错：'+m.message);
        }
      };
    }catch(e){fail('无法启动后台引擎：'+e.message);}
  }
  function renderResult(m){
    dst.value=m.output;elapsed.textContent=(m.elapsedMs/1000).toFixed(2)+' 秒';
    const n=m.warningCount||0;
    tag.className='flag '+(n?'warn':'pass');
    tag.textContent=n?'发现 '+n+' 项待核查':'未发现所检数字/单位差异';
    summary.textContent=n?'请比对以下原文和译文。提示不代表一定翻错。':'已完成有限的数字、常见单位和上下限规则检查，仍需人工核对。';
    for(const w of m.warnings||[]){
      const box=document.createElement('div');box.className='warning';
      const heading=document.createElement('strong');heading.textContent='第 '+w.segment+' 段 · '+w.type+'：'+w.message;box.append(heading);
      for(const line of [('原文：'+w.source),('译文：'+w.output),...(w.expected!==undefined?['原文检测值：'+w.expected+'；译文检测值：'+w.actual]:[])]){
        const p=document.createElement('p');p.textContent=line;box.append(p);
      }
      details.append(box);
    }
    if(n>(m.warnings||[]).length){
      const p=document.createElement('p');p.textContent='仅展示前 50 项；另有 '+(n-m.warnings.length)+' 项待核查。';details.append(p);
    }
    const total=(m.changedNumbers||0)+(m.changedTerms||0);
    if(total){
      changes.hidden=false;changesTitle.textContent='查看优化记录（数字 '+m.changedNumbers+' 项；术语 '+m.changedTerms+' 项）';
      for(const c of m.changes||[]){const li=document.createElement('li');li.textContent=c.type+'：'+c.from+' → '+c.to;changesList.append(li);}
      if(total>m.changes.length){const li=document.createElement('li');li.textContent='仅展示前 30 项。';changesList.append(li);}
    }
  }
  function onInput(){
    if(state==='busy')return;
    resetResult();controls();
    if(state==='ready'){
      if(src.value.includes('\0'))setStatus('原文包含 NUL 控制字符，请删除后再翻译。','error',null);
      else if(src.value.length>LIMIT)setStatus('单次最多 100,000 字符，请分段翻译。','error',null);
      else setStatus('已就绪 · 离线翻译','ready',null);
    }
  }
  function start(){
    if(state!=='ready'||go.disabled||!worker)return;
    resetResult();state='busy';active=++sequence;controls();
    setStatus('正在翻译…','busy',0);resetTimer();
    try{worker.postMessage({type:'translate',id:active,text:src.value,industrial:industrial.checked,protectNumbers:numbers.checked});}
    catch(e){fail('提交翻译失败：'+e.message);}
  }
  src.addEventListener('input',onInput);
  industrial.addEventListener('change',onInput);numbers.addEventListener('change',onInput);
  sample.addEventListener('click',()=>{if(state!=='busy'){src.value=sampleText;onInput();src.focus();}});
  clear.addEventListener('click',()=>{if(state!=='busy'){src.value='';onInput();src.focus();}});
  go.addEventListener('click',start);
  src.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();start();}});
  cancel.addEventListener('click',()=>{if(state==='busy'){resetResult();init('已取消。正在重新加载离线引擎…');}});
  retry.addEventListener('click',()=>init());
  copy.addEventListener('click',async()=>{
    if(!dst.value)return;
    try{
      if(!navigator.clipboard)throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(dst.value);
      setStatus('译文已复制','ready',null);
    }catch(e){
      dst.focus();dst.select();
      let ok=false;try{ok=document.execCommand('copy');}catch(_){}
      setStatus(ok?'译文已复制':'自动复制失败，已选中译文，请按 Ctrl+C。','ready',null);
    }
  });
  save.addEventListener('click',()=>{
    if(!dst.value)return;
    const url=URL.createObjectURL(new Blob(['\uFEFF',dst.value],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='translation.txt';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  init();
})();
