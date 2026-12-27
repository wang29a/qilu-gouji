import { QUICK_SIGNALS } from '@gouji/shared';
import { Container, Graphics } from 'pixi.js';

const gold = 0xffda86, ivory = 0xffefcb, jade = 0x207b74, red = 0xb74527;
const edge = {width: 1.4, color: 0x472e22};

// Bind to the six existing phrases; the same signal remains readable in
// low-motion and classic clients, without another socket message.
export function makeGesture(node: Container, text: string) {
  const base = new Graphics().circle(0, 0, 21).fill({color:0x072729, alpha:0.89})
    .circle(0, 0, 20).stroke({color:gold, width:1});
  const prop = new Graphics();
  node.addChild(base, prop);
  if (text === QUICK_SIGNALS.thanks) {
    prop.ellipse(0,9,13,2.5).fill(gold).ellipse(0,8,12,2).fill(jade)
      .moveTo(-11,-4).quadraticCurveTo(-8,19,9,4).lineTo(11,-4).fill(ivory)
      .ellipse(0,-4,11,3).fill(gold).ellipse(0,-4,9,2).fill(0xb26024);
    const steam = new Graphics();
    for (const x of [-4, 2]) steam.moveTo(x,-7).bezierCurveTo(x+5,-11,x-5,-13,x,-17).stroke({color:ivory,width:1.4});
    node.addChild(steam);
    return (p:number) => {
      prop.y = -4 * Math.sin(p*Math.PI);
      steam.y = prop.y - (p * 14 % 7);
      steam.alpha = Math.abs(Math.sin(2*Math.PI*p));
    };
  }
  if (text === QUICK_SIGNALS.steady) {
    prop.moveTo(0,11).lineTo(-16,-4).quadraticCurveTo(0,-23,16,-4).closePath().fill(ivory);
    for (let i=-3; i<=3; i++) prop.moveTo(0,12).lineTo(i*5,-13+i*i).stroke({color:0x995832,width:1});
    prop.circle(0,11,2).fill(gold).circle(4,-6,3).fill(red);
    prop.pivot.y = 10;
    prop.y = 10;
    return (p:number) => { prop.rotation = 0.37*Math.sin(p*5*Math.PI); };
  }
  if (text === QUICK_SIGNALS.burn) {
    prop.roundRect(-6,-13,12,26,2).fill(gold).roundRect(-11,-10,22,20,8).fill(red)
      .ellipse(0,0,6,10).fill(0xee7027).ellipse(0,0,3,8).fill(gold)
      .moveTo(0,12).lineTo(0,17).stroke({color:gold,width:2});
    prop.pivot.y = prop.y = -12;
    return (p:number) => { prop.rotation = 0.31*Math.sin(p*5*Math.PI)*(1-p); };
  }
  const hand = new Graphics().roundRect(-9,-7,16,14,5).fill(ivory).stroke(edge);
  for (let i=0; i<3; i++) hand.moveTo(-6+i*4,-6).lineTo(-6+i*4,-2).stroke(edge);
  hand.roundRect(-8,0,11,5,2).fill(gold).stroke(edge);
  node.addChild(hand);
  if (text === QUICK_SIGNALS.wind) {
    prop.roundRect(-15,-2,30,11,4).fill(jade).stroke({color:gold,width:1.2});
    const palm = new Graphics().roundRect(-2,-10,7,18,3).fill(ivory).stroke(edge);
    node.addChild(palm);
    return (p:number) => {
      hand.x = -4-8*Math.exp(-14*p);
      palm.x = 5+8*Math.exp(-14*p);
      palm.y = hand.y = prop.y = -4*Math.sin(p*Math.PI);
    };
  }
  const cheer = text === QUICK_SIGNALS.good;
  prop.roundRect(-13,8,26,4,2).fill(0xb9793c).stroke(edge);
  const rays = new Graphics();
  for (const sign of [-1,1]) rays.moveTo(sign*10,4).lineTo(sign*15,-2).stroke({color:gold,width:2});
  node.addChild(rays);
  return (p:number) => {
    const beat = Math.min(1, p * 1.7);
    const lift = Math.abs(Math.sin(beat * Math.PI * (cheer ? 3 : 2)));
    hand.y = -lift * (cheer ? 10 : 7);
    hand.rotation = -lift * 0.26;
    rays.alpha = beat < 1 ? 1-lift : 0;
  };
}
