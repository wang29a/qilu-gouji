// A single local reviewer. The server can only serve the built page and edit
// its versioned review file. It never serves arbitrary workspace paths.
import http from 'node:http';
import { readFileSync, existsSync, writeFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root=fileURLToPath(new URL('../../',import.meta.url));
const html=readFileSync(resolve(root,'apps/rust-mac/dist/配音审听.html'));
const folder=resolve(root,'apps/rust-mac/build/voice-tuning/studio');
const {rows,version}=JSON.parse(readFileSync(folder+'/review-map.json','utf8'));
const port=Number(process.env.PORT||41783);
const origin='http://127.0.0.1:'+port;
const dest=resolve(process.argv[2]||folder+'/review-'+version+'.json');
const records=new Map();
if(existsSync(dest)){
  const saved=JSON.parse(readFileSync(dest,'utf8'));
  if(saved.version!==version)throw Error('Wrong review version');
  for(const item of saved.items)records.set(item.id,item);
}
function serialize(map){
  return JSON.stringify({version,items:[...map.values()]},null,2);
}
function update({id,mark}){
  const row=rows.find(r=>r.id===id);
  if(!row)throw Error();
  const next=new Map(records);
  if(mark===null)next.delete(id);
  else{
    const {status,issues,note}=mark;
    if(!['redo','ok'].includes(status)||typeof note!=='string'||note.length>240||
      !Array.isArray(issues)||issues.length>6||issues.some(x=>!['声调','咬字','断句','音色','音量','杂音'].includes(x)))throw Error();
    next.set(id,{id,bank:row.kind,key:row.key,text:row.label,category:row.category,status,issues,note});
  }
  writeFileSync(dest+'.tmp',serialize(next),{mode:0o600});
  renameSync(dest+'.tmp',dest);
  records.clear();for(const [k,v] of next)records.set(k,v);
}
const app=http.createServer(async(req,res)=>{
  const reply=(code,body='',type='text/plain')=>{
    res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
      'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"});
    res.end(body);
  };
  if(req.headers.host!=='127.0.0.1:'+port)return reply(403);
  if(req.method==='GET'&&req.url==='/')return reply(200,html,'text/html');
  if(req.url!=='/review/'+version)return reply(404);
  if(req.method==='GET')return reply(200,serialize(records),'application/json');
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return reply(403);
  try{
    let body='';
    req.setEncoding('utf8');
    for await(const part of req){
      body+=part;if(body.length>4096)return reply(413);
    }
    update(JSON.parse(body));reply(204);
  }catch{reply(400)}
});
app.listen(port,'127.0.0.1',()=>console.log(origin,dest));
