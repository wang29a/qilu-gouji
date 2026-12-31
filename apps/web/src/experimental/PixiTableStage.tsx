import { heldCard, MagnifiedCard } from '../components/Table/TableFeel.js';
import { pressure, holdMs } from '@gouji/table/tableFeel';
import { isNightScene } from '@gouji/table/scenes';
import type { Card } from '@gouji/shared';
import { portraitGesture } from '@gouji/table/portrait';
import { TableEffects } from './tableEffects.js';
import { landing, LANDING_CONTACT } from '@gouji/table/motion';
import { tableCues } from '@gouji/table/tableCues';
import { canForfeitPoint } from '@gouji/engine';
import type { PlayerTableView } from '@gouji/shared';
import { Application } from 'pixi.js';
import { useEffect, useRef, useState } from 'react';
import { groupCards } from '../components/Hand/HandRows.js';
import { quickFollows } from '@gouji/table/quickFollow';
import { computeFreshBannerId } from '../components/Table/HexTableHUD.js';
import { useMotion } from '../components/ThemeSwitch.js';
import { useGameStore } from '../store/useGameStore.js';
import {
  computeSlideSelection,
  DragSlideController,
  hitTestHandCard,
  smartTapSelection,
  type ExposedCardBox,
} from '@gouji/table/handInteraction';
import { ensurePixiAssets, type SceneId } from './pixiAssets.js';
import { PixiSceneryLayer } from './sceneryLayer.js';
import {
  computeTableMetrics,
  PixiArenaLayer,
  PixiHandLayer,
  PixiSeatsLayer,
  PixiTrickLayer,
  type HandBoundsAudit,
  type RectBox,
  type TableMetrics,
} from './tableLayers.js';

export interface TableLayoutBoxes {
  seats: ReturnType<PixiSeatsLayer['getSeatBoxes']>;
  trickCards: RectBox | null;
  trickPlaque: RectBox | null;
  trickShadowOvershoot: number;
  lacquerMat: RectBox | null;
  handTopY: number | null;
}

export interface ExpTableBridge {
  ready: boolean;
  dealing: boolean;
  scene: string;
  surface: string;
  motion: boolean;
  handCount: number;
  trickCount: number;
  flightCount: number;
  renderCount: number;
  visibleCardPoints: () => { id: number; rank: string; row: number; x: number; y: number }[];
  liftedCardPoints: () => { id: number; rank: string; row: number; lift: number; x: number; y: number; topX: number; topY: number }[];
  rankVisiblePoints: (rank: string) => { id: number; x: number; y: number }[];
  inspectHandBounds: (topH?: number) => HandBoundsAudit;
  inspectLayoutBoxes: () => TableLayoutBoxes;
  triggerDeal: () => void;
  cancelDeal: () => void;
  webglLost: () => boolean;
}

declare global {
  interface Window {
    __expTable?: ExpTableBridge;
  }
}

interface PixiTableStageProps {
  view: PlayerTableView;
  onPushUndo?: (prevIds: number[]) => void;
}

function currentSceneId(): SceneId {
  const s = document.documentElement.dataset.scene;
  if (s === 'taishan' || s === 'laoshan' || s === 'autumn' || s === 'snow') return s;
  return 'minghu';
}

function currentSurfaceMode(): 'water' | 'lacquer' {
  return document.documentElement.dataset.surface === 'lacquer' ? 'lacquer' : 'water';
}

