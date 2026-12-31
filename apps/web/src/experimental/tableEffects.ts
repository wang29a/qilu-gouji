import { windSeconds } from '@gouji/table/portrait';
import { RANK_LABELS } from '@gouji/shared';
import { Container, Graphics, Sprite, Text } from 'pixi.js';
import { getBurnSweepTexture, getCardBackTexture, getPetalMoteTexture, getSoftGlowTexture, getWaterStreakTexture } from './pixiAssets.js';
import type { TableCue } from '@gouji/table/tableCues';
import { trickLayout, type TableMetrics } from '@gouji/table/tableLayout';
import { parryAt, parrySeconds } from '@gouji/table/impact';
import { makeGesture } from './gestures.js';

type Point = { x: number; y: number };
type Effect = { node: Container; age: number; duration: number; draw: (p: number) => void };
const gold = 0xffd484;
const mint = 0x77ebce;
const limit = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => 1 - (1 - limit(t)) ** 3;
const fade = (p: number) => limit(p * 9) * limit((1 - p) * 5);

function light(parent: Container, color: number) {
  const glow = new Sprite(getSoftGlowTexture());
  glow.anchor.set(0.5);
  glow.tint = color;
  parent.addChild(glow);
  return glow;
}

function alongside(m: TableMetrics, seat: number): Point {
  const a = m.seatPos[seat]!;
  // At a wide table the local seat is beside the hand, so put the
  // gesture above it instead of letting the hand cover it.
  if (seat === 0 && !m.portrait && m.handArea.h > 0)
    return { x: a.x + m.seatW * 0.56, y: m.handArea.y - 23 };
  const dx = seat === 3 ? m.topSeatW / 2 + 22 : m.seatW / 2 + 18;
  return { x: a.x + (a.x > m.width / 2 ? -dx : dx), y: a.y - (seat === 3 ? 0 : m.seatH * 0.18) };
}

export class TableEffects {
  readonly paths = new Container();
  readonly badges = new Container();
  private active: Effect[] = [];
  get running() { return this.active.length > 0; }

  private start(layer: Container, duration: number, setup: (node: Container) => Effect['draw'], delay = 0) {
    const node = new Container();
    node.eventMode = 'none';
    node.visible = false;
    layer.addChild(node);
    this.active.push({ node, age: -delay, duration, draw: setup(node) });
  }

