"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SniperDuelEngine, type Hud, type Stats } from "./engine";
import "./sniper-duel.css";

const SAVE = "sniperDuel.v1";
const EMPTY: Stats = { wins: 0, bestStreak: 0, streak: 0, shots: 0, hits: 0, headshots: 0 };

function Face({ shirt, hair, skin }: { shirt: string; hair: string; skin: string }) {
  return (
    <svg viewBox="0 0 40 40" width="100%" height="100%">
      <rect width="40" height="40" fill="#cfe3f5" />
      <path d="M6 40c1-9 7-12 14-12s13 3 14 12z" fill={shirt} />
      <rect x="16" y="22" width="8" height="7" fill={skin} />
      <rect x="11" y="8" width="18" height="18" rx="4" fill={skin} />
      <path d="M10 13c0-6 4-8 10-8s10 2 10 8v2h-3l-1-4H14l-1 4h-3z" fill={hair} />
      <rect x="15" y="15" width="3" height="2" fill="#222" /><rect x="22" y="15" width="3" height="2" fill="#222" />
      <path d="M16 21h8" stroke="#a0522d" strokeWidth="1.5" />
    </svg>
  );
}

export default function Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const eng = useRef<SniperDuelEngine | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [stats, setStats] = useState<Stats>(EMPTY);
  const [muted, setMuted] = useState(false);
  const [hurt, setHurt] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  useEffect(() => {
    let saved: Stats & { muted?: boolean } = { ...EMPTY };
    try { saved = { ...EMPTY, ...JSON.parse(localStorage.getItem(SAVE) || "{}") }; } catch {}
    setStats(saved); setMuted(!!saved.muted);
    const persist = (s: Stats) => { setStats({ ...s }); try { const cur = JSON.parse(localStorage.getItem(SAVE) || "{}"); localStorage.setItem(SAVE, JSON.stringify({ ...cur, ...s })); } catch {} };
    const e = new SniperDuelEngine(canvasRef.current!, h => setHud(h), persist, saved, !!saved.muted);
    eng.current = e;
    const unlock = () => e.sfx.unlock();
    window.addEventListener("pointerdown", unlock);
    const key = (ev: KeyboardEvent) => { if (ev.code === "Space") { e.sfx.unlock(); e.fire(); } };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", key); e.dispose(); eng.current = null; };
  }, []);

  useEffect(() => {
    if (!hud?.flash) return;
    setHurt(true); const t = setTimeout(() => setHurt(false), 450); return () => clearTimeout(t);
  }, [hud?.flash]);

  const toggleMute = () => {
    const m = !muted; setMuted(m); eng.current?.setMuted(m);
    try { const cur = JSON.parse(localStorage.getItem(SAVE) || "{}"); localStorage.setItem(SAVE, JSON.stringify({ ...cur, muted: m })); } catch {}
  };

  const onDown = (ev: React.PointerEvent) => { drag.current = { id: ev.pointerId, x: ev.clientX, y: ev.clientY }; (ev.target as HTMLElement).setPointerCapture?.(ev.pointerId); };
  const onMove = (ev: React.PointerEvent) => {
    const d = drag.current; if (!d || d.id !== ev.pointerId) return;
    eng.current?.aimDrag(ev.clientX - d.x, ev.clientY - d.y); d.x = ev.clientX; d.y = ev.clientY;
  };
  const onUp = (ev: React.PointerEvent) => { if (drag.current?.id === ev.pointerId) drag.current = null; };

  const h = hud;
  const acc = stats.shots ? Math.round((stats.hits / stats.shots) * 100) : 0;
  return (
    <div className="sd-root">
      <canvas ref={canvasRef} className="sd-canvas" />
      {h?.scope && (
        <div className="sd-scope" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <div className="sd-lens" />
          <div className="sd-cross-h" /><div className="sd-cross-v" /><div className="sd-dot" />
          <div className="sd-ammo">{Array.from({ length: h.ammo }).map((_, i) => <i key={i} />)}</div>
          <div className="sd-tip">拖动瞄准 · 点 FIRE 开枪<br /><small>红色轮廓 = 掩体后的敌人，子弹能打穿集装箱</small></div>
        </div>
      )}
      {h?.scope && <button className="sd-fire" onPointerDown={e => { e.stopPropagation(); eng.current?.sfx.unlock(); eng.current?.fire(); }}>FIRE<small>开枪</small></button>}
      {hurt && <div className="sd-hurt" />}

      {h && (
        <div className="sd-hud">
          <div className="sd-left">
            <div className="sd-av"><Face shirt="#f1f1ee" hair="#2a1c14" skin="#e6b08c" /></div>
            <div className="sd-info">
              <div className="sd-name">You · 你</div>
              <div className="sd-hp"><div style={{ width: `${h.playerHp}%`, background: h.playerHp > 50 ? "#1fae3a" : h.playerHp > 25 ? "#e3a21a" : "#d83a2a" }} /><span>{h.playerHp}</span></div>
            </div>
          </div>
          <div className="sd-right">
            <div className="sd-row">
              <div className="sd-info r">
                <div className="sd-name">关卡 Stage</div>
                <div className="sd-kills">{h.stage}</div>
              </div>
              <div className="sd-av sd-medal">🎯</div>
            </div>
            <div className="sd-row">
              <div className="sd-info r">
                <div className="sd-name">{h.enemyName}</div>
                <div className="sd-hp"><div style={{ width: `${h.enemyHp}%`, background: h.enemyHp > 50 ? "#1fae3a" : h.enemyHp > 25 ? "#e3a21a" : "#d83a2a" }} /><span>{h.enemyHp}</span></div>
              </div>
              <div className="sd-av"><Face shirt="#3f8f3a" hair="#5a3a1a" skin="#d8a07a" /></div>
            </div>
          </div>
          <div className="sd-status" key={h.status}><b>{h.status}</b><small>{h.statusZh}</small></div>
        </div>
      )}
      {h?.label && (
        <div className={`sd-label ${h.label.kind}`} key={h.label.en + h.label.zh + h.label.dmg}>
          <div className="sd-label-ic"><i /></div>
          <b>{h.label.en}</b><small>{h.label.zh}{h.label.dmg ? ` -${h.label.dmg}` : ""}</small>
        </div>
      )}
      <div className="sd-tools">
        <Link href="/" className="sd-tool" aria-label="返回">‹</Link>
        <button className="sd-tool" onClick={toggleMute} aria-label="静音">{muted ? "🔇" : "🔊"}</button>
      </div>

      {(h?.phase === "win" || h?.phase === "lose") && (
        <div className="sd-modal">
          <div className="sd-card">
            <h2>{h.phase === "win" ? "胜利！VICTORY" : "你倒下了"}</h2>
            <p>{h.phase === "win" ? `击败 ${h.enemyName} · 第 ${h.stage} 关` : `坚持到第 ${h.stage} 关`}</p>
            <div className="sd-stats">
              <div><b>{stats.wins}</b><small>总胜场</small></div>
              <div><b>{stats.streak}</b><small>当前连胜</small></div>
              <div><b>{stats.bestStreak}</b><small>最佳连胜</small></div>
              <div><b>{acc}%</b><small>命中率</small></div>
            </div>
            {h.phase === "win"
              ? <button className="sd-btn" onClick={() => eng.current?.nextEnemy()}>下一个对手 ▶</button>
              : <button className="sd-btn" onClick={() => eng.current?.restart()}>马上再来（免费）</button>}
            <p className="sd-note">无限玩 · 无体力 · 无广告 · 无倒计时</p>
          </div>
        </div>
      )}
    </div>
  );
}
