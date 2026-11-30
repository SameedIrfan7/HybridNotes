import { createServer } from "vite";
import { cpus } from "node:os";
import { writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const page = `<!doctype html><meta charset="utf-8"><title>HybridNotes Nano benchmark</title>
<style>body{max-width:48rem;margin:8vh auto;padding:1rem;font:18px system-ui}button{padding:.7rem}pre{white-space:pre-wrap}</style>
<h1>HybridNotes Nano benchmark</h1><p>Five pairs of local study prompts. Keep this tab active until all ten responses finish.</p>
<button>Run benchmark</button><pre aria-live="polite"></pre><script type="module">
import {runAI,getOnDeviceStatus} from "/src/ai.js";
const button=document.querySelector("button"), out=document.querySelector("pre");
async function run(){
 button.disabled=true;
 const rows=[];
 try {
   const status=await getOnDeviceStatus();
   if(status!=="available") throw Error("Nano status: "+status+". Open this URL in the Chrome profile where Nano is ready.");
   for(let i=0;i<5;i++){
     const request={mode:"ONLY_ON_DEVICE",noteId:crypto.randomUUID(),prompt:"In one short sentence, explain why cells need ATP."};
     const row={};
     for(const phase of ["cold","warm"]){
       out.textContent="Pair "+(i+1)+" of 5: "+phase+" response…";
       const result=await runAI(request);
       if(result.source!=="on-device" || !result.text.trim()) throw Error("Missing on-device response");
       row[phase]=result.ms;
     }
     rows.push(row);
   }
   const browser=await navigator.userAgentData?.getHighEntropyValues(["fullVersionList"]);
   const response=await fetch("/benchmark-result",{method:"POST",body:JSON.stringify({rows,browser:browser?.fullVersionList||navigator.userAgent})});
   if(!response.ok) throw Error("Could not save results.");
   out.textContent=await response.text();
 } catch(error){out.textContent=error.message;console.warn(error);}
 finally{button.disabled=false;}
}
button.onclick=run;
if(await getOnDeviceStatus()==="available") run();
else out.textContent="Open this URL in the Chrome profile with Nano installed, then click Run benchmark.";
</script>`;
const server=await createServer({server:{host:"127.0.0.1",port:43189,strictPort:true},plugins:[{
 name:"nano-benchmark",configureServer(server){
   server.middlewares.use(async(req,res,next)=>{
     if(req.url==="/benchmark"){res.setHeader("Content-Type","text/html");return res.end(page);}
     if(req.url!=="/benchmark-result")return next();
     if(req.method!=="POST" || req.headers.origin!=="http://127.0.0.1:43189"){res.statusCode=403;return res.end();}
     try{
       let body="";for await(const chunk of req){body+=chunk;if(body.length>8192)throw Error();}
       const {rows,browser}=JSON.parse(body);
       if(rows.length!==5 || !rows.every(r=>["cold","warm"].every(k=>Number.isFinite(r[k])&&r[k]>0)))throw Error();
       const median=k=>rows.map(r=>r[k]).sort((a,b)=>a-b)[2];
       const report=JSON.stringify({device:cpus()[0].model,browser,rows,medianColdMs:median("cold"),medianWarmMs:median("warm")},null,2);
       await writeFile("nano-benchmark.local",report);
       console.log(report);res.end(report);
     }catch{res.statusCode=400;res.end("Invalid benchmark result");}
   });
 }
}]});
await server.listen();
const url="http://127.0.0.1:43189/benchmark";
console.log("Open in your Nano-ready Chrome profile:",url);
if(process.argv.includes("--open") && process.platform==="win32"){
 const chrome=[process.env.ProgramFiles,process.env["ProgramFiles(x86)"],process.env.LOCALAPPDATA].filter(Boolean)
   .map(root=>join(root,"Google","Chrome","Application","chrome.exe")).find(existsSync);
 if(chrome) spawn(chrome,[url],{detached:true,stdio:"ignore"}).unref();
}