  update(dt: number, enabled: boolean) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i]!;
      fx.age += dt;
      if (!enabled || fx.age >= fx.duration) {
        fx.node.destroy({ children: true });
        this.active.splice(i, 1);
      } else if (fx.age >= 0) {
        fx.node.visible = true;
        fx.draw(fx.age / fx.duration);
      }
    }
  }

  gesture(text: string, seat: number, metrics: TableMetrics) {
    const at = alongside(metrics, seat);
    this.start(this.badges, 1.36, node => {
      node.position.copyFrom(at);
      const animate = makeGesture(node, text);
      return p => {
        node.alpha = fade(p);
        node.scale.set((metrics.compact ? 0.77 : 1) * (0.7 + 0.3 * ease(p * 6)));
        animate(p);
      };
    });
  }

  play(cue: TableCue, viewer: number, m: TableMetrics, contact = 0) {
    if (cue.kind === 'parry') {
      const { cx, topY, totalH, maxRowW } = trickLayout(m, cue.count);
      const room = Math.max(0, (m.trickCenter.maxW - maxRowW) / 2);
      this.start(this.paths, parrySeconds, node => {
        node.position.set(cx, topY + totalH / 2);
        const tips = [-1, 1].map(side => {
          const tip = node.addChild(new Container());
          tip.scale.set(side);
          const stroke = tip.addChild(new Sprite(getBurnSweepTexture()));
          stroke.anchor.set(0.5);
          const glint = () => {
            const sp = tip.addChild(new Sprite(getWaterStreakTexture()));
            sp.anchor.set(0.5);
            sp.tint = gold;
            return sp;
          };
          return { stroke, ray: glint(), sparks: Array.from({ length: 4 }, glint) };
        });
        return p => {
          const f = parryAt(p, maxRowW, totalH, room);
          node.alpha = f.alpha;
          for (const { stroke, ray, sparks } of tips) {
            stroke.position.set(f.x, f.y);
            ray.position.copyFrom(stroke.position);
            stroke.rotation = ray.rotation = f.angle;
            stroke.setSize(f.w, f.h);
            ray.setSize(f.w * 1.26, f.h * 0.32);
            f.sparks.forEach((spark, i) => {
              const sp = sparks[i]!;
              sp.position.set(spark.x, spark.y);
              sp.setSize(spark.length, spark.length * 0.26);
              sp.rotation = spark.angle;
            });
          }
        };
      }, contact);
      return;
    }
    const offset = (s: number) => (s - viewer + 6) % 6;
    if ('from' in cue) {
      this.link(cue.kind, m.seatPos[offset(cue.from)]!, m.seatPos[offset(cue.to)]!, m);
      return;
    }
    const seat = offset(cue.seat);
    const pos = m.seatPos[seat]!;
    if (cue.kind === 'rank' || cue.kind === 'yield') {
      const rank = cue.kind === 'rank';
      const at = alongside(m, seat);
      this.start(this.badges, rank ? 1.14 : 0.68, node => {
        const plaque = new Graphics().roundRect(-15,-24,30,48,5).fill(0x512e1b)
          .roundRect(-13,-22,26,44,4).fill(rank ? 0x843921 : 0x995926).stroke({color:gold,width:1.4});
        const words = rank ? RANK_LABELS[cue.rank].split('').join('\n') : '让';
        const label = new Text({text: words, style: {fontFamily:'serif', fontWeight:'bold', fontSize:16, fill:0xffefc0}});
        label.anchor.set(0.5);
        const shine = new Sprite(getWaterStreakTexture());
        shine.anchor.set(0.5);
        shine.width = 40;
        shine.height = 6;
        shine.tint = gold;
        node.addChild(plaque, label, shine);
        return p => {
          node.position.set(at.x, at.y - 18 * (1 - ease(p * 4)));
          node.scale.set((m.compact ? 0.77 : 1) * Math.max(0.04, Math.sin(limit(p * 4) * Math.PI / 2)), m.compact ? 0.77 : 1);
          node.alpha = fade(p);
          shine.y = -22 + 44 * limit((p - 0.17) * 3);
          shine.alpha = Math.sin(limit((p - 0.17) * 3) * Math.PI);
        };
      }, rank ? contact : 0);
      return;
    }
    if (cue.kind === 'counter') {
      this.start(this.paths, 0.53, node => {
        node.position.set(m.trickCenter.x, m.trickCenter.y - 8);
        const streak = new Sprite(getWaterStreakTexture());
        streak.anchor.set(0.5);
        streak.tint = 0xffcb64;
        streak.rotation = 0.21;
        node.addChild(streak);
        return p => {
          streak.x = (0.5 - ease(p * 1.8)) * m.trickCenter.maxW * 0.45;
          streak.width = Math.min(465, m.width * 0.73) * ease(p * 3);
          streak.height = 19;
          streak.alpha = fade(p);
        };
      });
      return;
    }
    const red = cue.kind === 'point';
    this.start(this.paths, 0.53, node => {
      node.position.copyFrom(pos);
      const ink = light(node, red ? 0xc32f19 : 0x042b30);
      for (let i = 0; i < 12; i++) {
        const petal = new Sprite(getPetalMoteTexture());
        petal.anchor.set(0.5);
        petal.tint = ink.tint;
        petal.rotation = i * 2.4;
        const r = m.seatW * (0.51 + 0.21 * (i % 3));
        petal.position.set(Math.cos(petal.rotation) * r, Math.sin(petal.rotation) * r);
        petal.width = 4 + i % 6;
        petal.height = 3 + i % 4;
        node.addChild(petal);
      }
      ink.width = ink.height = m.seatW * 2.2;
      return p => {
        node.scale.set(red ? 0.48 + 0.88 * ease(p) : 1.5 - 0.98 * ease(p));
        node.alpha = 0.83 * fade(p) * (1 - p * 0.65);
      };
    }, contact);
  }

  private link(kind: 'wind' | 'duel' | 'tribute' | 'return', a: Point, b: Point, m: TableMetrics) {
    const wind = kind === 'wind';
    const tribute = kind === 'tribute' || kind === 'return';
    const color = wind || kind === 'return' ? mint : gold;
    const dx = b.x - a.x, dy = b.y - a.y;
    const bend = kind === 'duel' ? 0 : Math.min(90, Math.hypot(dx,dy) * 0.23);
    const toward = a.y + b.y < 2 * m.trickCenter.y ? 1 : -1;
    const side = (a.x + b.x < m.width ? 1 : -1) * bend * (Math.abs(dx) < Math.abs(dy) || (tribute && m.portrait) ? 1 : 0.32);
    const rise = toward * bend;
    this.start(this.paths, wind ? windSeconds : tribute ? 0.68 : 0.43, node => {
      const trail = Array.from({ length: wind ? 18 : 9 }, (_, i) => {
        const leaf = wind && i % 4 === 3;
        const sp = leaf ? new Graphics()
          .moveTo(-8,0).quadraticCurveTo(-1,-8,8,0).quadraticCurveTo(-2,8,-8,0).fill(0xffffff)
          .moveTo(-10,0).lineTo(5,-0.5).stroke({color:0x486532,width:0.8})
          : new Sprite(getWaterStreakTexture());
        if (sp instanceof Sprite) sp.anchor.set(0.5);
        sp.tint = wind && i % 4 === 3 ? (i % 8 === 3 ? 0x79deac : 0xffdb79) : color;
        node.addChild(sp);
        return sp;
      });
      const end = light(node, color);
      end.position.copyFrom(b);
      const card = tribute ? new Sprite(getCardBackTexture()) : null;
      if (card) {
        card.anchor.set(0.5);
        card.width = m.compact ? 23 : 32;
        card.height = card.width * 1.43;
        node.addChild(card);
      }
      return p => {
        node.alpha = fade(p);
        const t = limit(p * 1.36);
        const head = t * t * (3 - 2 * t);
        const wave = Math.sin(head * Math.PI);
        if (card) {
          card.position.set(a.x + dx * head + side * wave, a.y + dy * head + rise * wave);
          card.rotation = Math.sign(dx) * wave * 0.23;
        }
        end.width = end.height = m.seatW * (1.2 + p);
        end.alpha = ease((p - 0.48) * 4) * 0.8;
        for (let i = 0; i < trail.length; i++) {
          const sp = trail[i]!;
          const u = limit(head - i * 0.022);
          const arc = Math.sin(u * Math.PI);
          const leaf = wind && i % 4 === 3;
          const ripple = wind ? Math.sin(9 * u + p * 6 + i * 0.74) * 15 * arc : 0;
          sp.position.set(a.x + dx * u + side * arc, a.y + dy * u + rise * arc + ripple);
          sp.alpha = Math.sin(u * Math.PI) * (leaf ? 1 : (1 - i / trail.length) * 0.92);
          sp.width = leaf ? 17 : Math.min(97, 36 + Math.hypot(dx, dy) * 0.12);
          sp.height = leaf ? 8 : i === 0 ? 15 : wind ? 9 : 6;
          const slope = Math.PI * Math.cos(u * Math.PI);
          sp.rotation = leaf ? i + p * 8 : Math.atan2(dy + rise * slope, dx + side * slope);
        }
      };
    });
  }
}
