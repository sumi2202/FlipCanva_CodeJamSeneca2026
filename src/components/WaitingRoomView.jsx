import React, { useState } from "react";

export default function WaitingRoomView({
  room,
  playerId,
  mySlot,
  onStartGame,
  onLeaveRoom
}) {
  const [copyFeedback, setCopyFeedback] = useState("");
  const p1 = room?.players?.p1 || null;
  const p2 = room?.players?.p2 || null;
  const bothJoined = Boolean(p1 && p2);
  const isHost = mySlot === "p1";

  async function handleCopyCode() {
    if (!room?.code) return;
    await navigator.clipboard.writeText(room.code).catch(() => {});
    setCopyFeedback("Room code copied!");
    setTimeout(() => setCopyFeedback(""), 2200);
  }

  async function handleCopyLink() {
    if (!room?.code) return;
    const url = new URL(window.location.href);
    url.searchParams.set("room", room.code);
    await navigator.clipboard.writeText(url.toString()).catch(() => {});
    setCopyFeedback("Invite link copied!");
    setTimeout(() => setCopyFeedback(""), 2200);
  }

  return (
    <main id="waiting-view" className="view active">
      <div className="waiting-card">
        <div className="waiting-top">
          <span className="badge badge-accent">2-Player Room</span>
          <button className="btn btn-ghost btn-sm" type="button" onClick={onLeaveRoom}>
            Leave Room
          </button>
        </div>

        <h2>Share Your Room Code</h2>
        <div className="room-code-box">
          <span className="room-code-display">{room?.code || "------"}</span>
          <div className="code-actions">
            <button className="btn btn-secondary btn-sm" type="button" onClick={handleCopyCode}>
              Copy Code
            </button>
            <button className="btn btn-primary btn-sm" type="button" onClick={handleCopyLink}>
              Copy Invite Link
            </button>
          </div>
        </div>
        <p className="copy-feedback">{copyFeedback}</p>

        <div className="slots-grid">
          <div className={`player-slot ${p1 ? "filled" : "empty"}`}>
            <span className="slot-role">Player 1 (Host)</span>
            <strong className="slot-name">
              {p1 ? p1.name + (p1.id === playerId ? " (You)" : "") : "Waiting..."}
            </strong>
            <span className="slot-status">{p1 ? "Ready" : "Empty"}</span>
          </div>

          <div className="vs-pill">VS</div>

          <div className={`player-slot p2 ${p2 ? "filled" : "empty"}`}>
            <span className="slot-role">Player 2 (Partner)</span>
            <strong className="slot-name">
              {p2 ? p2.name + (p2.id === playerId ? " (You)" : "") : "Waiting for partner..."}
            </strong>
            <span className="slot-status">{p2 ? "Ready" : "Open"}</span>
          </div>
        </div>

        <div className="rules-strip">
          <div>
            <strong>1:00</strong>
            <span>Per Turn</span>
          </div>
          <div>
            <strong>10:00</strong>
            <span>Total Limit</span>
          </div>
          <div>
            <strong>10</strong>
            <span>Turns Total</span>
          </div>
          <div>
            <strong>Hidden</strong>
            <span>Until Your Turn</span>
          </div>
        </div>

        <div className="waiting-footer">
          {isHost ? (
            <button
              className="btn btn-primary btn-lg"
              type="button"
              disabled={!bothJoined}
              onClick={onStartGame}
            >
              {bothJoined ? "Start 10-Minute Game" : "Waiting for Partner to Join..."}
            </button>
          ) : null}
          <p className="waiting-hint">
            {isHost
              ? bothJoined
                ? "Both artists are in! Click Start when ready."
                : "Share the code or invite link above so your partner can join."
              : bothJoined
              ? `Waiting for ${p1?.name || "Host"} to start the game...`
              : "Connected! Waiting for host..."}
          </p>
        </div>
      </div>
    </main>
  );
}
