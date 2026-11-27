import React, { useEffect, useRef, useState } from "react";
import {
  CANVAS_H,
  CANVAS_W,
  MAX_TURNS,
  MAX_UNDO_STEPS,
  PALETTE_COLORS,
  TURN_DURATION_MS,
  createBlankImageData,
  fillWhite,
  floodFillOnCtx,
  formatTime,
  loadImageElement,
  loadImageOntoCanvas,
  playFlipChime,
  playTone,
  renderStrokeOnCtx,
  rgbToHex
} from "../utils/canvasUtils.js";

const TOOLS = [
  { id: "brush", icon: "🖌️", label: "Brush", title: "Brush (B)" },
  { id: "marker", icon: "🖍️", label: "Marker", title: "Highlighter Marker (M)" },
  { id: "eraser", icon: "🧽", label: "Eraser", title: "Eraser (E)" },
  { id: "fill", icon: "🪣", label: "Fill", title: "Fill Bucket (G)" },
  { id: "eyedropper", icon: "💧", label: "Pick", title: "Eyedropper (I)" }
];

export default function GameView({
  mode,
  room,
  mySlot,
  localGame,
  getServerNow,
  soundEnabled,
  onToggleSound,
  onCommitOnlineTurn,
  onFallbackOnlineTurn,
  onCommitLocalTurn,
  onRevealLocalTurn,
  onLeave
}) {
  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const currentPointsRef = useRef([]);
  const preStrokeRef = useRef(null);
  const turnBaseRef = useRef(null);
  const undoStackRef = useRef([]);
  const redoStackRef = useRef([]);
  const activeRenderedTurnRef = useRef(0);
  const committingRef = useRef(false);
  const lastBeepSecRef = useRef(null);

  const [tool, setTool] = useState("brush");
  const [lastDrawTool, setLastDrawTool] = useState("brush");
  const [color, setColor] = useState("#17161c");
  const [size, setSize] = useState(8);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const [flipping, setFlipping] = useState(false);
  const [bannerText, setBannerText] = useState("");
  const [turnLeftMs, setTurnLeftMs] = useState(TURN_DURATION_MS);
  const [totalLeftMs, setTotalLeftMs] = useState(600_000);

  const isLocal = mode === "local";
  const currentTurn = isLocal ? localGame.currentTurn : room.game.currentTurn;
  const maxTurns = isLocal ? localGame.maxTurns : room.maxTurns || MAX_TURNS;
  const activeSlot = isLocal ? localGame.activeSlot : room.game.activeSlot;
  const p1Name = isLocal ? localGame.p1Name : room.players?.p1?.name || "Player 1";
  const p2Name = isLocal ? localGame.p2Name : room.players?.p2?.name || "Player 2";
  const isMyTurn = isLocal ? !localGame.awaitingReveal : activeSlot === mySlot;
  const activePlayerName = activeSlot === "p1" ? p1Name : p2Name;

  function getCtx() {
    return canvasRef.current?.getContext("2d", { willReadFrequently: true });
  }

  function syncUndoCounts() {
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
  }

  function persistWipSnapshot() {
    if (isLocal || !room?.code || !isMyTurn || !canvasRef.current) return;
    try {
      sessionStorage.setItem(
        `flipcanvas_wip_${room.code}_${currentTurn}`,
        canvasRef.current.toDataURL("image/png")
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  function pushUndoSnapshot() {
    const ctx = getCtx();
    if (!ctx) return;
    const snap = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
    undoStackRef.current.push(snap);
    if (undoStackRef.current.length > MAX_UNDO_STEPS) {
      undoStackRef.current.splice(1, 1);
    }
    redoStackRef.current = [];
    syncUndoCounts();
    persistWipSnapshot();
  }

  function finishActiveStroke() {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    preStrokeRef.current = null;
    currentPointsRef.current = [];
    pushUndoSnapshot();
  }

  function triggerFlipReveal(message) {
    playFlipChime(soundEnabled);
    setFlipping(false);
    requestAnimationFrame(() => setFlipping(true));
    setBannerText(message);
  }

  useEffect(() => {
    if (!bannerText) return;
    const t = setTimeout(() => setBannerText(""), 3200);
    return () => clearTimeout(t);
  }, [bannerText]);

  // Sync canvas whenever turn or active turn ownership changes
  useEffect(() => {
    let cancelled = false;
    const ctx = getCtx();
    if (!ctx) return;

    if (!isMyTurn) {
      isDrawingRef.current = false;
      if (activeRenderedTurnRef.current !== -currentTurn) {
        activeRenderedTurnRef.current = -currentTurn;
        fillWhite(ctx);
        turnBaseRef.current = null;
        undoStackRef.current = [];
        redoStackRef.current = [];
        syncUndoCounts();
      }
      return;
    }

    if (activeRenderedTurnRef.current === currentTurn) return;
    activeRenderedTurnRef.current = currentTurn;
    committingRef.current = false;
    lastBeepSecRef.current = null;

    async function loadTurnCanvas() {
      if (isLocal) {
        await loadImageOntoCanvas(ctx, localGame.latestImageData);
        if (cancelled) return;
        const base = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
        turnBaseRef.current = base;
        undoStackRef.current = [base];
        redoStackRef.current = [];
        syncUndoCounts();
        triggerFlipReveal(
          currentTurn === 1
            ? `${activePlayerName}'s Turn! You have 1 minute.`
            : `Turn ${currentTurn}: ${activePlayerName}'s Turn!`
        );
        return;
      }

      const wipKey = `flipcanvas_wip_${room.code}_${currentTurn}`;
      const wipData = sessionStorage.getItem(wipKey);
      const prevTurnNum = currentTurn - 1;
      const prevSnapshot = prevTurnNum >= 1 ? room.turns?.[prevTurnNum]?.imageData : null;

      if (wipData) {
        await loadImageOntoCanvas(ctx, wipData);
        if (cancelled) return;
        let baseData;
        if (prevSnapshot) {
          const baseImg = await loadImageElement(prevSnapshot);
          if (cancelled) return;
          const tmp = document.createElement("canvas");
          tmp.width = CANVAS_W;
          tmp.height = CANVAS_H;
          tmp.getContext("2d").drawImage(baseImg, 0, 0, CANVAS_W, CANVAS_H);
          baseData = tmp.getContext("2d").getImageData(0, 0, CANVAS_W, CANVAS_H);
        } else {
          baseData = createBlankImageData();
        }
        turnBaseRef.current = baseData;
        undoStackRef.current = [baseData, ctx.getImageData(0, 0, CANVAS_W, CANVAS_H)];
        redoStackRef.current = [];
      } else if (prevSnapshot) {
        await loadImageOntoCanvas(ctx, prevSnapshot);
        if (cancelled) return;
        const base = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
        turnBaseRef.current = base;
        undoStackRef.current = [base];
        redoStackRef.current = [];
      } else {
        fillWhite(ctx);
        const base = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
        turnBaseRef.current = base;
        undoStackRef.current = [base];
        redoStackRef.current = [];
      }

      syncUndoCounts();
      triggerFlipReveal(
        currentTurn === 1
          ? "Turn 1: Start the painting! You have 1 minute."
          : `Turn ${currentTurn}: Canvas flipped! Add your twist!`
      );
    }

    loadTurnCanvas();
    return () => {
      cancelled = true;
    };
  }, [isMyTurn, currentTurn, isLocal]);

  // Countdown tick loop
  useEffect(() => {
    function tick() {
      if (isLocal) {
        if (localGame.awaitingReveal) {
          setTurnLeftMs(TURN_DURATION_MS);
          setTotalLeftMs(localGame.totalRemainingMs);
          return;
        }
        const tLeft = Math.max(0, localGame.turnEndsAt - Date.now());
        const elapsed = Math.max(0, TURN_DURATION_MS - tLeft);
        const totLeft = Math.max(0, localGame.totalRemainingMs - elapsed);
        setTurnLeftMs(tLeft);
        setTotalLeftMs(totLeft);

        if (tLeft > 0 && tLeft <= 5000) {
          const sec = Math.ceil(tLeft / 1000);
          if (sec !== lastBeepSecRef.current) {
            lastBeepSecRef.current = sec;
            playTone(soundEnabled, sec === 1 ? 880 : 660, 0.08, "sine", 0.05);
          }
        }

        if ((tLeft <= 0 || totLeft <= 0) && !committingRef.current) {
          committingRef.current = true;
          finishActiveStroke();
          const img = canvasRef.current.toDataURL("image/png");
          onCommitLocalTurn(img, tLeft);
        }
        return;
      }

      if (!room?.game) return;
      const now = getServerNow();
      const tLeft = Math.max(0, room.game.turnEndsAt - now);
      const totLeft = Math.max(0, room.game.gameEndsAt - now);
      setTurnLeftMs(tLeft);
      setTotalLeftMs(totLeft);

      if (isMyTurn && tLeft > 0 && tLeft <= 5000) {
        const sec = Math.ceil(tLeft / 1000);
        if (sec !== lastBeepSecRef.current) {
          lastBeepSecRef.current = sec;
          playTone(soundEnabled, sec === 1 ? 880 : 660, 0.08, "sine", 0.05);
        }
      }

      if (isMyTurn && (tLeft <= 0 || totLeft <= 0) && !committingRef.current) {
        committingRef.current = true;
        finishActiveStroke();
        const img = canvasRef.current.toDataURL("image/png");
        onCommitOnlineTurn(img, "timer");
      } else if (!isMyTurn && now >= room.game.turnEndsAt + 4000 && !committingRef.current) {
        committingRef.current = true;
        onFallbackOnlineTurn().finally(() => {
          committingRef.current = false;
        });
      }
    }

    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [isLocal, localGame, room, isMyTurn, soundEnabled]);

  function handleSelectTool(nextTool) {
    setTool(nextTool);
    if (nextTool === "brush" || nextTool === "marker") {
      setLastDrawTool(nextTool);
    }
  }

  function handleSelectColor(hex) {
    setColor(hex);
    if (tool === "eraser" || tool === "eyedropper") {
      setTool(lastDrawTool || "brush");
    }
  }

  function handleUndo() {
    if (!isMyTurn || undoStackRef.current.length <= 1) return;
    const ctx = getCtx();
    const current = undoStackRef.current.pop();
    redoStackRef.current.push(current);
    ctx.putImageData(undoStackRef.current[undoStackRef.current.length - 1], 0, 0);
    syncUndoCounts();
    persistWipSnapshot();
  }

  function handleRedo() {
    if (!isMyTurn || redoStackRef.current.length === 0) return;
    const ctx = getCtx();
    const next = redoStackRef.current.pop();
    undoStackRef.current.push(next);
    ctx.putImageData(next, 0, 0);
    syncUndoCounts();
    persistWipSnapshot();
  }

  function handleResetTurn() {
    if (!isMyTurn || !turnBaseRef.current) return;
    const ctx = getCtx();
    ctx.putImageData(turnBaseRef.current, 0, 0);
    pushUndoSnapshot();
  }

  function handleFlipEarly() {
    if (!isMyTurn || committingRef.current) return;
    committingRef.current = true;
    finishActiveStroke();
    const img = canvasRef.current.toDataURL("image/png");
    if (isLocal) {
      onCommitLocalTurn(img, turnLeftMs);
    } else {
      onCommitOnlineTurn(img, "early-flip");
    }
  }

  function getCanvasPoint(evt) {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: ((evt.clientX - rect.left) / rect.width) * CANVAS_W,
      y: ((evt.clientY - rect.top) / rect.height) * CANVAS_H
    };
  }

  function handlePointerDown(evt) {
    if (!isMyTurn || committingRef.current) return;
    evt.preventDefault();
    const ctx = getCtx();
    const pt = getCanvasPoint(evt);

    if (tool === "eyedropper") {
      const px = Math.max(0, Math.min(CANVAS_W - 1, Math.floor(pt.x)));
      const py = Math.max(0, Math.min(CANVAS_H - 1, Math.floor(pt.y)));
      const data = ctx.getImageData(px, py, 1, 1).data;
      handleSelectColor(rgbToHex(data[0], data[1], data[2]));
      return;
    }

    if (tool === "fill") {
      floodFillOnCtx(ctx, Math.floor(pt.x), Math.floor(pt.y), color);
      pushUndoSnapshot();
      return;
    }

    canvasRef.current.setPointerCapture(evt.pointerId);
    isDrawingRef.current = true;
    currentPointsRef.current = [pt];
    preStrokeRef.current = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
    renderStrokeOnCtx(ctx, preStrokeRef.current, currentPointsRef.current, { tool, color, size });
  }

  function handlePointerMove(evt) {
    if (!isDrawingRef.current || !isMyTurn) return;
    const pt = getCanvasPoint(evt);
    const pts = currentPointsRef.current;
    const last = pts[pts.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) < 1.2) return;
    pts.push(pt);
    renderStrokeOnCtx(getCtx(), preStrokeRef.current, pts, { tool, color, size });
  }

  function handlePointerUp(evt) {
    if (!isDrawingRef.current) return;
    if (canvasRef.current?.hasPointerCapture?.(evt.pointerId)) {
      canvasRef.current.releasePointerCapture(evt.pointerId);
    }
    finishActiveStroke();
  }

  // Keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e) {
      if (!isMyTurn) return;
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      const map = { b: "brush", m: "marker", e: "eraser", g: "fill", i: "eyedropper" };
      const mapped = map[e.key.toLowerCase()];
      if (mapped) handleSelectTool(mapped);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMyTurn, lastDrawTool]);

  const timerUrgency = turnLeftMs <= 5000 ? "danger" : turnLeftMs <= 15000 ? "warning" : "";
  const dotSize = Math.max(4, Math.min(28, size * 0.65));

  return (
    <main id="game-view" className="view active game-layout">
      <header className="game-hud">
        <div className="hud-left">
          <span className="badge badge-neutral">
            {isLocal ? "LOCAL PASS & PLAY" : `ROOM ${room.code}`}
          </span>
          <div className="turn-pill">
            Turn <strong>{currentTurn}</strong> / {maxTurns}
          </div>
        </div>

        <div className="hud-players">
          <div className={`hud-player ${activeSlot === "p1" ? "active" : ""}`}>
            <span className="player-dot p1" />
            <span>{p1Name + (!isLocal && mySlot === "p1" ? " (You)" : "")}</span>
          </div>
          <span className="hud-arrow">&harr;</span>
          <div className={`hud-player p2 ${activeSlot === "p2" ? "active" : ""}`}>
            <span className="player-dot p2" />
            <span>{p2Name + (!isLocal && mySlot === "p2" ? " (You)" : "")}</span>
          </div>
        </div>

        <div className="hud-timers">
          <div className={`timer-box primary ${timerUrgency}`}>
            <span className="timer-label">Turn</span>
            <strong>{formatTime(turnLeftMs)}</strong>
          </div>
          <div className="timer-box">
            <span className="timer-label">Total Left</span>
            <strong>{formatTime(totalLeftMs)}</strong>
          </div>
          <button
            className="icon-btn"
            type="button"
            title="Toggle Sound"
            onClick={onToggleSound}
          >
            {soundEnabled ? "🔊" : "🔇"}
          </button>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            onClick={() => {
              if (window.confirm("Leave this game session?")) onLeave();
            }}
          >
            Exit
          </button>
        </div>
      </header>

      <div className="workspace">
        <aside className={`toolbar ${!isMyTurn ? "disabled" : ""}`}>
          <div className="tool-section">
            <span className="tool-heading">Tools</span>
            <div className="tool-grid">
              {TOOLS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  title={item.title}
                  className={`tool-btn ${tool === item.id ? "active" : ""}`}
                  onClick={() => handleSelectTool(item.id)}
                >
                  <span>{item.icon}</span>
                  <small>{item.label}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="tool-section">
            <div className="size-header">
              <span className="tool-heading">Size</span>
              <span className="size-value">{size}px</span>
            </div>
            <div className="size-row">
              <input
                type="range"
                min={2}
                max={60}
                value={size}
                onChange={(e) => setSize(Number(e.target.value))}
              />
              <span
                className="brush-preview-dot"
                style={{
                  width: `${dotSize}px`,
                  height: `${dotSize}px`,
                  backgroundColor: tool === "eraser" ? "#ffffff" : color,
                  border:
                    tool === "eraser" || color.toLowerCase() === "#ffffff"
                      ? "1.5px solid #cbd5e1"
                      : "none"
                }}
              />
            </div>
          </div>

          <div className="tool-section">
            <div className="size-header">
              <span className="tool-heading">Colors</span>
              <input
                id="custom-color-input"
                type="color"
                value={color}
                title="Custom Color"
                onChange={(e) => handleSelectColor(e.target.value)}
              />
            </div>
            <div className="color-palette">
              {PALETTE_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  className={`color-swatch ${color.toLowerCase() === hex ? "active" : ""}`}
                  style={{ backgroundColor: hex }}
                  onClick={() => handleSelectColor(hex)}
                />
              ))}
            </div>
          </div>

          <div className="tool-section tool-actions">
            <div className="action-pair">
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                title="Undo (Ctrl+Z)"
                disabled={undoCount <= 1}
                onClick={handleUndo}
              >
                Undo
              </button>
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                title="Redo (Ctrl+Y)"
                disabled={redoCount === 0}
                onClick={handleRedo}
              >
                Redo
              </button>
            </div>
            <button className="btn btn-ghost btn-sm btn-full" type="button" onClick={handleResetTurn}>
              Reset My Turn
            </button>
            <button className="btn btn-accent btn-full" type="button" onClick={handleFlipEarly}>
              Done &amp; Flip Now
            </button>
          </div>
        </aside>

        <section className="stage-wrap">
          {bannerText && (
            <div className="turn-banner">
              <span>{bannerText}</span>
            </div>
          )}

          <div
            className={`canvas-flip-card ${flipping ? "flipping" : ""}`}
            onAnimationEnd={() => setFlipping(false)}
          >
            <canvas
              ref={canvasRef}
              id="paint-canvas"
              width={CANVAS_W}
              height={CANVAS_H}
              style={{ cursor: tool === "eyedropper" ? "copy" : "crosshair" }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            />

            {!isMyTurn && (
              <div className="curtain-overlay">
                <div className="curtain-content">
                  <div className="curtain-icon">🙈</div>
                  <h2>
                    {isLocal
                      ? `Pass Device to ${activePlayerName}!`
                      : `${activePlayerName}'s Turn — No Peeking!`}
                  </h2>
                  <p>
                    {isLocal ? (
                      <>
                        No peeking! Hand the screen to <strong>{activePlayerName}</strong> and tap
                        the button below to flip the canvas.
                      </>
                    ) : (
                      <>
                        The canvas is hidden while <strong>{activePlayerName}</strong> paints. It
                        will flip to you when their 1-minute timer ends.
                      </>
                    )}
                  </p>
                  <div className="curtain-timer">
                    <span>{isLocal ? "01:00" : formatTime(turnLeftMs)}</span>
                    <small>until canvas flips</small>
                  </div>
                  {isLocal && (
                    <div>
                      <button
                        className="btn btn-primary btn-lg"
                        type="button"
                        onClick={onRevealLocalTurn}
                      >
                        I&apos;m Ready — Flip Canvas to Me!
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
