// Join explicit runs only. Never silently mix a new build with older captures.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { paperStages, pointLabels, studyLabels, writePanelReview } from './panel-review.mjs';
import { writeRivalReview } from './rival-review.mjs';

const {positionals,values}=parseArgs({allowPositionals:true,options:{
  'android-paper':{type:'string'},'android-marks':{type:'string'},'android-points':{type:'string'},android:{type:'string'},roles:{type:'string',multiple:true},finishes:{type:'string',multiple:true},timing:{type:'string'},duels:{type:'string'},traps:{type:'string'},teams:{type:'string'},
}});
const [web,metal,...rivals]=positionals.map(dir=>resolve(dir));
const android=values.android&&resolve(values.android);
const androidPaper=values['android-paper']&&resolve(values['android-paper']);
const androidMarks=values['android-marks']&&resolve(values['android-marks']);
const androidPoints=values['android-points']&&resolve(values['android-points']);
assert([android,androidPaper,androidMarks,androidPoints].filter(Boolean).length<=1,'Android 验收只需选一份');
const teams=values.teams&&resolve(values.teams);
const traps=values.traps&&resolve(values.traps);
const duels=values.duels&&resolve(values.duels);
const timing=values.timing&&resolve(values.timing);
const roles=(values.roles??[]).map(dir=>resolve(dir));
const finishes=(values.finishes??[]).map(dir=>resolve(dir));
assert(web&&metal,'pnpm qa:review <网页验收目录> <Metal 验收目录> [AI 验收目录…] [--android <Android 验收目录> | --android-paper <Android 纸色验收目录> | --android-marks <Android 关键手验收目录> | --android-points <Android 名次与开点验收目录>] [--roles <混桌验收目录>] [--finishes <护三或接风验收目录>] [--timing <大师计时目录>] [--duels <残局复核目录>] [--traps <闷牌复核目录>] [--teams <换边复盘目录>]');
const read=(dir,name)=>JSON.parse(readFileSync(join(dir,name+'.json'),'utf8'));
assert.equal(read(web,'result').status,'PASS');
const webPanels=read(web,'panels');
// Older captures have no fixed dark paper on the daylight landscape.
const tones=['day','night','xuan'];
if (webPanels.some(row=>row.id.startsWith('ink-'))) tones.push('ink');
for (const tone of tones) assert.equal(webPanels.filter(row=>row.id.startsWith(tone+'-')).length,4,tone);
assert.equal(webPanels.length,4*tones.length);
let androidTones=0;
const study=webPanels.some(p=>p.coach);
const transfers=webPanels.some(p=>p.transfers);
const live=webPanels.some(p=>p.live);
const marks=webPanels.some(p=>p.marks);
const rewind=webPanels.some(p=>p.rewind===167);
const points=webPanels.some(p=>existsSync(join(web,p.id+'-point.png')));
const pointPages=points?Object.keys(pointLabels):[];
for(const {id} of webPanels) for(const key of Object.keys(pointLabels))
  assert.equal(existsSync(join(web,id+'-'+key+'.png')),points,'网页争点画面不齐 '+id+' '+key);
const ranks=webPanels.some(p=>existsSync(join(web,p.id+'-rank.png')));
assert(webPanels.every(p=>existsSync(join(web,p.id+'-rank.png'))===ranks),'网页名次跳转截图不全');
const keys=rewind?['marks','rewind','trial']:marks?['marks']:[];
assert(webPanels.every(p=>rewind ? p.rewind===167 : p.rewind==null),'网页改牌起点不一致');
assert(webPanels.every(p=>!!p.marks===marks),'网页关键手截图不齐');
const during=live?['opening','live']:[];
const liveLabels=['首轮回看','本轮回看'];
assert(webPanels.every(p=>!!p.live===live),'网页本轮回看截图不齐');
assert(webPanels.every(p=>!!p.transfers===transfers),'网页进还贡截图不齐');
const plans=['待交','还贡去向'];
const lessons=study?Object.keys(studyLabels):[];
assert(webPanels.every(p=>!!p.coach===study),'网页推演截图不齐');
const menus=existsSync(join(web,'menus.json')) ? web : undefined;
if (menus) assert.equal(read(menus,'menus').length,28*tones.length);
const menuLabels=['暂停','游戏','画面','声音','操作','恢复默认','退出大厅'];
assert.equal(read(metal,'panels').length,(31+lessons.length+during.length+keys.length+Number(ranks)+pointPages.length+(transfers?2:0))*tones.length,'Mac 和网页的验收范围不一致');
if (androidPoints) {
  const {status,scenes}=read(androidPoints,'result');
  assert.equal(status,'PASS');
  assert(points && ranks && study);
  assert.deepEqual(scenes,tones.map(theme=>({theme,frames:[92,104,50,107,107,82],points:[13,58],coachPoint:5})));
  androidTones=scenes.length;
}
if (androidMarks) {
  const {status,scenes}=read(androidMarks,'result');
  assert.equal(status,'PASS');
  assert(marks && rewind);
  assert.deepEqual(scenes.map(s=>s.theme),tones);
  assert(scenes.every(s=>s.marks===176 && s.keyboard===169 && s.rewind===167),'Android 关键手重打位置有误');
  androidTones=scenes.length;
}
if(android || androidPaper){
  const {status,scenes,transfers:recorded,live:holds}=read(android||androidPaper,'result');
  assert.equal(status,'PASS');
  if(android) assert(scenes.every(s=>!!s.coach===study),'Android 和网页的验收范围不一致');
  if(android) assert(scenes.every(s=>marks ? s.marks===176 && s.keyboard===169 : !s.marks),'Android 关键手的触屏或按键定位有误');
  if(android && rewind) assert(scenes.every(s=>s.rewind===167),'Android 改牌起点位置有误');
  if(android && ranks) assert(scenes.every(s=>s.rankFrame===50),'Android 名次跳转位置有误');
  androidTones=scenes.length;
  if (androidPaper) {
    assert(live && transfers);
    assert.deepEqual(scenes.map(s=>[s.scene,s.paper]),[[0,false],[1,false],[1,true],[0,'ink']]);
  }
  assert.deepEqual(scenes.map(s=>s.theme),androidTones===3?['day','night','xuan']:['day','night','xuan','ink']);
  assert.equal(!!holds,live,'Android 和网页的本轮回看验收范围不一致');
  if(live) assert.deepEqual(holds,scenes.flatMap(({theme})=>[
    {theme,id:'opening',seq:11},{theme,id:'live',seq:41},
  ]),'Android 本轮回看位置有误');
  assert.equal(!!recorded,transfers,'Android 和网页的进还贡验收范围不一致');
  if(transfers) assert.deepEqual(recorded,scenes.flatMap(({theme})=>[
    {theme,kind:'RETURN_TRIBUTE',moves:[[3,[172]],[5,[68]]]},
    {theme,kind:'SUBMIT_TRIBUTE',moves:[[3,[106]],[4,[48,49]]]},
  ]),'Android 实际收牌对象或顺序有误');
}
const reports=rivals.map(dir=>{
  const {result,status}=read(dir,'result'), data=read(dir,'cases');
  assert.equal(status,'PASS');
  assert.equal(data.summary.total,result.n);
  assert.equal(data.summary.level,result.level);
  data.summary.seedBase??=result.seedBase;
  assert.equal(data.summary.seedBase,result.seedBase);
  assert.equal(data.cases.length,result.changed.moves);
  return data;
});
const dir=resolve('artifacts/acceptance/review-'+new Date().toISOString().replaceAll(':','-'));
mkdirSync(dir,{recursive:true});
const panelPage=writePanelReview(dir,{web,metal,android,androidPaper,androidMarks,androidPoints,menus,study,transfers,live,marks,rewind});
const browser=await chromium.launch({executablePath:process.env.QA_CHROME,
  channel:existsSync(chromium.executablePath())?undefined:'chrome'});
