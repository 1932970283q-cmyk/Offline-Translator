# Windows built-in fallback (Windows PowerShell 5.1 and .NET Framework).
# All served files are explicitly allowlisted; no internet or Python needed.
$ErrorActionPreference = 'Stop'
$source = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

public static class OfflineTranslatorServer {
    static readonly Dictionary<string,string> Files = new Dictionary<string,string>(StringComparer.Ordinal) {
        {"/","index.html"},{"/index.html","index.html"},{"/app.js","app.js"},
        {"/worker.js","worker.js"},{"/quality.js","quality.js"},{"/style.css","style.css"},
        {"/engine/bergamot-translator.js","engine/bergamot-translator.js"},
        {"/engine/bergamot-translator.wasm","engine/bergamot-translator.wasm"},
        {"/model/model.enzh.intgemm.alphas.bin","model/model.enzh.intgemm.alphas.bin"},
        {"/model/lex.50.50.enzh.s2t.bin","model/lex.50.50.enzh.s2t.bin"},
        {"/model/srcvocab.enzh.spm","model/srcvocab.enzh.spm"},
        {"/model/trgvocab.enzh.spm","model/trgvocab.enzh.spm"}
    };
    const string SecurityHeaders = "Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: same-origin\r\nCache-Control: no-store\r\nConnection: close\r\n";
    static string root, host;
    static string Mime(string path) {
        if(path.EndsWith(".html")) return "text/html; charset=utf-8";
        if(path.EndsWith(".css")) return "text/css; charset=utf-8";
        if(path.EndsWith(".js")) return "application/javascript; charset=utf-8";
        if(path.EndsWith(".wasm")) return "application/wasm";
        return "application/octet-stream";
    }
    static void Header(NetworkStream stream, string status, string mime, long length) {
        byte[] data=Encoding.ASCII.GetBytes("HTTP/1.1 "+status+"\r\nContent-Type: "+mime+"\r\nContent-Length: "+length.ToString(CultureInfo.InvariantCulture)+"\r\n"+SecurityHeaders+"\r\n");
        stream.Write(data,0,data.Length);
    }
    static void Error(NetworkStream stream,string code) { Header(stream,code,"text/plain",0); }
    static string ReadHeaders(NetworkStream stream) {
        using(MemoryStream mem=new MemoryStream()){
            int suffix=0;
            while(mem.Length<16384){
                int b=stream.ReadByte();
                if(b<0) return null;
                mem.WriteByte((byte)b);
                suffix=(suffix<<8)|b;
                if(suffix==0x0d0a0d0a) return Encoding.ASCII.GetString(mem.ToArray());
            }
            return null;
        }
    }
    static void Handle(TcpClient client) {
        using(client){
            try{
                NetworkStream stream=client.GetStream();
                stream.ReadTimeout=10000;stream.WriteTimeout=60000;
                string raw=ReadHeaders(stream);if(raw==null)return;
                string[] lines=raw.Split(new string[]{"\r\n"},StringSplitOptions.None);
                string[] request=lines[0].Split(' ');
                if(request.Length!=3){Error(stream,"400 Bad Request");return;}
                bool head=request[0]=="HEAD";
                if(request[0]!="GET"&&!head){Error(stream,"405 Method Not Allowed");return;}
                string requestHost=null;
                foreach(string line in lines){
                    int sep=line.IndexOf(':');
                    if(sep>0&&line.Substring(0,sep).Equals("Host",StringComparison.OrdinalIgnoreCase)){
                        if(requestHost!=null){Error(stream,"400 Bad Request");return;}
                        requestHost=line.Substring(sep+1).Trim();
                    }
                }
                if(requestHost!=host){Error(stream,"403 Forbidden");return;}
                string key=request[1].Split('?')[0], file;
                if(!Files.TryGetValue(key,out file)){Error(stream,"404 Not Found");return;}
                string path=Path.Combine(root,file.Replace('/',Path.DirectorySeparatorChar));
                if(!File.Exists(path)){Error(stream,"404 Not Found");return;}
                using(FileStream fs=File.OpenRead(path)){
                    Header(stream,"200 OK",Mime(path),fs.Length);
                    if(!head)fs.CopyTo(stream,262144);
                }
            }catch(IOException){}catch(SocketException){}catch(ObjectDisposedException){}
        }
    }
    public static void Run(string directory) {
        root=directory;
        TcpListener listener=new TcpListener(IPAddress.Loopback,0);
        listener.Start(32);
        host="127.0.0.1:"+((IPEndPoint)listener.LocalEndpoint).Port.ToString(CultureInfo.InvariantCulture);
        string url="http://"+host+"/";
        Console.WriteLine("Offline translator: "+url);
        Console.WriteLine("Keep this window open. Close it to stop the local server.");
        try{
            try{Process.Start(new ProcessStartInfo(url){UseShellExecute=true});}
            catch(Exception){Console.WriteLine("Open the URL above manually in Chrome, Edge or Firefox.");}
            while(true){
                TcpClient client=listener.AcceptTcpClient();
                if(!ThreadPool.QueueUserWorkItem(delegate(object item){Handle((TcpClient)item);},client))client.Close();
            }
        }finally{listener.Stop();}
    }
}
'@
Add-Type -TypeDefinition $source -Language CSharp
[OfflineTranslatorServer]::Run($PSScriptRoot)
