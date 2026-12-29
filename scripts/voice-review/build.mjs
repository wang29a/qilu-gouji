// Build a standalone review page. Only game assets and display metadata go into it.
import { readFileSync as read, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const web = root + '/apps/web';
const native = root + '/apps/rust-mac';
const work = resolve(process.argv[2] || native + '/build/voice-tuning/studio');
const ticketPath = work + '/fixes/original-tickets.json';
const tickets = existsSync(ticketPath) ? load(ticketPath).items.filter(t=>t.status==='redo') : [];
const old = work + (tickets.length?'/fixes/before':'/before');
const current = web + '/src/assets/audio';
const file = resolve(process.argv[3] || native+'/dist/配音审听.html');
function load(path){return JSON.parse(read(path, 'utf8'))}
const b64 = path => read(path).toString('base64');
const versions = [current, old];
const names = ['唐赛儿','李清照','秦琼','吕雉','王羲之','鲁班','报牌员'];
const avatars = [9,11,6,7,8,10];
const events = ['首出','够级','反烧','开点','烧牌','烧成','烧败','被闷','抓闷','头科','接风','过牌'];
const texts = [
 '我先来吧 这手你接不接 我再烧回去 这下开点了 这把我来烧 这就烧成了 差一点啊 让你给闷了 可算闷住你了 我先走一步啦 这风我来接 过',
 '我先出一手 这手接得住吗 反烧试试看 这点开得巧 我来借个火 这火候正好 就差一点儿 这下走不成了 留你再坐会儿 我先走啦 这阵风我接了 过',
 '我打头阵 来接我这手 我再烧回来 开点了 这把我来烧 这不就成了 可惜了 这下走不成了 这回闷住了 头科归我了 这风我来接 过',
 '那我先来 对头该你了 我再烧回去 点开了 这手我来烧 这把成了 这回算漏了 让你给闷了 这张三留下吧 头科我收下了 这风我来接 过',
 '先来一笔 这手怎么接 我反烧一把 这点开得好 我来添把火 这就成了 真可惜 这回没走成 这把闷住你了 先走一步啦 我来接风 过',
 '先来个稳的 这手够硬吧 我再反烧回来 这就开点了 这把我来烧 成了 差点儿火候 这下卡住了 可算闷住了 头科，收工喽 接风交给我 过'
].map(line => line.split(' '));
const cn = '零一二三四五六七八九十';
const number = n => n<=10 ? cn[n] : (n>=20?'二':'')+'十'+(n%10?cn[n%10]:'');
const ranks = { J:'勾', Q:'圈', K:'K', A:'尖', hat:'帽', BJ:'大王', SJ:'小王' };
const terms = {alt:'一',pair:'对',hang:'挂',attach:'贴',twos:'两个二'};
function call(key) {
  let label = '', n = 1;
  const cards = [];
  for (const token of key.split(' ')) {
    if (token.startsWith('n')) {
      n = Number(token.substring(1));
      label+=number(n)+'个';
    } else if (token in terms) {
      label+=terms[token];
      if (token==='pair') n=2;
      if (token==='twos') cards.push('2','2');
    } else if (/^[BS]J\d$/.test(token)) {
      const joker=token.slice(0,2), count=Number(token[2]);
      label+='挂'+(count===2?'两':number(count))+'张'+ranks[joker];
      cards.push(...Array(count).fill(joker));
    } else {
      label+=ranks[token] || number(Number(token));
      cards.push(...Array(n).fill(token==='hat'?'A':token));
      n=1;
    }
  }
  const category = !cards.length ? '组合用词' : /attach|hang|[BS]J\d|SJ BJ/.test(key) ? '带牌' :
    key.startsWith('alt') ? '对子 · 另读' : cards.length===1 ? '单张' : cards.length===2?'对子':number(cards.length)+'张';
  return {label,cards,category};
}
const changes=load(work+'/out/changes.json');
const audio={}, rows=[], art={};
const hash=createHash('sha256');
for (const [kind,stem] of Object.entries({calls:'C',voices:'V',pass:'P'})) {
  const meta=versions.map(v=>load(v+'/'+kind+'.json'));
  audio[kind]=versions.map(v=>b64(v+'/'+kind+'.mp3'));
  hash.update(audio[kind][0]).update(JSON.stringify(meta[0]));
  const keys=Object.keys(meta[0]);
  let index=0;
  for(const key of keys){
    const count=kind==='pass'?meta[0][key].length:1;
    for(let j=0;j<count;j++){
      const id=stem+String(index+1).padStart(3,'0');
      const times=meta.map(m=>kind==='pass'?m[key][j]:m[key]);
      if (!times.every(a=>a?.length===2 && a[1]>0)) throw Error(id);
      const person=kind==='calls'||key==='narrator'?6:Number(key[0]);
      const detail=kind==='calls'?call(key):kind==='pass'?{label:key==='5'&&j===1?'我过':'过',category:'过牌 · '+(j+1)}:
        {label:texts[person][index%12],category:events[index%12]};
      const previous=changes[kind]?.[index] || '演示原声';
      const ticket=tickets.find(t=>t.id===id);
      const change=ticket?'重录':tickets.length&&previous!=='演示原声'?'原声':previous;
      const audioKey=kind==='pass'?key+':'+j:key;
      if(ticket && (ticket.key!==audioKey || ticket.bank!==kind)) throw Error('Ticket mismatch '+id);
      if(tickets.length&&!ticket&&JSON.stringify(times[0])!==JSON.stringify(times[1])) throw Error('Unexpected edit '+id);
      rows.push({kind,key:audioKey,person,id,times,change,...detail,
        previousNote:ticket?.note||ticket?.issues.join(' · ')||''});
      index++;
    }
  }
}
if(rows.length!==304 || rows.filter(r=>r.change==='演示原声').length!==5) throw Error('Review manifest drift');
const assets = existsSync(work+'/assets/avatar9.png')?work+'/assets':native+'/dist/齐鲁够级.app/Contents/Resources/assets';
for(const card of new Set(rows.flatMap(r=>r.cards||[]))){
  for(const suit of card.endsWith('J')&&card.length===2?['']:card==='K'?['H','S','D']:['H']){
    art[card+suit]=b64(assets+'/card'+card+suit+'.png');
  }
}
const data = {rows,names,avatars,audio,art,batch:tickets.map(t=>t.id),version:hash.digest('hex').slice(0,16),
 demo:b64(resolve(work,'../demo.wav'))};
const source=path=>read(here+'/'+path,'utf8');
const html=source('index.html').replace('/*STYLE*/',()=>source('style.css'))
 .replace('/*APP*/',()=>source('app.js'))
 .replace('/*DATA*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'))
 .replace('@LAKE@',()=>b64(web+'/public/minghu.webp'))
 .replace('@FONT@',()=>b64(web+'/public/ma-shan-zheng.woff2'))
 .replace('@FACES@',()=>b64(web+'/src/assets/players-scenes.webp'));
mkdirSync(dirname(file),{recursive:true});
writeFileSync(file,html);
writeFileSync(work+'/review-map.json',JSON.stringify({version:data.version,rows},null,2));
console.log(rows.length, data.version, file);