const errors=[];
// Read the composited PNG. Both renderers can have the right tokens and still
// show a stale frame, a dimmed dialog, or a missing card texture.
async function sampleDialog(page,file,theme,stage,detailed) {
  const png=readFileSync(fileURLToPath(file)).toString('base64');
  const metalFrame=file.startsWith(pathToFileURL(metal+'/').href);
  const mobile=android||androidPaper||androidMarks||androidPoints;
  const native=metalFrame || (mobile && file.startsWith(pathToFileURL(mobile+'/').href));
  const previous=stage==='名次定位' ? readFileSync(fileURLToPath(file).replace(/-rank\.png$/,'-finish.png')).toString('base64')
    : native && stage==='重开对照'
    ? readFileSync(fileURLToPath(file).replace(/-reopened\.png$/,'-revise.png')).toString('base64') : undefined;
  const plan=transfers && plans.includes(stage);
  const checkCards=native && (stage==='改牌起点' || stage==='重打手牌');
  const menu=menuLabels.includes(stage) || stage===studyLabels.coach || plan || liveLabels.includes(stage);
  const dark=theme==='night'||theme==='ink';
  const {sample,mask}=await page.evaluate(async ({png,stage,metalFrame,dark,previous,menu,plan,detailed,checkCards,points})=>{
    const img=new Image();
    img.src='data:image/png;base64,'+png;
    await img.decode();
    const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    const {width:w,height:h}=img;
    ctx.canvas.width=w;
    ctx.canvas.height=h;
    ctx.drawImage(img,0,0);
    // Sample the same coordinates across all captures. Preserve the
    // original colours of narrow controls instead of averaging with the sky.
    const stride=Math.max(1,Math.floor(Math.min(w,h)/150));
    const rgba=ctx.getImageData(0,0,w,h).data;
    let bits='';
    for(let y=0;y<h;y+=stride) for(let x=0;x<w;x+=stride) {
      const i=4*(y*w+x),r=rgba[i],g=rgba[i+1],b=rgba[i+2];
      const paper=r>208 && g>195 && b>164 && r>b;
      const teal=g>r+10 && b>r+10 && g<86 && b<86;
      bits+=paper?'L':teal?'D':'-';
    }
    const mask={w,h,stride,bits};
    if(!detailed && !checkCards) return {mask};
    async function inspect() {
      let restored,underline;
      if(previous) {
        const original=new Image();
        original.src='data:image/png;base64,'+previous;
        await original.decode();
        if(original.width!==w || original.height!==h) throw Error('重打前后渲染尺寸不同');
        const before=document.createElement('canvas');
        before.width=w; before.height=h;
        const base=before.getContext('2d',{willReadFrequently:true});
        base.drawImage(original,0,0);
        // Compare only immutable parts of this fixture. The lake moves and
        // the exit button changes from the round report to the archive.
        function changed(x,y,width,height) {
          const a=ctx.getImageData(x,y,width,height).data;
          const b=base.getImageData(x,y,width,height).data;
          let changedPixels=0;
          for(let i=0;i<a.length;i+=4)
            if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>10) changedPixels++;
          return changedPixels;
        }
        if(stage==='名次定位') {
          // Compare the play area with the ordinary "next finish" capture.
          // Only the short rule beneath the left player's rank should differ.
          const phone=w===840 && h===1820;
          // Stop above the revision buttons. Browser focus there depends
          // on whether the user entered by touch, mouse, or keyboard.
          const margin=metalFrame ? .26 : phone ? .105 : w>=1200 ? .2 : .09;
          const [top,bottom]=metalFrame ? [.29,.64] : phone ? [.375,.53] : [.35,.65];
          const ref=base.getImageData(0,0,w,h).data;
          let x0=w,x1=0,y0=h,y1=0,count=0;
          for(let y=Math.floor(h*top);y<h*bottom;y++)
            for(let x=Math.floor(w*margin);x<w*(1-margin);x++){
              if(Math.abs(x-w/2)<w*.025) continue;
              const i=4*(y*w+x);
              if(Math.abs(rgba[i]-ref[i])+Math.abs(rgba[i+1]-ref[i+1])+Math.abs(rgba[i+2]-ref[i+2])<=12) continue;
              x0=Math.min(x,x0); x1=Math.max(x,x1);
              y0=Math.min(y,y0); y1=Math.max(y,y1); count++;
            }
          const width=x1-x0+1,height=y1-y0+1;
          underline={x0,y0,width,height,count};
          if(width<w*.065 || width>w*.36 || x1>=w*.48 || height<2 || height>7 ||
            y0<h*.48 || count<width*height*.75) throw Error('点名次后牌路不一致或缺少定位线 '+JSON.stringify(underline));
        } else {
          restored=metalFrame
            ? {score:changed(275,13,315,58),columns:changed(556,347,1080,615)}
            : {score:changed(0,0,340,105),columns:changed(75,670,687,397)};
          if(restored.score || restored.columns) throw Error('重开对照前后画面不一致 '+JSON.stringify(restored));
        }
      }
      function patch(x,y,dx,dy) {
        const data=ctx.getImageData(w*(x-dx),h*(y-dy),2*w*dx,2*h*dy).data;
        let teal=0,cream=0,blue=0;
        for(let j=0;j<data.length;j+=4){
          const r=data[j],g=data[j+1],b=data[j+2];
          if(g>r+10 && b>r+10 && g<86 && b<86) teal++;
          if(r>208 && g>195 && b>164 && r>b) cream++;
          if(b>r+25 && b>g+8) blue++;
        }
        const n=data.length/4;
        return {teal:teal/n,cream:cream/n,blue:blue/n};
      }
      if(checkCards) {
        // At 169 the opponent's cards occupy the centre. At 167 the
        // viewer leads with the six original cards at the bottom.
        const hand=metalFrame ? patch(.54,.81,.148,.06) : patch(.5,.78,.34,.06);
        const trick=metalFrame ? patch(.5,.45,.13,.068) : patch(.5,.38,.25,.04);
        const before=stage==='重打手牌';
        if (before ? hand.cream<.50 || trick.cream>.20 : hand.cream>.25 || trick.cream<.35)
          throw Error('改牌前后手牌或桌心不符 '+JSON.stringify({hand,trick}));
        return {hand,trick};
      }
      if(stage==='关键手') {
        // Four vermilion seals on the second page. Only the third row
        // (the cover at 176) should have a jade backing.
        const [r,g,b]=dark?[30,75,66]:[213,229,209];
        let selected=0, ySum=0;
        const sealRight=new Uint32Array(h);
        const bands=[];
        for(let y=0;y<h;y++) {
          let seal=0;
          for(let x=0;x<w;x++) {
            const i=(y*w+x)*4;
            if(x>w/2 && Math.abs(rgba[i]-137)+Math.abs(rgba[i+1]-59)+Math.abs(rgba[i+2]-48)<9) {
              seal++;
              sealRight[y]=x;
            }
            // The dimmed lake behind the sheet is close to, but not
            // the same colour as, the solid jade selection.
            if(Math.abs(rgba[i]-r)+Math.abs(rgba[i+1]-g)+Math.abs(rgba[i+2]-b)<4) {
              selected++; ySum+=y;
            }
          }
          if(seal<Math.min(w,h)*.028) continue;
          if(!bands.length || bands.at(-1)[1]<y-3) bands.push([y,y]);
          else bands.at(-1)[1]=y;
        }
        const rows=bands.filter(([a,b])=>b-a>Math.min(w,h)*.015);
        const cy=ySum/selected;
        if(rows.length!==4 || selected<Math.min(w,h)**2*.023 || cy<rows[2][0] || cy>rows[2][1])
          throw Error('关键手朱印或护三位置错误 '+JSON.stringify({w,h,selected,cy,rows}));
        // The fifth slot is blank on this page. Sample the actual paper
        // there, independently of the jade selection, portrait and stamp.
        const gap=(rows[3][0]-rows[0][0])/3;
        // Use the stamp edge as a reference across landscape and portrait.
        // Count a filled button, ignoring thin gold borders and the chevron.
        const buttons=rows.map(([top,bottom],n)=>{
          const right=Math.max(...sealRight.subarray(top,bottom+1));
          const y0=cy+(n-2)*gap;
          let gold=0;
          for(let y=Math.round(y0-.3*gap);y<y0+.3*gap;y++)
            for(let x=right+1;x<Math.min(w,right+3*gap);x++) {
              const i=(y*w+x)*4;
              if(rgba[i]>180 && rgba[i+1]>120 && rgba[i]-rgba[i+1]>13 && rgba[i+1]-rgba[i+2]>42) gold++;
            }
          return gold>gap*gap*.15;
        });
        return {paper:patch(.5,(cy+2*gap)/h,.14*Math.min(w,h)/w,.16*gap/h),rows,selected,cy,buttons};
      }
      if(stage==='首轮回看'||stage==='本轮回看') {
        // The active play is jade. In the four-play fixture it is at
        // bottom right. Three plays wrap on portrait screens only.
        const [r,g,b]=dark?[30,75,66]:[213,229,209];
        let area=0,xSum=0,ySum=0;
        for(let y=0;y<h;y+=3) for(let x=0;x<w;x+=3){
          const i=4*(y*w+x);
          if(Math.abs(rgba[i]-r)+Math.abs(rgba[i+1]-g)+Math.abs(rgba[i+2]-b)>=6) continue;
          area+=9;
          xSum+=x*9;
          ySum+=y*9;
        }
        const x=xSum/area/w, y=ySum/area/h;
        const correct=stage==='首轮回看'?x>.55 && y>.54 :
          w<h ? Math.abs(x-.5)<.04 && y>.54 : x>.58 && Math.abs(y-.5)<.06;
        if(!correct || area<Math.min(w,h)**2*.025)
          throw Error('本轮当前牌位置或青底不符 '+JSON.stringify({stage,w,h,area,x,y}));
        return {paper:patch(.5,.5,.18,.15),current:{area,x,y}};
      }
      if(plan) {
        // Both debts are the viewer's. Look for two distinct rank tags
        // between the totals and footer, excluding the return button.
        const [r,g,b]=dark?[229,185,112]:[20,99,82];
        const bands=[];
        for(let y=Math.ceil(h*.38);y<h*.60;y++) {
          let hits=0;
          for(let x=Math.ceil(w*.5);x<w;x++){
            const i=4*(y*w+x);
            if(Math.abs(rgba[i]-r)+Math.abs(rgba[i+1]-g)+Math.abs(rgba[i+2]-b)<15) hits++;
          }
          if(hits<=Math.max(6,Math.min(w,h)*.012)) continue;
          if(bands.at(-1)?.[1]===y-1) bands.at(-1)[1]=y;
          else bands.push([y,y]);
        }
        const tags=bands.filter(([top,bottom])=>bottom-top>=Math.min(w,h)*.025);
        if(tags.length!==2) throw Error('贡单牌点色签数量错误 '+JSON.stringify({w,h,bands}));
        return {paper:patch(.5,.5,.15,.13),tags};
      }
      // The centre of each menu includes text, switches and sometimes a
      // solid primary button. Check that the surrounding paper dominates.
      if(menu) return {paper:patch(.5,.5,.15,.13)};
      if(stage==='长轮起手'||stage==='长轮收牌') {
        const pixels=rgba;
        const last=stage==='长轮收牌', night=dark;
        const tiles=night?[[27,68,66],[18,56,57]]:[[234,221,193],[235,224,201]];
        const [r,g,b]=night?[229,185,112]:[242,204,131];
        const areas=[0,0,0,0];
        let gold=0;
        for(let y=0;y<h;y+=3) for(let x=0;x<w;x+=3) {
          const i=4*(y*w+x), q=2*Number(y>=h/2)+Number(x>=w/2);
          const matches=(r,g,b)=>Math.abs(pixels[i]-r)+Math.abs(pixels[i+1]-g)+Math.abs(pixels[i+2]-b)<12;
          if(q===3 && matches(r,g,b)) gold+=9;
          if(tiles.some(([r,g,b])=>matches(r,g,b))) areas[q]+=9;
        }
        const min=Math.min(w,h)**2*.012;
        if(areas.slice(0,last?3:4).some(a=>a<min) || (gold>=min)!==last)
          throw Error('回看分栏或收轮底色错误 '+JSON.stringify({areas,gold,min}));
        return {paper:patch(.5,.5,1/w,12/h),areas,gold};
      }
      if(stage==='抗贡'||stage==='实交') {
        // The browser puts both entries in the panel at the right edge.
        if(!metalFrame) return {paper:patch(.87,.36,.035,.045)};
        if(stage==='抗贡') {
          const face=patch(.5,.455,.020,.032);
          if(face.teal+face.cream>.93) throw Error('缺少抗贡人头像');
          return {paper:patch(.409,.455,.028,.034),face};
        }
      }
      if(stage==='下局贡单'||stage==='实交') {
        // Five obligations in the frozen deal, one vermilion seal per row.
        // Locate them in the PNG so an early fade or clipped scroll area fails.
        const pixels=rgba;
        const stamps=[];
        for(let y=0;y<h;y++) {
          let count=0;
          for(let x=Math.floor(w*.3);x<w*.49;x++){
            const i=4*(y*w+x);
            if(Math.abs(pixels[i]-137)+Math.abs(pixels[i+1]-59)+Math.abs(pixels[i+2]-48)<12) count++;
          }
          if(count<w*.012) continue;
          const prev=stamps.at(-1);
          if(!prev||y-prev.last>3) stamps.push({first:y,last:y});
          else prev.last=y;
        }
        const rows=stamps.filter(r=>r.last-r.first>=Math.min(w,h)*.018);
        if(rows.length!==5)throw Error('未完整显示五项贡单 '+w+'×'+h+' '+JSON.stringify(stamps));
        // The rule between two rows can be a full third of the gap on a
        // small screen. Use the inside margin immediately right of the seal.
        const {first,last}=rows[3];
        let edge=0;
        for(let y=first;y<=last;y++) for(let x=Math.floor(w*.3);x<w*.49;x++){
          const i=4*(y*w+x);
          if(Math.abs(pixels[i]-137)+Math.abs(pixels[i+1]-59)+Math.abs(pixels[i+2]-48)<12) edge=Math.max(edge,x);
        }
        const margin=Math.min(w,h)*.02;
        return {paper:patch((edge+margin)/w,(first+last)/2/h,margin*.48/w,(last-first)*.37/h),rows};
      }
      if(stage==='练习记录') {
        // Native has one archived round, web has two grouped attempts.
        // Stay inside the paper and clear of the frame and corner ornaments.
        if(metalFrame) return {paper:patch(.5,.453,.07,.013)};
        if(w===840 && h===1820) return {paper:patch(.5,.442,.11,.006)};
        return {paper:patch(.51,.54,.06,.043)};
      }
      const repeated=stage==='再次重打'||stage==='重开对照';
      const comparison=stage==='重打对照'||repeated;
      if(comparison||['牌路对照','领牌变化','开点变化','弃点对照','推演开点','走科对照','名次定位','两路推演','推演领牌','推演走科'].includes(stage)){
        // Locate the two ribbons on a common scan line, independent of the
        // winner. Sample the paper just above them, outside the heading.
        const pixels=rgba;
        const marks=repeated?[]:[[20,99,82],[21,84,71]];
        if(comparison) marks.push([137,59,48],[128,59,48]);
        for(let y=0;y<h*.6;y+=2){
          let left=0,right=0;
          for(let x=0;x<w;x+=3) {
            const i=4*(y*w+x);
            if(marks.some(([r,g,b])=>Math.abs(pixels[i]-r)+Math.abs(pixels[i+1]-g)+Math.abs(pixels[i+2]-b)<10)){
              if(x<w/2)left+=3;else right+=3;
            }
          }
          if(Math.min(left,right)>w*.14){
            if(!comparison){
              // New layouts reserve vermilion for an earned point. Skip
              // the native header because it shares the jade lead pigment.
              const seals=[0,0],jade=[20,99,82],red=[164,54,36];
              const colors=!points ? [red,red] : [
                stage==='弃点对照'?[68,83,90]:stage==='开点变化'||stage==='推演开点'?red:jade,jade,
              ];
              const offset=points ? (metalFrame?86:w===840&&h===1820?55:0) : 0;
              for(let j=y+offset;j<Math.min(h,y+Math.max(70,Math.min(w,h)*.16));j++){
                for(let x=0;x<w;x++){
                  const i=4*(j*w+x);
                  const side=Number(x>=w/2),[r,g,b]=colors[side];
                  if(Math.abs(pixels[i]-r)+Math.abs(pixels[i+1]-g)+Math.abs(pixels[i+2]-b)<12)
                    seals[side]++;
                }
              }
              if(!seals.every(n=>(n>105)===(stage!=='牌路对照' && stage!=='两路推演')))
                throw Error(stage+' 领牌印记不符 '+w+'×'+h+' '+JSON.stringify(seals));
              // The gutter separates the columns even on the 320 px layout.
              return {paper:patch(.5,(y+15)/h,1/w,12/h),ribbons:[left,right],seals,underline};
            }
            const inset=Math.min(w,h)*.036;
            return {paper:patch(.35,(y-inset)/h,.028,inset*.52/h),ribbons:[left,right],restored};
          }
        }
        throw Error(comparison?'缺少两条联邦胜负栏':'缺少并排的原局和重打栏');
      }
      // Leave room for the card at the centre and for the outside gold rule.
      const x=w<h ? .29 : .38;
      return {paper:patch(x,.5,.018,.032),face:patch(.5,.5,w<h?.069:.027,.045)};
    }
    return {mask,sample:await inspect()};
  },{png,stage,metalFrame,dark,previous,menu,plan,detailed,checkCards,points});
  if(checkCards) return {mask,sample};
  if(!detailed) return {mask};
  const reason=file+' '+JSON.stringify(sample);
  assert(sample.paper[dark?'teal':'cream']>(menu ? .55 : .68),'纸色不符 '+reason);
  if(stage==='确认烧牌'||stage==='横屏确认')assert(sample.face.blue>.065 && sample.face.cream>.055,'小王牌面缺失 '+reason);
  return {mask,sample};
}