function sameIdList(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function PixiTableStage({ view, onPushUndo }: PixiTableStageProps) {
  const [zoomed, zoom] = useState<{card:Card;x:number;y:number}>();
  const hostRef = useRef<HTMLDivElement>(null);
  const selectedCardIds = useGameStore(s => s.selectedCardIds);
  const dealMatchId = useGameStore(s => s.preferences.openingDeal ? s.dealMatchId : null);
  const seq = useGameStore(s => s.seq);
  const banners = useGameStore(s => s.banners);
  const seatSignal = useGameStore(s => s.seatSignal);
  const roomSnapshot = useGameStore(s => s.roomSnapshot);
  const setSelectedCardIds = useGameStore(s => s.setSelectedCardIds);
  const motion = useMotion() && !view.soloPause?.paused && (view.watchSpeed ?? 1) === 1;

  const mutedBannerId = useRef<number | undefined>(banners[0]?.id);
  const freshId = computeFreshBannerId(banners[0]?.id, motion, mutedBannerId);
  const freshMarks = freshId ? { id: freshId, marks: banners.flatMap(b => b.marks) } : null;

  const stateRef = useRef({
    view,
    selectedCardIds,
    dealMatchId,
    seq,
    freshMarks,
    seatSignal,
    roomSnapshot,
    motion,
    setSelectedCardIds,
    onPushUndo,
  });
  stateRef.current = {
    view,
    selectedCardIds,
    dealMatchId,
    seq,
    freshMarks,
    seatSignal,
    roomSnapshot,
    motion,
    setSelectedCardIds,
    onPushUndo,
  };

  const syncFnRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    let initialized = false;
    const app = new Application();

    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const lite = navigator.hardwareConcurrency <= 4 || (memory != null && memory <= 4);
    const scenery = new PixiSceneryLayer(lite);
    let openedMatch: string | null = null;
    const effects = new TableEffects();
    let before = stateRef.current.view;
    const arena = new PixiArenaLayer();
    const seats = new PixiSeatsLayer();
    const trick = new PixiTrickLayer();
    const hand = new PixiHandLayer();
    const dragSlide = new DragSlideController();

    let metrics: TableMetrics = computeTableMetrics(window.innerWidth, window.innerHeight, false);
    let prevMeta = {
      matchId: stateRef.current.view.matchId,
      seq: stateRef.current.seq,
      actor: stateRef.current.view.turnSubState.actor,
      cardId: (stateRef.current.view.currentTrick.lastPlay ?? stateRef.current.view.currentTrick.uncontestedBurn)?.cards[0]?.id,
    };

    // Demand-driven render loop state
    let renderCount = 0;
    let dirty = true;
    let lastRenderMs = 0;
    let lastPointerAt = 0;
    let rafId = 0;
    let clockTimer = 0;

    const clearClockTimer = () => {
      if (clockTimer) {
        window.clearTimeout(clockTimer);
        clockTimer = 0;
      }
    };

    const isActiveGameplay = () =>
      effects.running || arena.hasActiveMotion ||
      seats.hasActiveMotion ||
      trick.hasActiveMotion ||
      hand.hasActiveMotion ||
      scenery.isTransitioning;

    const tick = (now: number) => {
      rafId = 0;
      if (cancelled || !initialized || document.hidden) return;

      const m = stateRef.current.motion;
      const { fps, animationRate } = useGameStore.getState().preferences;
      if (fps && lastRenderMs > 0 && now-lastRenderMs < 1000/fps - 0.8) {
        scheduleFrame();
        return;
      }
      const active = isActiveGameplay() || now - lastPointerAt < 1200;

      if (!m) {
        if (!dirty) return;
        dirty = false;
        lastRenderMs = now;
        effects.update(0, false);
        scenery.update(0);
        arena.update(0, false);
        seats.update(0, false);
        trick.update(0, metrics, false);
        hand.update(0, false);
        app.renderer.render(app.stage);
        renderCount++;
        if (window.__expTable) {
          window.__expTable.dealing = hand.isDealing;
          window.__expTable.flightCount = trick.activeFlightCount;
          window.__expTable.renderCount = renderCount;
        }
        if (seats.hasActiveClock && !clockTimer) {
          clockTimer = window.setTimeout(() => {
            clockTimer = 0;
            requestRender();
          }, 1000);
        }
        return;
      }

      // Active gameplay / pointer interaction -> 60 FPS; quiet waiting -> ~18 FPS ambient eco-cadence
      if (!dirty && !active && lastRenderMs > 0 && now - lastRenderMs < (lite ? 82 : 54)) {
        scheduleFrame();
        return;
      }

      const dt = lastRenderMs > 0 ? Math.min(0.06, Math.max(0.001, (now - lastRenderMs) / 1000)) : 1 / 60;
      lastRenderMs = now;
      dirty = false;

      const animationDt = dt * animationRate;
      effects.update(animationDt, true);
      scenery.update(dt);
      arena.update(animationDt, true);
      seats.update(animationDt, true);
      trick.update(animationDt, metrics, true);
      hand.update(animationDt, true);
      app.renderer.render(app.stage);
      renderCount++;

      if (window.__expTable) {
        window.__expTable.dealing = hand.isDealing;
        window.__expTable.flightCount = trick.activeFlightCount;
        window.__expTable.renderCount = renderCount;
      }
      scheduleFrame();
    };

    const scheduleFrame = () => {
      if (cancelled || !initialized || document.hidden || rafId) return;
      rafId = window.requestAnimationFrame(tick);
    };

    const requestRender = () => {
      dirty = true;
      scheduleFrame();
    };

    const dragState = {
      active: false,
      dragging: false,
      pointerId: -1,
      startX: 0,
      startY: 0,
      startBox: null as ExposedCardBox | null,
      baseSelected: [] as number[],
      lastSweptKey: '',
      adding: true,
      currentSelected: [] as number[],
    };

    let timer: number | undefined, magnified = false, lastHaptic = 0;
    const endHold = () => {
      clearTimeout(timer);
      if (magnified) zoom(undefined);
      magnified = false;
    };
    const resetPointer = () => {
      endHold();
      dragState.active = false;
      dragState.dragging = false;
      dragState.startBox = null;
      dragSlide.reset();
      try {
        const id = dragState.pointerId;
        if (app.canvas.hasPointerCapture(id)) app.canvas.releasePointerCapture(id);
      } catch {}
    };

    let lastSignalId = stateRef.current.seatSignal?.id ?? 0;

    const syncAll = () => {
      if (!initialized || cancelled) return;
      const st = stateRef.current;
      const v = st.view;
      const scene = currentSceneId();
      const day = !isNightScene(scene);
      // Landscape lighting and interface paper are independent.
      const lightPaper = document.documentElement.dataset.paperTone !== 'ink';
      const surface = currentSurfaceMode();
      const finished = !!v.seats[v.viewerSeat].finishRank;

      const layoutEl = host.parentElement;
      const spectatorDockEl = finished ? layoutEl?.querySelector('.exp-spectator-dock') : null;
      const spectatorDockH = spectatorDockEl ? Math.ceil(spectatorDockEl.getBoundingClientRect().height) : 0;

      metrics = computeTableMetrics(app.screen.width, app.screen.height, finished, spectatorDockH);
      if (layoutEl) {
        layoutEl.style.setProperty(
          '--exp-controls-bottom',
          `${Math.max(0, Math.round(app.screen.height - metrics.actionBarBottom))}px`
        );
        layoutEl.style.setProperty('--pile-x', metrics.trickCenter.x+'px');
        layoutEl.style.setProperty('--pile-y', metrics.trickCenter.y+'px');
        layoutEl.style.setProperty('--exp-controls-h', `${metrics.actionH}px`);
        layoutEl.style.setProperty(
          '--exp-self-right',
          `${Math.round(metrics.seatPos[0]!.x + metrics.seatW * 0.5 + 10)}px`
        );
      }
      scenery.setMotion(st.motion);
      scenery.setScene(scene, requestRender);
      // Never commit a stale swipe over a server selection, a new hand or a shortcut.
      if (dragState.active && (
        v.soloPause?.paused || before.matchId !== v.matchId || before.phase !== v.phase ||
        before.myHand.length !== v.myHand.length || before.viewerSeat !== v.viewerSeat ||
        (v.turnSubState.mustPlayFour && v.turnSubState.actor === v.viewerSeat) ||
        !sameIdList(st.selectedCardIds, dragState.currentSelected)
      )) resetPointer();

      const { actor, kind } = v.turnSubState;
      const last = v.currentTrick.lastPlay ?? v.currentTrick.uncontestedBurn;
      const duel = actor !== null && kind === 'GOUJI_OPPONENT';
      const asking = actor !== null && kind === 'BURN_WINDOW';
      if (st.dealMatchId === v.matchId && openedMatch !== v.matchId) {
        openedMatch = v.matchId;
        scenery.startDeal();
      }
      scenery.setCombatFocus(duel || asking, v.luanChanActive, pressure(v).amount);
      scenery.setTurnCalm(v.phase === 'PLAYING' && actor === v.viewerSeat);

      const focusOffset =
        v.phase === 'PLAYING' && !v.soloPause?.paused && actor !== null
          ? (actor - v.viewerSeat + 6) % 6
          : null;
      const duelPair =
        (duel || asking) && last && actor !== null
          ? {
              from: (last.seat - v.viewerSeat + 6) % 6,
              to: (actor - v.viewerSeat + 6) % 6,
              burn: asking || last.isBurn,
            }
          : null;

      arena.sync(metrics, day, surface, !last && v.phase === 'PLAYING', focusOffset, duelPair, st.motion);

      const avatars = v.seats.map((s, idx) => st.roomSnapshot?.seats[idx]?.avatar ?? s.seat);
      const isContinuous =
        prevMeta.matchId === v.matchId &&
        prevMeta.seq + 1 === st.seq &&
        prevMeta.actor !== null &&
        v.phase === 'PLAYING' &&
        !v.soloPause?.paused &&
        (v.watchSpeed ?? 1) === 1;
      const cardId = last?.cards[0]?.id;
      const played = last !== undefined && cardId !== prevMeta.cardId;

      const contact = st.motion && isContinuous && played && last
        ? landing(last.cards, last.isBurn).duration * LANDING_CONTACT : 0;
      if (st.motion && st.seq === prevMeta.seq + 1 && before.matchId === v.matchId &&
          !v.soloPause?.paused && (v.watchSpeed ?? 1) === 1) {
        const marks = st.freshMarks?.marks ?? [];
        const cues = tableCues(before, v, marks);
        seats.react(portraitGesture(v, marks, cues, contact));
        for (const cue of cues) {
          // The seat stamp already includes first place, trapped and failed burns.
          if (cue.kind === 'rank' && marks.some(mark => mark.seat === cue.seat)) continue;
          effects.play(cue, v.viewerSeat, metrics, contact);
        }
      } else if (!st.motion || before.matchId !== v.matchId || st.seq !== prevMeta.seq) {
        effects.update(0, false);
        seats.react();
      }
      before = v;

      if (isContinuous && !played && actor !== prevMeta.actor && prevMeta.actor !== null) {
        const passerOffset = (prevMeta.actor - v.viewerSeat + 6) % 6;
        const passLabel = v.seats[prevMeta.actor]?.lastActionLabel === '让牌' ? '让牌' : '过';
        if (st.motion) seats.triggerPass(passerOffset, passLabel, lightPaper);
      }

      if (!st.motion) {
        const offset = st.seatSignal ? (st.seatSignal.seat - v.viewerSeat + 6) % 6 : null;
        seats.showStaticSignal(offset, st.seatSignal?.text ?? '', lightPaper);
        lastSignalId = st.seatSignal?.id ?? 0;
      } else if (st.seatSignal && st.seatSignal.id !== lastSignalId) {
        lastSignalId = st.seatSignal.id;
        const sigOffset = (st.seatSignal.seat - v.viewerSeat + 6) % 6;
        effects.gesture(st.seatSignal.text, sigOffset, metrics);
        seats.triggerPass(sigOffset, st.seatSignal.text, lightPaper, 1.85);
      }

      seats.sync(v, metrics, avatars, lightPaper, st.freshMarks, st.motion, contact);
      trick.sync(
        v,
        metrics,
        avatars,
        { day, lightPaper, selected:st.selectedCardIds },
        st.motion,
        isContinuous,
        !!st.freshMarks?.marks.some(mark => mark.kind === 'counter'),
        id => hand.getCardCenter(id),
        (x, y, color) => {
          if (last?.isGouji || last?.isBurn) {
            arena.spawnLandingAura(x, y, color, !!last.isBurn);
          }
        }
      );
      if (layoutEl && (v.phase==='TRIBUTING' || v.phase==='RETURNING_TRIB')) {
        const box=trick.getTrickBoxes().plaque!;
        layoutEl.style.setProperty('--exchange-width',box.width+'px');
        layoutEl.style.setProperty('--exchange-height',box.height+'px');
      }
      hand.sync(v, metrics, st.selectedCardIds, st.dealMatchId, st.motion, day);

      prevMeta = { matchId: v.matchId, seq: st.seq, actor, cardId };

      window.__expTable = {
        ready: true,
        dealing: hand.isDealing,
        scene,
        surface,
        motion: st.motion,
        handCount: hand.handCount,
        trickCount: trick.visibleCardCount,
        flightCount: trick.activeFlightCount,
        renderCount,
        visibleCardPoints: () => hand.visibleCardPoints(),
        liftedCardPoints: () => hand.liftedCardPoints(),
        rankVisiblePoints: rank => hand.rankVisiblePoints(rank),
        inspectHandBounds: (topH = 44) => hand.inspectHandBounds(topH, app.screen.width, app.screen.height),
        inspectLayoutBoxes: () => {
          const trickBoxes = trick.getTrickBoxes();
          return {
            seats: seats.getSeatBoxes(),
            trickCards: trickBoxes.cards,
            trickPlaque: trickBoxes.plaque,
            trickShadowOvershoot: trickBoxes.maxShadowOvershootPx,
            lacquerMat: arena.getLacquerBox(),
            handTopY: hand.getHandTopY(),
          };
        },
        triggerDeal: () => {
          hand.triggerDeal(metrics, stateRef.current.motion);
          if (window.__expTable) window.__expTable.dealing = hand.isDealing;
          requestRender();
        },
        cancelDeal: () => {
          hand.cancelDeal();
          if (window.__expTable) window.__expTable.dealing = false;
          requestRender();
        },
        webglLost: () => {
          const gl = app.canvas.getContext('webgl2') || app.canvas.getContext('webgl');
          return gl ? gl.isContextLost() : false;
        },
      };

      clearClockTimer();
      requestRender();
    };

    syncFnRef.current = syncAll;

    const toCanvasPoint = (e: PointerEvent) => {
      const rect = app.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (dragState.active || !e.isPrimary || (e.button !== 0 && e.pointerType === 'mouse')) return;
      if (useGameStore.getState().actionState !== 'ready' || stateRef.current.view.soloPause?.paused) return;
      hand.setHovered(null);
      requestRender();
      lastPointerAt = performance.now();
      if (hand.isDealing) {
        hand.cancelDeal();
        requestRender();
      }
      const pt = toCanvasPoint(e);
      const boxes = hand.getExposedBoxes();
      const hit = hitTestHandCard(boxes, pt.x, pt.y);
      if (!hit || hit.locked) return;

      const st = stateRef.current;
      const opening = st.view.turnSubState.actor === st.view.viewerSeat && st.view.turnSubState.mustPlayFour;
      if (opening) return;

      if (e.pointerType === 'touch') {
        const card = st.view.myHand.find(c => c.id === hit.id);
        if (card) timer = window.setTimeout(() => {
          magnified = true;
          zoom(heldCard(card,e));
        }, holdMs);
      }
      dragSlide.start(hit, pt.x, pt.y);
      dragState.active = true;
      dragState.dragging = false;
      dragState.pointerId = e.pointerId;
      dragState.startX = pt.x;
      dragState.startY = pt.y;
      dragState.startBox = hit;
      dragState.baseSelected = [...st.selectedCardIds];
      dragState.lastSweptKey = String(hit.id);
      dragState.adding = !st.selectedCardIds.includes(hit.id);
      dragState.currentSelected = dragState.baseSelected;
      try {
        app.canvas.setPointerCapture(e.pointerId);
      } catch {}
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!e.isPrimary || (dragState.active && e.pointerId !== dragState.pointerId)) return;
      const pt = toCanvasPoint(e);
      scenery.setPointerNormalized(
        (pt.x / Math.max(1, app.screen.width)) * 2 - 1,
        (pt.y / Math.max(1, app.screen.height)) * 2 - 1
      );

      const boxes = hand.getExposedBoxes();
      const hit = hitTestHandCard(boxes, pt.x, pt.y);

      if (!dragState.active) {
        const nextHover = e.pointerType !== 'touch' && hit && !hit.locked ? hit.id : null;
        hand.setHovered(nextHover);
        app.canvas.style.cursor = nextHover !== null ? 'pointer' : 'default';
        if (stateRef.current.motion || nextHover !== null) {
          lastPointerAt = performance.now();
          requestRender();
        }
        return;
      }

      lastPointerAt = performance.now();
      const dist = Math.hypot(pt.x - dragState.startX, pt.y - dragState.startY);
      if (!dragState.dragging && (dist >= 7 || (hit && dragState.startBox && hit.id !== dragState.startBox.id))) {
        endHold();
        dragState.dragging = true;
      }

      if (dragState.dragging) {
        const sweptIds = dragSlide.move(boxes, pt.x, pt.y);
        const key = sweptIds.join(',');
        if (key !== dragState.lastSweptKey) {
          dragState.lastSweptKey = key;
          const lockedIds = new Set(boxes.filter(b => b.locked).map(b => b.id));
          const next = computeSlideSelection({
            baseSelectedIds: dragState.baseSelected,
            sweptIds,
            lockedIds,
            adding: dragState.adding,
            opening: false,
          });
          if (e.pointerType === 'touch' && !sameIdList(next,dragState.currentSelected) && performance.now()-lastHaptic > 36) {
            lastHaptic = performance.now();
            navigator.vibrate?.(8);
          }
          dragState.currentSelected = next;
          stateRef.current.setSelectedCardIds(next);
          requestRender();
        }
      }
    };

    const finishPointer = (e: PointerEvent, commitTap: boolean) => {
      if (!dragState.active || e.pointerId !== dragState.pointerId) return;
      lastPointerAt = performance.now();
      if (magnified) commitTap = false;
      const wasDragging = dragState.dragging;
      const startBox = dragState.startBox;
      resetPointer();
      requestRender();
      const st = stateRef.current;
      if (!sameIdList(useGameStore.getState().selectedCardIds, dragState.currentSelected)) return;
      if (wasDragging) {
        if (sameIdList(dragState.baseSelected, dragState.currentSelected)) return;
        if (commitTap) st.onPushUndo?.(dragState.baseSelected);
        else st.setSelectedCardIds(dragState.baseSelected);
      } else if (commitTap && startBox) {
        const columns = groupCards(st.view.myHand);
        const col = columns.find(c => c.rank === startBox.rank);
        const clicked = col?.cards.find(c => c.id === startBox.id);
        if (col && clicked) {
          const next = smartTapSelection({
            hand: st.view.myHand,
            columnCards: col.cards,
            clicked,
            selectedIds: st.selectedCardIds,
            mayForfeit: canForfeitPoint(st.view, st.view.viewerSeat),
            opening: st.view.turnSubState.actor === st.view.viewerSeat && st.view.turnSubState.mustPlayFour,
            locked: startBox.locked,
            responses: useGameStore.getState().preferences.smartFollow ? quickFollows(st.view, columns) : new Map(),
          });
          if (!sameIdList(next, st.selectedCardIds)) {
            st.onPushUndo?.([...st.selectedCardIds]);
            st.setSelectedCardIds(next);
          }
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => finishPointer(e, true);
    const onPointerCancel = (e: PointerEvent) => finishPointer(e, false);
    const onPointerLeave = () => {
      if (!dragState.active) {
        hand.setHovered(null);
        requestRender();
      }
    };
    const onVisibility = () => {
      if (!document.hidden) {
        lastRenderMs = 0;
        requestRender();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    let resizeObserver: ResizeObserver | null = null;
    let attrObserver: MutationObserver | null = null;

    void (async () => {
      await Promise.all([
        ensurePixiAssets(currentSceneId()),
        app.init({
          width: Math.max(1, host.clientWidth || window.innerWidth),
          height: Math.max(1, host.clientHeight || window.innerHeight),
          preference: 'webgl',
          antialias: !lite,
          resolution: Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 2),
          autoDensity: true,
          autoStart: false,
          backgroundColor: 0x062628,
          powerPreference: 'high-performance',
        }),
      ]);
      app.ticker.stop();
      initialized = true;
      if (cancelled) {
        app.destroy(true, { children: true, texture: false, textureSource: false });
        return;
      }

      app.canvas.className = 'exp-canvas';
      host.appendChild(app.canvas);
      app.stage.addChild(scenery.root, arena.root, effects.paths, seats.root, trick.root, effects.badges, hand.root);

      scenery.resize(app.screen.width, app.screen.height);
      syncAll();

      app.canvas.addEventListener('pointerdown', onPointerDown);
      app.canvas.addEventListener('pointermove', onPointerMove);
      app.canvas.addEventListener('pointerup', onPointerUp);
      app.canvas.addEventListener('pointercancel', onPointerCancel);
      app.canvas.addEventListener('lostpointercapture', onPointerCancel);
      app.canvas.addEventListener('pointerleave', onPointerLeave);
      document.addEventListener('visibilitychange', onVisibility);

      resizeObserver = new ResizeObserver(() => {
        if (cancelled || !initialized) return;
        const w = Math.max(1, host.clientWidth || window.innerWidth);
        const h = Math.max(1, host.clientHeight || window.innerHeight);
        // The spectator dock also triggers this observer when a player finishes.
        // Relayout the seats without erasing the just-started finish effect.
        if (w !== app.screen.width || h !== app.screen.height) {
          effects.update(0, false);
          app.renderer.resize(w, h);
          scenery.resize(w, h);
        }
        syncAll();
      });
      resizeObserver.observe(host);
      if (host.parentElement) {
        const dock = host.parentElement.querySelector('.exp-spectator-dock');
        if (dock) resizeObserver.observe(dock);
      }

      attrObserver = new MutationObserver(() => {
        if (resizeObserver && host.parentElement) {
          const dock = host.parentElement.querySelector('.exp-spectator-dock');
          if (dock) resizeObserver.observe(dock);
        }
        syncAll();
      });
      attrObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-scene', 'data-surface', 'data-theme', 'data-paper-tone', 'data-simple'],
      });
      if (host.parentElement) {
        attrObserver.observe(host.parentElement, { childList: true });
      }
    })();

    return () => {
      cancelled = true;
      syncFnRef.current = null;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      clearClockTimer();
      document.removeEventListener('visibilitychange', onVisibility);
      resizeObserver?.disconnect();
      attrObserver?.disconnect();
      if (initialized) {
        app.canvas.removeEventListener('pointerdown', onPointerDown);
        app.canvas.removeEventListener('pointermove', onPointerMove);
        app.canvas.removeEventListener('pointerup', onPointerUp);
        app.canvas.removeEventListener('pointercancel', onPointerCancel);
        app.canvas.removeEventListener('lostpointercapture', onPointerCancel);
        app.canvas.removeEventListener('pointerleave', onPointerLeave);
        app.destroy(true, { children: true, texture: false, textureSource: false });
      }
      clearTimeout(timer);
      delete window.__expTable;
    };
  }, []);

  useEffect(() => {
    syncFnRef.current?.();
  }, [view, selectedCardIds, dealMatchId, seq, freshId, seatSignal, roomSnapshot, motion]);

  return <><div ref={hostRef} className="exp-canvas-host" aria-label="PixiJS 实验牌桌画布" />
    {zoomed && <MagnifiedCard {...zoomed}/>}</>;
}
