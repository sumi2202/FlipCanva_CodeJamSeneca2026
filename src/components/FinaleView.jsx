import React, { useEffect, useRef, useState } from "react";
import {
  CANVAS_H,
  CANVAS_W,
  exportAsJpg,
  exportFramedKeepsake,
  exportTurnCollageImage,
  fillWhite,
  loadImageOntoCanvas,
  playFinishChord,
  triggerDownload
} from "../utils/canvasUtils.js";

export default function FinaleView({
  summary,
  soundEnabled,
  onSaveToGallery,
  onBackToLobby
}) {
  const previewRef = useRef(null);
  const turns = summary?.turns || [];
  const [activeIdx, setActiveIdx] = useState(Math.max(0, turns.length - 1));
  const [isReplaying, setIsReplaying] = useState(false);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    playFinishChord(soundEnabled);
    setActiveIdx(Math.max(0, turns.length - 1));
    setIsReplaying(false);
    setFeedback("");
  }, [summary]);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const item = turns[activeIdx];
    if (!item) {
      fillWhite(ctx);
      return;
    }
    loadImageOntoCanvas(ctx, item.imageData);
  }, [activeIdx, turns]);

  useEffect(() => {
    if (!isReplaying || turns.length === 0) return;
    const timer = setInterval(() => {
      setActiveIdx((prev) => {
        if (prev + 1 >= turns.length) {
          setIsReplaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 850);
    return () => clearInterval(timer);
  }, [isReplaying, turns.length]);

  function getFinalImageUrl() {
    if (turns.length > 0) return turns[turns.length - 1].imageData;
    return previewRef.current.toDataURL("image/png");
  }

  function handleToggleReplay() {
    if (turns.length === 0) return;
    if (isReplaying) {
      setIsReplaying(false);
      return;
    }
    setActiveIdx(0);
    setIsReplaying(true);
  }

  async function handleCopyClipboard() {
    try {
      const imgUrl = getFinalImageUrl();
      const canvas = document.createElement("canvas");
      canvas.width = CANVAS_W;
      canvas.height = CANVAS_H;
      const ctx = canvas.getContext("2d");
      await loadImageOntoCanvas(ctx, imgUrl);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setFeedback("Copied PNG to clipboard!");
    } catch {
      setFeedback("Clipboard image copy isn't supported in this browser—use Download PNG instead.");
    }
  }

  const activeTurn = turns[activeIdx];
  const isFinal = activeIdx === turns.length - 1;

  return (
    <main id="finale-view" className="view active">
      <div className="finale-shell">
        <header className="finale-header">
          <div>
            <span className="badge badge-accent">Painting Complete</span>
            <h1>Your FlipCanvas Masterpiece</h1>
            <p className="finale-meta">
              Painted by {summary.p1Name} &amp; {summary.p2Name} · {turns.length} turn
              {turns.length === 1 ? "" : "s"} · Room {summary.code}
            </p>
          </div>
          <div className="finale-nav-actions">
            <button className="btn btn-primary" type="button" onClick={onBackToLobby}>
              New Room
            </button>
            <button className="btn btn-secondary" type="button" onClick={onBackToLobby}>
              Lobby
            </button>
          </div>
        </header>

        <div className="finale-grid">
          <section className="finale-canvas-panel">
            <div className="finale-frame">
              <canvas
                ref={previewRef}
                id="finale-preview-canvas"
                width={CANVAS_W}
                height={CANVAS_H}
              />
            </div>

            <div className="replay-bar">
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                onClick={handleToggleReplay}
              >
                {isReplaying ? "⏸ Pause" : "▶ Replay Turns"}
              </button>
              <input
                type="range"
                min={1}
                max={Math.max(1, turns.length)}
                value={activeIdx + 1}
                onChange={(e) => {
                  setIsReplaying(false);
                  setActiveIdx(Number(e.target.value) - 1);
                }}
              />
              <span className="replay-label">
                {!activeTurn
                  ? "Blank Canvas"
                  : isFinal
                  ? `Final (Turn ${activeTurn.turn})`
                  : `Turn ${activeTurn.turn} · ${activeTurn.authorName}`}
              </span>
            </div>

            <div className="turn-thumbs">
              {turns.map((item, idx) => (
                <button
                  key={item.turn}
                  type="button"
                  className={`turn-thumb ${idx === activeIdx ? "active" : ""}`}
                  onClick={() => {
                    setIsReplaying(false);
                    setActiveIdx(idx);
                  }}
                >
                  <img src={item.imageData} alt={`Turn ${item.turn}`} />
                  <span>
                    T{item.turn} · {item.authorName}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <aside className="export-panel">
            <h2>Save &amp; Export</h2>
            <p>Download your collaborative artwork or save it to your browser gallery.</p>

            <div className="export-buttons">
              <button
                className="btn btn-primary btn-full"
                type="button"
                onClick={() => {
                  triggerDownload(getFinalImageUrl(), `flipcanvas-${summary.code}.png`);
                  setFeedback("Downloaded full-resolution PNG!");
                }}
              >
                Download PNG (Full Resolution)
              </button>
              <button
                className="btn btn-secondary btn-full"
                type="button"
                onClick={async () => {
                  await exportAsJpg(getFinalImageUrl(), `flipcanvas-${summary.code}.jpg`);
                  setFeedback("Downloaded JPG!");
                }}
              >
                Download JPG
              </button>
              <button
                className="btn btn-accent btn-full"
                type="button"
                onClick={async () => {
                  await exportFramedKeepsake(getFinalImageUrl(), summary);
                  setFeedback("Downloaded Framed Keepsake Card!");
                }}
              >
                Download Framed Keepsake Card
              </button>
              <button
                className="btn btn-secondary btn-full"
                type="button"
                onClick={async () => {
                  if (turns.length === 0) {
                    setFeedback("No turns recorded to export.");
                    return;
                  }
                  await exportTurnCollageImage(turns, summary);
                  setFeedback("Downloaded Turn-by-Turn Collage!");
                }}
              >
                Download Turn-by-Turn Collage
              </button>
              <button
                className="btn btn-ghost btn-full"
                type="button"
                onClick={handleCopyClipboard}
              >
                Copy Image to Clipboard
              </button>
              <button
                className="btn btn-ghost btn-full"
                type="button"
                onClick={() => {
                  const ok = onSaveToGallery({
                    title: `${summary.p1Name} & ${summary.p2Name}`,
                    imageData: getFinalImageUrl()
                  });
                  setFeedback(
                    ok
                      ? "Saved to your browser gallery on the lobby screen!"
                      : "Browser storage is full—download the PNG to keep it safely."
                  );
                }}
              >
                Save to Browser Gallery
              </button>
            </div>

            <p className="export-feedback" aria-live="polite">
              {feedback}
            </p>
          </aside>
        </div>
      </div>
    </main>
  );
}
