import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { getMistRibbonTexture, getPetalMoteTexture, getSoftGlowTexture, getWaterStreakTexture, type SceneId } from './pixiAssets.js';

const sin = Math.sin;
const pulse = (x:number) => Math.max(0, sin(x * Math.PI));
type Animate = (time: number, gust: number) => void;

// The painted scenes share a 425 × 239 design grid. Attach details to this
// grid, not the viewport: portrait cropping can hide a landmark completely.
export class Landscape {
  readonly root = new Container();
  private steps: Animate[] = [];
  private scene?: SceneId;

  set(scene: SceneId, texture: Texture, lite: boolean) {
    if (this.scene === scene) return;
    this.scene = scene;
    this.root.removeChildren().forEach(child => child.destroy({children:true}));
    this.steps = [];
    if (lite) return;
    const sprite = (tex:Texture, x:number,y:number,w:number,h:number,color:number) => {
      const sp = new Sprite(tex);
      sp.anchor.set(0.5);
      sp.position.set(x,y);
      sp.width = w;
      sp.height = h;
      sp.tint = color;
      this.root.addChild(sp);
      return sp;
    };
    const moon = scene === 'taishan';
    const sea = scene === 'laoshan';
    const snow = scene === 'snow';
    const lake = scene === 'minghu';
    if (moon || sea) {
      for (let i=0; i<3; i++) {
        const cloud = sprite(getMistRibbonTexture(),0,moon ? 51 + i*7 : 22 + i*6,132+i*31,15+i*5, moon ? 0x174052 : 0xfffef2);
        this.steps.push(t => {
          cloud.x = moon ? 94 + sin(t*0.12 + i*0.38)*99 : ((t*3.5+i*215)%680) - 125;
          cloud.alpha = (moon ? 0.55 : 0.44) + 0.09*sin(t*0.08+i);
        });
      }
    }
    if (moon) {
      // A rigid hull pivots about the waterline; the shore and reflection stay put.
      const bob = new Container();
      const hull = new Sprite(texture);
      hull.width = 425;
      hull.height = 239;
      const cut = new Graphics().poly([55,178,61,178,65,171,85,171,88,176,94,176,90,186,61,186]).fill(0xffffff);
      bob.addChild(hull,cut);
      hull.mask = cut;
      bob.pivot.set(75,184);
      this.root.addChild(bob);
      const flame = sprite(getSoftGlowTexture(),88,176,10,11,0xffac39);
      this.steps.push(t=>{
        bob.position.set(75,184+0.53*sin(t*1.7));
        bob.rotation = 0.023*sin(t*1.3);
        flame.y = bob.y-8+13*bob.rotation;
        flame.alpha = 0.6 + 0.17*sin(6.3*t)+0.10*sin(11*t);
      });
    }
    if (lake || sea) {
      for(let i=0;i<3;i++){
        const bird = new Container();
        const wings = [-1,1].map(side=>{
          const g = new Graphics().moveTo(0,0).quadraticCurveTo(2,-3.2,6,-2.1)
            .quadraticCurveTo(3,-2,0,1).fill(lake ? 0x203e46 : 0xfdfdf2);
          g.scale.x = side;
          bird.addChild(g);
          return g;
        });
        bird.scale.set(0.59+i*0.09);
        this.root.addChild(bird);
        this.steps.push(t=>{
          const u = ((t + 3) % 22) / 12;
          bird.position.set(u*510-25-i*10, (sea ? 94 : 121) - 17*sin(4*u) + i*3.4 + 2*sin(t*1.6+i));
          bird.alpha = 0.91*pulse(u);
          for(const wing of wings) wing.scale.y = 0.19 + 0.82*sin(t*(lake ? 10 : 4.5)+i);
        });
      }
    }
    if (lake) {
      for(const [x,y,l] of [[81,13,65],[89,9,51],[119,10,62],[148,2,35],[37,71,63],[365,50,38],[374,52,32]] as const) {
        const strand = new Graphics().moveTo(0,0).quadraticCurveTo(-4,l/2,1,l)
          .stroke({color:0x76802c,width:0.45});
        for(let j=1;j<13;j++){
          const u=j/13, a=-7*u+8*u*u, b=u*l;
          const sign=j%2 ? 1 : -1;
          strand.moveTo(a,b).quadraticCurveTo(a+sign*4,b+1,a+sign*1.8,b+7)
            .quadraticCurveTo(a+sign*0.7,b+3,a,b).fill(j%2 ? 0x789c32 : 0x92b937);
        }
        strand.position.set(x,y);
        strand.alpha = x>300 ? 0.44 : 0.76;
        this.root.addChild(strand);
        this.steps.push((t,gust)=>{strand.rotation = -0.05 + (0.045+0.08*gust)*sin(t*1.43+x*0.11);});
      }
      for(let i=0;i<4;i++){
        const y=129+i*9;
        const petal=sprite(getPetalMoteTexture(),0,0,6,3.8,0xff9dbe);
        const ring = new Graphics().ellipse(0,0,13,2.5).stroke({color:0xfff9dc,width:0.7});
        this.root.addChild(ring);
        this.steps.push(t=>{
          const u=(t/6+i*0.25)%1, f=Math.min(1,u/0.69);
          const x=294+i*22+13*sin(f*6+i);
          petal.position.set(x,y-62*(1-f));
          petal.rotation=5*f;
          petal.alpha=pulse(u);
          ring.position.set(x,y);
          ring.scale.set(0.1+Math.max(0,u-0.69)*3.5);
          ring.alpha=0.84*pulse((u-0.69)/0.31);
        });
      }
    }
    if(sea || moon){
      for(let i=0;i<8;i++){
        const sp=sprite(getWaterStreakTexture(),0,0,30,2.5,sea ? 0xf8ffff : 0xffdc83);
        this.steps.push(t=>{
          const u=(t*0.32+i*0.31)%1;
          sp.position.set(sea ? 40+i*12-u*10 : 64+i*4, sea ? 162+i*6+u*6 : 183+u*4);
          sp.width=(sea ? 19 : 8)*(0.6+u);
          sp.rotation=sea ? 0.22 : 0;
          sp.alpha=(sea ? 0.8 : 0.49)*pulse(u);
        });
      }
    }
    if(snow){
      for(let i=0;i<3;i++){
        const lamp=sprite(getSoftGlowTexture(),380+i*14,94,24,30,0xff9827);
        this.steps.push(t=>{lamp.alpha=0.46+0.08*sin(3*t+i)+0.08*sin(t*0.13);});
      }
      for(let i=0;i<11;i++){
        const flake=sprite(getPetalMoteTexture(),0,0,2.4,2.8,0xffffff);
        this.steps.push(t=>{
          const u=(t/8+i*0.021)%1;
          flake.position.set(360+(i*17%62)+7*u,73+u*u*420);
          flake.alpha=pulse(Math.min(1,u*2.7));
        });
      }
    }
    if(scene==='autumn'){
      const wash=sprite(getSoftGlowTexture(),95,39,357,265,0xffb04e);
      this.steps.push((t,gust)=>{wash.alpha=0.18+0.07*sin(t*0.16)+gust*0.12;});
      for(let i=0;i<7;i++){
        const leaf=new Graphics().poly([0,-5,1,-2,3,-3,2,0,5,0,1,3,0,5,-1,2,-5,0,-2,-1,-3,-3,-1,-2])
          .fill(i%2?0xcf4123:0xe98122);
        this.root.addChild(leaf);
        this.steps.push(t=>{
          const p=(t/12+i*0.038)%1;
          leaf.position.set(18+i*13+p*175+9*sin(17*p+i),21+142*p+15*sin(12*p+i));
          leaf.rotation=i+t*1.6;
          leaf.scale.set(0.7*sin(4*t+i),0.65);
          leaf.alpha=0.92*pulse(p);
        });
      }
    }
  }

  update(bg:Sprite,time:number,gust:number,alpha:number){
    this.root.position.set(bg.x-bg.width/2,bg.y-bg.height/2);
    this.root.scale.set(bg.width/425,bg.height/239);
    this.root.alpha=alpha;
    for(const step of this.steps) step(time,gust);
  }
}