// Require the same pixels to change with the paper in both landscapes.
function comparePaper({stage,files,day,night,xuan,ink}) {
  const {w,h,stride}=day;
  for(const mask of [night,xuan,ink].filter(Boolean)) {
    assert.equal(mask.w,w,stage+' 画面宽度不一致');
    assert.equal(mask.h,h,stage+' 画面高度不一致');
  }
  let changed=0;
  for(let i=0;i<day.bits.length;i++)
    if(day.bits[i]==='L' && night.bits[i]==='D' && xuan.bits[i]==='L' && (!ink || ink.bits[i]==='D')) changed++;
  const fraction=changed*stride*stride/Math.min(w,h)**2;
  return {stage,files,w,h,stride,changed,fraction};
}
try {
  const p=await browser.newPage({viewport:{width:1440,height:740},colorScheme:'light'});
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(pathToFileURL(panelPage).href);
  const paths=new Set();
  const samples=[];
  const pending=new Map(), palettes=[];
  const fits=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'页面横向溢出');
  async function check() {
    const files=await p.locator('main img').evaluateAll(imgs=>Promise.all(imgs.map(async im=>{
      await im.decode();
      if(!im.naturalWidth||im.parentNode.href!==im.currentSrc) throw Error(im.src);
      return im.src;
    })));
    assert.equal(files.length,2);
    const stage=await p.locator('#stage [aria-pressed=true]').textContent();
    const fixed=await p.locator('#fixed').isChecked();
    const platform=await p.locator('#platform [aria-pressed=true]').textContent();
    const key=platform+'/'+stage;
    const variants=platform==='Android'?androidTones:tones.length;
    const detailed=stage==='关键手' || liveLabels.includes(stage) || (transfers && plans.includes(stage)) || menuLabels.includes(stage) || Object.values(studyLabels).includes(stage) ||
      ['确认烧牌','横屏确认','长轮起手','长轮收牌','重打对照','牌路对照','领牌变化','开点变化','弃点对照','推演开点','走科对照','名次定位','再次重打','练习记录','重开对照','下局贡单','存档恢复','实交','抗贡'].includes(stage);
    for(const [side,file] of files.entries()){
      if(paths.has(file)) continue;
      paths.add(file);
      const theme=fixed ? ['xuan','night'][side] : ['day',variants===4?'ink':'night'][side];
      try {
        const {sample,mask}=await sampleDialog(p,file,theme,stage,detailed);
        if(sample) samples.push({file,theme,stage,...sample});
        const group=pending.get(key)??{stage,files:{}};
        group[theme]=mask;
        group.files[theme]=file;
        if(group.day && group.night && group.xuan && (variants===3 || group.ink)) {
          palettes.push(comparePaper(group));
          pending.delete(key);
        } else {
          pending.set(key,group);
        }
      } catch(error) {
        throw new Error(stage+' '+fileURLToPath(file)+' '+error.message,{cause:error});
      }
    }
    await fits();
  }
  await check();
  assert.equal(await p.locator('#stage [aria-pressed=true]').textContent(),'长轮收牌');
  await p.screenshot({path:join(dir,'overview.png'),fullPage:true});
  const paperMode=p.locator('#paperMode');
  await paperMode.click();
  assert.equal(await p.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(11, 42, 43)');
  await p.screenshot({path:join(dir,'overview-night.png'),fullPage:true});
  await paperMode.click();
  assert.equal(await p.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(246, 240, 226)');
  const devices=p.locator('#platform button'), tabs=p.locator('#stage button');
  const counts=[transfers?33:31,...Array(4).fill((menus?25:18)+(transfers?3:0))];
  if(android) counts.push(transfers?20:16);
  for(const i of counts.keys()) counts[i]+=lessons.length+during.length+keys.length+Number(ranks)+pointPages.length;
  if(androidPaper) counts.push(paperStages.length);
  if(androidMarks) counts.push(keys.length);
  if(androidPoints) counts.push(pointPages.length);
  assert.equal(await devices.count(),counts.length);
  for(const [i,count] of counts.entries()){
    await devices.nth(i).click();
    assert.equal(await tabs.count(),count);
    for(let j=0;j<count;j++){
      await tabs.nth(j).click();
      await check();
      await p.locator('#fixed').click();
      await check();
    }
  }
  await p.setViewportSize({width:320,height:568});
  await p.keyboard.press('ArrowRight');
  await check();
  const last=counts.at(-1);
  assert.equal(await p.locator('#count').textContent(),'1 / '+last);
  await p.keyboard.press('ArrowLeft');
  await check();
  assert.equal(await p.locator('#count').textContent(),last+' / '+last);
  const variants=counts.map((_,i)=>i<5?tones.length:androidTones);
  const fullVariants=5*tones.length+(android?androidTones:0);
  assert.equal(paths.size,counts.reduce((sum,count,i)=>sum+count*variants[i],0));
  assert.equal(pending.size,0,'同一画面的配色不完整');
  assert.equal(palettes.length,counts.reduce((a,b)=>a+b));
  writeFileSync(join(dir,'palettes.json'),JSON.stringify(palettes,null,2));
  for(const item of palettes)
    assert(item.fraction>=.01,'没有足够的明暗切换区域 '+item.stage+' '+fileURLToPath(item.files.night));
  // Five native Mac menus, optional Android pause, and the full web set.
  const commonSamples=13+lessons.length+during.length+Number(marks)+Number(ranks)+pointPages.length+(transfers?plans.length:0);
  const cardSamples=rewind ? 2*(tones.length+(androidPaper||androidPoints?0:androidTones)) : 0;
  assert.equal(samples.length,commonSamples*fullVariants+5*tones.length+(androidPaper?4:androidPoints?pointPages.length:1)*androidTones+(menus?28*tones.length:0)+cardSamples);
  writeFileSync(join(dir,'samples.json'),JSON.stringify(samples,null,2));
  // Keep whole runs from before direct practice readable. Mixed builds
  // must agree on the one actionable entry on page two.
  const keyRows=samples.filter(s=>s.stage==='关键手');
  if(keyRows.some(s=>s.buttons.some(Boolean))) for(const {buttons,file} of keyRows)
    assert.deepEqual(buttons,[false,true,false,false],'仅第 169 手应有金色重打按钮 '+fileURLToPath(file));
  console.log(panelPage);
  async function checkSequence(options,labels,image,deviceCount) {
    const page=writePanelReview(dir,{web,metal,android,...options});
    await p.goto(pathToFileURL(page).href);
    await p.setViewportSize({width:1600,height:720});
    assert.deepEqual(await tabs.allTextContents(),labels);
    await tabs.nth(1).click();
    await check();
    await p.screenshot({path:join(dir,image),fullPage:true});
    await p.setViewportSize({width:320,height:568});
    assert.equal(await devices.count(),deviceCount);
    for(const device of await devices.all()) {
      await device.click();
      for(const tab of await tabs.all()) {
        await tab.click();
        await check();
      }
    }
    console.log(page);
  }
  if(rewind) await checkSequence({androidMarks,rewind,keysOnly:true},
    ['关键手','改牌起点','重打手牌'],'key-hands.png',androidPaper||androidPoints?5:counts.length);
  if(ranks) await checkSequence({ranksOnly:true},
    ['重打对照','名次定位','再次重打'],'ranks.png',android?6:5);
  if(study) {
    const studyPage=writePanelReview(dir,{web,metal,android,studyOnly:true});
    await p.setViewportSize({width:1670,height:800});
    await p.goto(pathToFileURL(studyPage).href);
    await p.screenshot({path:join(dir,'study.png'),fullPage:true});
    await p.locator('#paperMode').click();
    await tabs.filter({hasText:'推演领牌'}).click();
    await p.locator('main img').evaluateAll(images=>Promise.all(images.map(image=>image.decode())));
    await p.screenshot({path:join(dir,'study-night.png'),fullPage:true});
    await p.setViewportSize({width:320,height:568});
    const studyFiles=new Set();
    for(const device of await devices.all()) {
      await device.click();
      assert.deepEqual(await tabs.allTextContents(),Object.values(studyLabels));
      for(const tab of await tabs.all()) {
        await tab.click();
        for(const fixed of [false,true]) {
          await p.locator('#fixed').setChecked(fixed);
          const pair=await p.locator('main img').evaluateAll(images=>Promise.all(images.map(async image=>{
            await image.decode();
            return image.currentSrc;
          })));
          for (const file of pair) {
            assert(paths.has(file));
            studyFiles.add(file);
          }
        }
      }
      await fits();
    }
    assert.equal(studyFiles.size,lessons.length*fullVariants);
    console.log(studyPage);
  }
  const rankPages=ranks?['rematch','rank']:[];
  const exports=[...rankPages,...pointPages,'finish','revise','saved','reopened','payment',...(transfers?['pending','repayment','returnPlan']:[]),...during,...keys,...lessons];
  if (menus) exports.push('pause');
  for (const only of exports) {
    const portable=writePanelReview(dir,{web,metal,android,androidPaper,androidMarks,androidPoints,menus,study,transfers,live,marks,rewind,only});
    await p.goto(pathToFileURL(portable).href);
    await p.locator('#paperMode').click();
    assert(await p.locator('html').evaluate(el=>el.classList.contains('night')));
    const embedded=await p.evaluate(async()=>{
      const seen=new Set();
      for(const button of document.querySelectorAll('#platform button')){
        button.click();
        for(const fixed of [false,true]){
          const box=document.querySelector('#fixed');
          if(box.checked!==fixed)box.click();
          for(const img of document.querySelectorAll('main img')){
            await img.decode();
            if(!img.currentSrc.startsWith('blob:') || img.currentSrc!==img.parentNode.href)
              throw Error('离线画面缺失');
            seen.add(img.currentSrc);
          }
        }
      }
      return seen.size;
    });
    // Earlier Android runs started after tribute was settled.
    const targets=(only==='payment'&&!transfers || androidPaper && !paperStages.includes(only) || androidMarks && !keys.includes(only) || androidPoints && !pointPages.includes(only)) ? 5 : counts.length;
    assert.equal(await devices.count(),targets);
    assert.equal(embedded,variants.slice(0,targets).reduce((a,b)=>a+b));
    await fits();
    if(['payment','pending','repayment','returnPlan',...during,...keys,...rankPages].includes(only)) {
      await p.setViewportSize({width:1600,height:720});
      await p.getByRole('button',{name:[...during,...keys,...rankPages].includes(only)?'Mac':'网页宽屏'}).click();
      const pair=async fixed=>{
        await p.locator('#fixed').setChecked(fixed);
        return p.locator('main img').evaluateAll(images=>Promise.all(images.map(async img=>{
          await img.decode();
          return img.currentSrc;
        })));
      };
      const normal=await pair(false);
      if (tones.length===4) {
        assert.deepEqual(await p.locator('figcaption').allTextContents(),['明湖春晓 · 亮色','明湖春晓 · 夜色']);
        await p.screenshot({path:join(dir,only+'-day.png'),fullPage:true});
      }
      const moonlit=await pair(true);
      assert.notEqual(moonlit[0],normal[0]);
      assert.equal(moonlit[1]!==normal[1],tones.length===4);
      assert.deepEqual(await p.locator('figcaption').allTextContents(),['泰山月夜 · 素笺','泰山月夜 · 暗色']);
      await p.screenshot({path:join(dir,only+'.png'),fullPage:true});
      await p.setViewportSize({width:320,height:568});
    }
  }
  if(reports.length){
    const rivalPage=writeRivalReview(dir,reports);
    const cases=reports.flatMap(report=>report.cases);
    await p.setViewportSize({width:1040,height:800});
    await p.goto(pathToFileURL(rivalPage).href);
    assert.equal(await p.locator('details').count(),cases.length);
    await p.screenshot({path:join(dir,'rivals.png')});
    await p.locator('#theme').click();
    assert.equal(await p.locator('html').getAttribute('class'),'night');
    await p.locator('#changed').check();
    assert.equal(await p.locator('details:visible').count(),cases.filter(c=>c.effect.some(Boolean)).length);
    await p.locator('#changed').uncheck();
    await p.setViewportSize({width:320,height:568});
    await p.locator('details').evaluateAll(ds=>ds.forEach(d=>d.open=true));
    await fits();
    console.log(rivalPage);
  }
  async function checkReport(name,full=true){
    for(const width of [1040,320]){
      await p.setViewportSize({width,height:710});
      for(const dark of [false,true]){
        if(await p.locator('html').evaluate(el=>el.classList.contains('night'))!==dark)await p.locator('#theme').click();
        assert.equal(await p.locator('html').evaluate(el=>el.classList.contains('night')),dark);
        await fits();
        // Let a narrow-to-wide resize and a theme change reach the
        // compositor before capturing. Buttons may have scrolled into view.
        await p.evaluate(async()=>{
          window.scrollTo(0,0);
          await document.fonts.ready;
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        });
        await p.screenshot({path:join(dir,name+'-'+width+'-'+(dark?'night':'day')+'.png'),fullPage:full});
      }
    }
  }
  for(const [i,path] of roles.entries()){
    const {status,tables}=read(path,'result');
    assert.equal(status,'PASS');
    await p.goto(pathToFileURL(join(path,'roles.html')).href);
    const lines=p.locator('tbody tr');
    assert.equal(await lines.count(),4);
    for(const [j,id] of ['baseline','rivals','allies','probe'].entries()){
      assert.equal(await lines.nth(j).locator('td').nth(1).textContent(),String(tables[id].wins));
    }
    for(const link of await p.locator('a').evaluateAll(links=>links.map(a=>a.href)))
      assert(existsSync(fileURLToPath(link)),link);
    await checkReport('roles-'+i);
  }
  for(const [i,path] of finishes.entries()){
    const result=read(path,'result');
    assert.equal(result.status,'PASS');
    const rows=readFileSync(join(path,'decisions.jsonl'),'utf8').split('\n').filter(Boolean).map(JSON.parse);
    assert.equal(rows.length,result.decisions);
    assert.equal(new Set(rows.map(r=>r.i)).size,result.dealsChanged);
    const risk=rows.filter(({previous:{result:a},candidate:{result:b}})=>
      (a.won&&!b.won) || (!a.trapped&&b.trapped) || (a.rank===1&&b.rank!==1)).length;
    await p.goto(pathToFileURL(join(path,'index.html')).href);
    if (result.suite==='wind') {
      assert.equal(await p.locator('h1').textContent(),'接风复盘');
      assert.equal(rows.filter(r=>r.wind.lastAlly).length,result.lastAlly);
      assert.deepEqual(['previous','candidate'].map(k=>rows.filter(r=>r[k].lead?.ours).length),result.ourLeads);
      for (const row of rows) {
        assert.notEqual(row.wind.recipient%2,row.seat%2);
        for (const {lead} of [row.previous,row.candidate]) {
          if (lead) assert.equal(lead.ours,lead.seat%2===row.seat%2);
        }
      }
      for (const [i,n] of result.ourLeads.entries()) {
        assert.equal(await p.locator(`section:nth-child(${i+1}) > span.good`).count(),n);
      }
      assert.equal(await p.locator('summary b.good').filter({hasText:'转胜'}).count(),result.gained);
      assert.equal(await p.locator('summary b.loss').filter({hasText:'转负'}).count(),result.lost);
    }
    for (const [filter,count] of [['turn',result.gained+result.lost],['risk',risk],['all',rows.length]]) {
      await p.locator('[data-filter='+filter+']').click();
      assert.equal(await p.locator('details:visible').count(),count);
      assert.equal(await p.locator('#empty').isVisible(),count===0);
    }
    await checkReport('finishes-'+i,false);
    await p.locator('details').evaluateAll(ds=>ds.forEach(d=>d.open=true));
    await fits();
  }
  for(const [kind,path] of Object.entries({duels,traps})) {
    if(!path) continue;
    const result=read(path,'result');
    assert.equal(result.status,'PASS');
    const rows=readFileSync(join(path,'positions.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(rows.length,result.lead+result.reply);
    assert.equal(new Set(rows.map(row=>row.i)).size,result.deals);
    const rated=rows.filter(row=>row.winning.length);
    await p.goto(pathToFileURL(join(path,'index.html')).href);
    const page=p.locator('output'),active=p.locator('article');
    if(kind==='traps'){
      assert(result.traps);
      let force=0,avoid=0,first=0;
      for(const row of rows){
        const entries=Object.entries(row.scores);
        const best=Math.max(...Object.values(row.scores));
        const optimal=entries.filter(([,value])=>value===best).map(([key])=>key);
        assert.deepEqual([...row.winning].sort(),optimal.sort());
        if(best>0)first++;
        if(optimal.length===entries.length)continue;
        if(best===2)force++;
        if(best===-1)avoid++;
      }
      assert.deepEqual([force,avoid,first],[result.force,result.avoid,result.winnable]);
      assert.equal(await page.textContent(),'1 / '+force);
      assert.equal(await p.locator('section b').last().textContent(),'能闷');
      await p.locator('[data-filter=avoid]').click();
      assert.equal(await page.textContent(),'1 / '+avoid);
      assert.equal(await p.locator('section b').last().textContent(),'后走');
      assert(await p.locator('.ways.red').isVisible());
    }else{
      assert.equal(rated.length,result.winnable);
      assert.equal(await page.textContent(),'1 / '+(result.oldMisses||rows.length));
      assert(await p.locator('[data-filter=missed]').isDisabled());
      if(result.oldMisses)assert.deepEqual(await p.locator('section b').allTextContents(),['漏招','能赢','能赢']);
    }
    for(const id of Object.keys(rows[0].plays)){
      const missed=rated.filter(row=>!row.winning.includes(row.plays[id]));
      assert.equal(missed.length,result[id+'Misses']);
    }
    await checkReport(kind);
    await p.locator('[data-filter=all]').click();
    assert.equal(await page.textContent(),'1 / '+rows.length);
    await p.keyboard.press('ArrowLeft');
    assert.equal(await page.textContent(),rows.length+' / '+rows.length);
    assert.equal(await active.getAttribute('data-seed'),String(rows.at(-1).seed));
    await p.locator('#next').click();
    assert.equal(await active.getAttribute('data-seed'),String(rows[0].seed));
    // Inspect every case at the narrowest size, including many winning plays.
    await p.evaluate(count=>{
      for(let i=0;i<count;i++){
        const article=document.querySelector('article');
        if(document.documentElement.scrollWidth>innerWidth || article.scrollWidth>article.clientWidth)
          throw Error('残局复核越界 '+article.dataset.seed);
        document.querySelector('#next').click();
      }
    },rows.length);
  }
  if (teams) {
    const result=read(teams,'result'),rows=read(teams,'changes');
    assert.equal(result.status,'PASS');
    assert.equal(result.changed,rows.length);
    assert.equal(result.n*2,result.wins[0]+result.wins[1]);
    await p.goto(pathToFileURL(join(teams,'index.html')).href);
    const legacy=await p.locator('[data-filter=turn]').count()>0;
    async function checkTeamPage(key,tag) {
      const counts=legacy?{avoid:0,force:0,turn:0,all:rows.length}:{avoid:0,force:0,gain:0,loss:0,all:rows.length};
      for(const row of rows) {
        const {seat,active}=row;
        const [next,old]=row[key];
        if(next.winner!==old.winner)counts[legacy?'turn':next.winner===seat%2?'gain':'loss']++;
        if(active.length!==2)continue;
        const other=active.find(([id])=>id!==seat)[0];
        if(old.traps[seat]===other && next.traps[seat]===null)counts.avoid++;
        if(old.traps[other]===null && next.traps[other]===seat)counts.force++;
      }
      if(legacy)assert.equal(counts.turn,result.sweeps[0]+result.sweeps[1]);
      else assert.deepEqual([counts.gain,counts.loss],key==='isolated'?result.isolated:result.sweeps);
      for(const [filter,n] of Object.entries(counts)){
        const button=p.locator('[data-filter='+filter+']');
        if(n===0 && filter!=='all'){assert(await button.isDisabled());continue;}
        await button.click();
        assert.equal(await p.locator('output').textContent(),n?'1 / '+n:'0 / 0');
      }
      await checkReport(tag);
      if(!rows.length)return;
      // Read every displayed continuation and team standing back from the offline page.
      await p.evaluate(({cases,legacy})=>{
        const ranks=['','头科','二科','三科','四科','二落','大落'];
        for(const row of cases){
          for(const details of document.querySelectorAll('details'))details.open=true;
          const columns=[...document.querySelectorAll('.lines > div')];
          if(document.querySelector('article').dataset.seed!==String(row.seed) || columns.length!==2)
            throw Error('换边复盘定位错误');
          for(const [index,column] of columns.entries()){
            const expected=row.sides[1-index];
            const screen=[...column.querySelectorAll('.turn')].map(t=>t.querySelector('b').textContent);
            if(JSON.stringify(screen)!==JSON.stringify(expected.line.map(m=>m.play)))
              throw Error('换边复盘出牌顺序错误');
            if(legacy)continue;
            const section=document.querySelectorAll('.plays section')[index];
            const places=[...section.querySelectorAll('.place')];
            const team=[row.seat,(row.seat+2)%6,(row.seat+4)%6];
            const sum=team.reduce((v,id)=>v+expected.ranks[id],0);
            const outcome=sum<=10?'联邦胜':'联邦负';
            if(!section.querySelector('small:last-of-type').textContent.startsWith(outcome+' · '+sum) ||
              places.length!==3 || places.some((el,i)=>+el.dataset.seat!==team[i] ||
                el.querySelector('span').textContent!==row.names[team[i]] ||
                el.querySelector('b').textContent!==ranks[expected.ranks[team[i]]]))
              throw Error('联邦名次不符');
          }
          if(document.documentElement.scrollWidth>innerWidth)throw Error('换边复盘窄屏越界');
          document.querySelector('#next').click();
        }
      },{cases:rows.map(({seed,names,seat,[key]:sides})=>({seed,names,seat,sides})),legacy});
      await p.locator(legacy?'summary':'.continuation summary').click();
      await checkReport(tag+'-open',rows[0][key].every(s=>s.line.length<30));
    }
    await checkTeamPage('sides','teams');
    if(result.isolated){
      for (const row of rows)assert.deepEqual(row.sides.map(s=>s.line[0]),row.isolated.map(s=>s.line[0]));
      if(rows.length>1)await p.locator('#next').click();
      const verifyLink=async title=>{
        const seed=await p.locator('article').first().evaluateAll(nodes=>nodes[0]?.dataset.seed);
        const night=await p.locator('html').evaluate(el=>el.classList.contains('night'));
        await p.locator('#alternate').click();
        await p.locator('h1').filter({hasText:title}).waitFor();
        assert.equal(await p.locator('html').evaluate(el=>el.classList.contains('night')),night);
        assert.equal(await p.locator('article').first().evaluateAll(nodes=>nodes[0]?.dataset.seed),seed);
      };
      await verifyLink('只换一手');
      await checkTeamPage('isolated','single');
      await verifyLink('换边复盘');
    }
  }
  if (timing) {
    const result=read(timing,'result');
    assert.equal(result.status,'PASS');
    await p.goto(pathToFileURL(join(timing,'index.html')).href);
    assert.equal(await p.locator('details').count(),result.stats.at(-1).changed);
    for (const key of ['max','p99','p95','p50','mean']) {
      await p.locator('[data-key='+key+']').click();
      assert.deepEqual(await p.locator('.bar strong').allTextContents(),result.stats.map(s=>s[key].toFixed(2)));
    }
    await checkReport('timing',result.stats.at(-1).changed<=30);
    await p.locator('details').evaluateAll(ds=>ds.forEach(d=>d.open=true));
    await fits();
  }
  assert.deepEqual(errors,[]);
  writeFileSync(join(dir,'result.json'),JSON.stringify({status:'PASS',web,metal,android,androidPaper,androidMarks,androidPoints,rivals,roles,finishes,timing,duels,traps,teams,images:paths.size,palettes:palettes.length,samples:samples.length},null,2));
} finally {
  await browser.close();
}
