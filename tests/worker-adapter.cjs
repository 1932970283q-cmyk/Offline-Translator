// Test adapter: execute unchanged browser worker source in a real Node
// worker thread with an XHR shim pointed only at the local HTTP server.
const {parentPort,workerData}=require('node:worker_threads');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const context=vm.createContext({
  console,performance,setTimeout,clearTimeout,TextDecoder,TextEncoder,
  location:{href:workerData.base+'worker.js',protocol:'http:'},
  navigator:{languages:['en-US']},onmessage:null,
  postMessage:m=>parentPort.postMessage(m),
  XMLHttpRequest:class{
    open(method,url){this.method=method;this.url=url;}
    send(){
      const url=new URL(this.url,workerData.base);
      if(url.origin!==new URL(workerData.base).origin){this.onerror();return;}
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),this.timeout||60000);
      fetch(url,{method:this.method,signal:controller.signal}).then(async r=>{
        this.status=r.status;this.response=await r.arrayBuffer();this.onload();
      }).catch(e=>{if(e.name==='AbortError')this.ontimeout();else this.onerror();}).finally(()=>clearTimeout(timer));
    }
  },
  importScripts(...names){for(const n of names)vm.runInContext(fs.readFileSync(path.join(root,n),'utf8'),context,{filename:n});}
});
context.self=context;
parentPort.on('message',data=>context.onmessage({data}));
vm.runInContext(fs.readFileSync(path.join(root,'worker.js'),'utf8'),context,{filename:'worker.js'});
