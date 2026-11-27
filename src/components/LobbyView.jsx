import React, { useState } from "react";
import {
  CONFIG_STORAGE_KEY,
  RECOMMENDED_RTDB_RULES,
  isFirebaseConfigured,
  parseFlexibleConfig
} from "../firebase.js";
import { sanitizeRoomCode, triggerDownload } from "../utils/canvasUtils.js";

export default function LobbyView({
  firebaseStatus,
  playerName,
  onPlayerNameChange,
  roomCodeInput,
  onRoomCodeInputChange,
  onCreateRoom,
  onJoinRoom,
  onStartLocal,
  busyAction,
  errorMsg,
  savedGallery,
  onClearGallery,
  onReloadFirebase
}) {
  const [showSetupDrawer, setShowSetupDrawer] = useState(false);
  const [quickConfigText, setQuickConfigText] = useState("");
  const [quickStatus, setQuickStatus] = useState("");
  const [localP2Name, setLocalP2Name] = useState("");

  const badgeInfo = {
    ready: { text: "Online Ready", cls: "badge badge-success" },
    unconfigured: { text: "Firebase Config Needed", cls: "badge badge-warn" },
    error: { text: "Config Error", cls: "badge badge-warn" }
  }[firebaseStatus] || { text: "Checking Firebase...", cls: "badge badge-neutral" };

  function handleSaveQuickConfig() {
    try {
      const parsed = parseFlexibleConfig(quickConfigText);
      if (!isFirebaseConfigured(parsed)) {
        throw new Error("Config must include valid apiKey, databaseURL, and projectId.");
      }
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(parsed));
      setQuickStatus("Saved! Connecting...");
      onReloadFirebase();
    } catch (err) {
      setQuickStatus(err.message);
    }
  }

  function handleClearQuickConfig() {
    localStorage.removeItem(CONFIG_STORAGE_KEY);
    setQuickConfigText("");
    setQuickStatus("Cleared saved browser config.");
    onReloadFirebase();
  }

  return (
    <main id="lobby-view" className="view active">
      <header className="hero">
        <div className="brand-pill">
          <span className="dot" />
          <span>Flip the Canvas Challenge</span>
        </div>
        <h1>FlipCanvas</h1>
        <p className="subtitle">
          Two players. One hidden canvas. Take <strong>1-minute turns</strong> painting over{" "}
          <strong>10 minutes</strong>—no peeking until the canvas flips to you.
        </p>
      </header>

      {firebaseStatus !== "ready" && (
        <section id="firebase-setup-banner" className="setup-banner" aria-live="polite">
          <div className="setup-banner-header">
            <div>
              <h2>Online Rooms Need Your Firebase Config</h2>
              <p>
                Add your Firebase Realtime Database credentials to <code>.env</code> (
                <code>VITE_FIREBASE_*</code>) and rebuild, or paste your config below for this
                browser. You can also test immediately with <strong>Local Pass-and-Play</strong>.
              </p>
            </div>
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setShowSetupDrawer((prev) => !prev)}
            >
              {showSetupDrawer ? "Hide Setup" : "Configure Firebase"}
            </button>
          </div>

          {showSetupDrawer && (
            <div className="setup-drawer">
              <ol className="setup-steps">
                <li>
                  In the{" "}
                  <a href="https://console.firebase.google.com/" target="_blank" rel="noopener noreferrer">
                    Firebase Console
                  </a>
                  , enable <strong>Build &rarr; Realtime Database</strong>.
                </li>
                <li>
                  Set Realtime Database Rules to allow room reads/writes:
                  <pre>{RECOMMENDED_RTDB_RULES}</pre>
                </li>
                <li>
                  Put your keys in <code>.env</code> (<code>VITE_FIREBASE_API_KEY</code>, etc.) or
                  paste your <code>firebaseConfig</code> object below to test right away:
                </li>
              </ol>
              <textarea
                rows={5}
                value={quickConfigText}
                onChange={(e) => setQuickConfigText(e.target.value)}
                placeholder='{"apiKey":"...","authDomain":"...","databaseURL":"https://...","projectId":"...","appId":"..."}'
              />
              <div className="setup-actions">
                <button className="btn btn-primary btn-sm" type="button" onClick={handleSaveQuickConfig}>
                  Save Config to Browser
                </button>
                <button className="btn btn-ghost btn-sm" type="button" onClick={handleClearQuickConfig}>
                  Reset
                </button>
                {quickStatus && <span className="status-inline">{quickStatus}</span>}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="lobby-card player-card">
        <label htmlFor="player-name-input" className="field-label">
          Your Artist Name
        </label>
        <div className="name-row">
          <input
            id="player-name-input"
            type="text"
            maxLength={20}
            placeholder="e.g. Alex"
            autoComplete="nickname"
            value={playerName}
            onChange={(e) => onPlayerNameChange(e.target.value)}
          />
          <span className={badgeInfo.cls}>{badgeInfo.text}</span>
        </div>
      </section>

      <div className="lobby-grid">
        <section className="lobby-card">
          <div className="card-icon">🎨</div>
          <h2>Create a Room</h2>
          <p>Start a private 2-player room and share the code or invite link with your partner.</p>
          <button
            className="btn btn-primary btn-full"
            type="button"
            disabled={busyAction}
            onClick={() => {
              if (firebaseStatus !== "ready") setShowSetupDrawer(true);
              onCreateRoom();
            }}
          >
            {busyAction ? "Connecting..." : "Create Online Room"}
          </button>
        </section>

        <section className="lobby-card">
          <div className="card-icon">🔑</div>
          <h2>Join a Room</h2>
          <p>Enter your partner&apos;s 6-character room code. Only 2 artists are allowed per room.</p>
          <div className="join-row">
            <input
              id="room-code-input"
              type="text"
              maxLength={6}
              placeholder="ROOM CODE"
              autoComplete="off"
              spellCheck={false}
              value={roomCodeInput}
              onChange={(e) => onRoomCodeInputChange(sanitizeRoomCode(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Enter") onJoinRoom();
              }}
            />
            <button
              className="btn btn-accent"
              type="button"
              disabled={busyAction}
              onClick={() => {
                if (firebaseStatus !== "ready") setShowSetupDrawer(true);
                onJoinRoom();
              }}
            >
              Join
            </button>
          </div>
        </section>
      </div>

      <section className="lobby-card local-card">
        <div>
          <h3>Local Pass-and-Play (Same Device)</h3>
          <p>
            No Firebase needed—great for playing side-by-side or testing. Includes a privacy shield
            between turns.
          </p>
        </div>
        <div className="local-inputs">
          <input
            type="text"
            maxLength={20}
            placeholder="Partner name (e.g. Sam)"
            value={localP2Name}
            onChange={(e) => setLocalP2Name(e.target.value)}
          />
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => onStartLocal(localP2Name)}
          >
            Start Local Game
          </button>
        </div>
      </section>

      {errorMsg && (
        <p className="error-banner" role="alert">
          {errorMsg}
        </p>
      )}

      {savedGallery.length > 0 && (
        <section className="saved-gallery">
          <div className="section-head">
            <h3>Saved Artworks</h3>
            <button className="btn btn-ghost btn-sm" type="button" onClick={onClearGallery}>
              Clear Saved
            </button>
          </div>
          <div className="gallery-grid">
            {savedGallery.map((item) => (
              <div key={item.id} className="gallery-item">
                <img src={item.imageData} alt={item.title} />
                <div className="gallery-item-meta">
                  <span>
                    <strong>{item.title}</strong>
                    <br />
                    <small>{item.date}</small>
                  </span>
                  <button
                    className="btn btn-secondary btn-sm"
                    type="button"
                    onClick={() => triggerDownload(item.imageData, `flipcanvas-${item.id}.png`)}
                  >
                    PNG
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
