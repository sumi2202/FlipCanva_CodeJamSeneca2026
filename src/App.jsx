import React, { useCallback, useEffect, useRef, useState } from "react";
import { get, onValue, ref, runTransaction, serverTimestamp, set } from "firebase/database";
import LobbyView from "./components/LobbyView.jsx";
import WaitingRoomView from "./components/WaitingRoomView.jsx";
import GameView from "./components/GameView.jsx";
import FinaleView from "./components/FinaleView.jsx";
import { connectFirebase, resolveActiveFirebaseConfig } from "./firebase.js";
import {
  CANVAS_H,
  CANVAS_W,
  GALLERY_STORAGE_KEY,
  MAX_TURNS,
  NAME_STORAGE_KEY,
  TOTAL_GAME_MS,
  TURN_DURATION_MS,
  generateRoomCode,
  getOrCreatePlayerId,
  sanitizeRoomCode
} from "./utils/canvasUtils.js";

function readGalleryFromStorage() {
  try {
    return JSON.parse(localStorage.getItem(GALLERY_STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

function createBlankPngUrl() {
  const c = document.createElement("canvas");
  c.width = CANVAS_W;
  c.height = CANVAS_H;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  return c.toDataURL("image/png");
}

export default function App() {
  const [playerId] = useState(() => getOrCreatePlayerId());
  const [playerName, setPlayerName] = useState(() => localStorage.getItem(NAME_STORAGE_KEY) || "");
  const [roomCodeInput, setRoomCodeInput] = useState(() => {
    const urlCode = new URLSearchParams(window.location.search).get("room");
    return urlCode ? sanitizeRoomCode(urlCode) : "";
  });

  const [firebaseStatus, setFirebaseStatus] = useState("checking"); // "ready" | "unconfigured" | "error"
  const [lobbyError, setLobbyError] = useState("");
  const [busyAction, setBusyAction] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [savedGallery, setSavedGallery] = useState(() => readGalleryFromStorage());

  const [mode, setMode] = useState("online"); // "online" | "local"
  const [roomCode, setRoomCode] = useState(null);
  const [mySlot, setMySlot] = useState(null);
  const [roomData, setRoomData] = useState(null);
  const [localGame, setLocalGame] = useState(null);
  const [localFinishedSummary, setLocalFinishedSummary] = useState(null);

  const dbRef = useRef(null);
  const offsetRef = useRef(0);
  const unsubOffsetRef = useRef(null);
  const unsubRoomRef = useRef(null);

  const getServerNow = useCallback(() => Date.now() + offsetRef.current, []);

  const initFirebaseConnection = useCallback(async () => {
    if (unsubOffsetRef.current) {
      unsubOffsetRef.current();
      unsubOffsetRef.current = null;
    }

    const cfg = resolveActiveFirebaseConfig();
    if (!cfg) {
      dbRef.current = null;
      setFirebaseStatus("unconfigured");
      return;
    }

    try {
      const { db, unsubscribeOffset } = await connectFirebase(cfg, (val) => {
        offsetRef.current = val;
      });
      dbRef.current = db;
      unsubOffsetRef.current = unsubscribeOffset;
      setFirebaseStatus("ready");
      setLobbyError("");
    } catch (err) {
      console.error("Firebase init failed:", err);
      dbRef.current = null;
      setFirebaseStatus("error");
      setLobbyError("Could not initialize Firebase: " + err.message);
    }
  }, []);

  useEffect(() => {
    initFirebaseConnection();
    return () => {
      if (unsubOffsetRef.current) unsubOffsetRef.current();
      if (unsubRoomRef.current) unsubRoomRef.current();
    };
  }, [initFirebaseConnection]);

  function requireName() {
    const trimmed = playerName.trim();
    if (!trimmed) {
      setLobbyError("Please enter your artist name first.");
      return null;
    }
    localStorage.setItem(NAME_STORAGE_KEY, trimmed);
    setLobbyError("");
    return trimmed;
  }

  function leaveSession() {
    if (unsubRoomRef.current) {
      unsubRoomRef.current();
      unsubRoomRef.current = null;
    }
    setRoomCode(null);
    setMySlot(null);
    setRoomData(null);
    setLocalGame(null);
    setLocalFinishedSummary(null);
    setRoomCodeInput("");

    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    window.history.replaceState({}, "", url.toString());
  }

  function subscribeToRoom(code, slot) {
    if (unsubRoomRef.current) {
      unsubRoomRef.current();
      unsubRoomRef.current = null;
    }
    setMode("online");
    setRoomCode(code);
    setMySlot(slot);

    const url = new URL(window.location.href);
    url.searchParams.set("room", code);
    window.history.replaceState({}, "", url.toString());

    const roomRef = ref(dbRef.current, `rooms/${code}`);
    unsubRoomRef.current = onValue(roomRef, (snap) => {
      const data = snap.val();
      if (!data) {
        window.alert("This room was closed.");
        leaveSession();
        return;
      }
      setRoomData(data);
    });
  }

  async function handleCreateRoom() {
    const name = requireName();
    if (!name) return;
    if (firebaseStatus !== "ready" || !dbRef.current) {
      setLobbyError("Configure Firebase first, or try Local Pass-and-Play below.");
      return;
    }

    setBusyAction(true);
    try {
      let createdCode = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateRoomCode();
        const rRef = ref(dbRef.current, `rooms/${code}`);
        const tx = await runTransaction(rRef, (existing) => {
          if (existing !== null) return undefined;
          return {
            code,
            status: "waiting",
            createdAt: serverTimestamp(),
            turnDurationMs: TURN_DURATION_MS,
            totalDurationMs: TOTAL_GAME_MS,
            maxTurns: MAX_TURNS,
            players: {
              p1: { id: playerId, name, joinedAt: Date.now() },
              p2: null
            },
            game: null,
            turns: null
          };
        });
        if (tx.committed) {
          createdCode = code;
          break;
        }
      }

      if (!createdCode) {
        throw new Error("Could not allocate a unique room code. Please try again.");
      }
      subscribeToRoom(createdCode, "p1");
    } catch (err) {
      setLobbyError(err.message || "Failed to create room.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleJoinRoom() {
    const name = requireName();
    if (!name) return;
    if (firebaseStatus !== "ready" || !dbRef.current) {
      setLobbyError("Configure Firebase first, or try Local Pass-and-Play below.");
      return;
    }

    const code = sanitizeRoomCode(roomCodeInput);
    if (code.length < 4) {
      setLobbyError("Enter a valid 6-character room code.");
      return;
    }

    setBusyAction(true);
    try {
      const rRef = ref(dbRef.current, `rooms/${code}`);
      const snap = await get(rRef);
      if (!snap.exists()) {
        throw new Error(`Room "${code}" does not exist.`);
      }

      let assignedSlot = null;
      let rejectionReason = null;

      const tx = await runTransaction(rRef, (room) => {
        if (room === null) return null;
        assignedSlot = null;
        rejectionReason = null;

        const players = room.players || {};
        if (players.p1 && players.p1.id === playerId) {
          players.p1.name = name;
          assignedSlot = "p1";
          room.players = players;
          return room;
        }
        if (players.p2 && players.p2.id === playerId) {
          players.p2.name = name;
          assignedSlot = "p2";
          room.players = players;
          return room;
        }
        if (players.p1 && players.p2) {
          rejectionReason = `Room "${code}" is full (2/2 players).`;
          return undefined;
        }
        if (room.status !== "waiting") {
          rejectionReason = "This game has already started or finished.";
          return undefined;
        }

        if (!players.p1) {
          players.p1 = { id: playerId, name, joinedAt: Date.now() };
          assignedSlot = "p1";
        } else {
          players.p2 = { id: playerId, name, joinedAt: Date.now() };
          assignedSlot = "p2";
        }
        room.players = players;
        return room;
      });

      if (!tx.committed || !assignedSlot) {
        throw new Error(rejectionReason || "Could not join room.");
      }
      subscribeToRoom(code, assignedSlot);
    } catch (err) {
      setLobbyError(err.message || "Failed to join room.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleStartOnlineGame() {
    if (!roomCode || mySlot !== "p1" || !dbRef.current) return;
    const rRef = ref(dbRef.current, `rooms/${roomCode}`);
    const now = getServerNow();

    await runTransaction(rRef, (room) => {
      if (!room || room.status !== "waiting") return undefined;
      if (!room.players?.p1 || !room.players?.p2) return undefined;

      room.status = "playing";
      room.game = {
        phase: "playing",
        currentTurn: 1,
        activeSlot: "p1",
        gameStartedAt: now,
        gameEndsAt: now + TOTAL_GAME_MS,
        turnStartedAt: now,
        turnEndsAt: now + TURN_DURATION_MS
      };
      return room;
    });
  }

  async function handleCommitOnlineTurn(imageData, reason = "timer") {
    if (!roomData?.game || !dbRef.current) return;
    const expectedTurn = roomData.game.currentTurn;
    const maxTurns = roomData.maxTurns || MAX_TURNS;

    const turnRef = ref(dbRef.current, `rooms/${roomData.code}/turns/${expectedTurn}`);
    await set(turnRef, {
      turn: expectedTurn,
      authorSlot: mySlot,
      authorName: playerName.trim() || "Artist",
      imageData,
      reason,
      savedAt: serverTimestamp()
    });

    sessionStorage.removeItem(`flipcanvas_wip_${roomData.code}_${expectedTurn}`);

    const gameRef = ref(dbRef.current, `rooms/${roomData.code}/game`);
    await runTransaction(gameRef, (currentGame) => {
      if (!currentGame || currentGame.phase === "finished") return undefined;
      if (currentGame.currentTurn !== expectedTurn) return undefined;

      const now = getServerNow();
      if (expectedTurn >= maxTurns || now >= currentGame.gameEndsAt - 500) {
        currentGame.phase = "finished";
        currentGame.finishedAt = now;
        return currentGame;
      }

      currentGame.currentTurn = expectedTurn + 1;
      currentGame.activeSlot = currentGame.activeSlot === "p1" ? "p2" : "p1";
      currentGame.turnStartedAt = now;
      currentGame.turnEndsAt = Math.min(now + TURN_DURATION_MS, currentGame.gameEndsAt);
      return currentGame;
    });
  }

  async function handleFallbackOnlineTurn() {
    if (!roomData?.game || !dbRef.current) return;
    const expectedTurn = roomData.game.currentTurn;
    const maxTurns = roomData.maxTurns || MAX_TURNS;
    const prevSnapshot = expectedTurn > 1 ? roomData.turns?.[expectedTurn - 1]?.imageData : null;

    if (prevSnapshot && !roomData.turns?.[expectedTurn]) {
      const turnRef = ref(dbRef.current, `rooms/${roomData.code}/turns/${expectedTurn}`);
      await runTransaction(turnRef, (existingTurn) => {
        if (existingTurn !== null) return undefined;
        return {
          turn: expectedTurn,
          authorSlot: roomData.game.activeSlot,
          authorName: roomData.players?.[roomData.game.activeSlot]?.name || "Partner",
          imageData: prevSnapshot,
          reason: "timeout-fallback",
          savedAt: Date.now()
        };
      });
    }

    const gameRef = ref(dbRef.current, `rooms/${roomData.code}/game`);
    await runTransaction(gameRef, (currentGame) => {
      if (!currentGame || currentGame.phase === "finished") return undefined;
      if (currentGame.currentTurn !== expectedTurn) return undefined;

      const now = getServerNow();
      if (expectedTurn >= maxTurns || now >= currentGame.gameEndsAt - 500) {
        currentGame.phase = "finished";
        currentGame.finishedAt = now;
        return currentGame;
      }

      currentGame.currentTurn = expectedTurn + 1;
      currentGame.activeSlot = currentGame.activeSlot === "p1" ? "p2" : "p1";
      currentGame.turnStartedAt = now;
      currentGame.turnEndsAt = Math.min(now + TURN_DURATION_MS, currentGame.gameEndsAt);
      return currentGame;
    });
  }

  function handleStartLocal(p2Raw) {
    const p1Name = requireName();
    if (!p1Name) return;
    const p2Name = (p2Raw || "").trim() || "Partner";

    leaveSession();
    setMode("local");
    setLocalGame({
      p1Name,
      p2Name,
      currentTurn: 1,
      activeSlot: "p1",
      maxTurns: MAX_TURNS,
      totalRemainingMs: TOTAL_GAME_MS,
      turnEndsAt: Date.now() + TURN_DURATION_MS,
      awaitingReveal: false,
      turns: [],
      latestImageData: createBlankPngUrl()
    });
  }

  function handleCommitLocalTurn(imageData, turnLeftMs) {
    setLocalGame((prev) => {
      if (!prev || prev.awaitingReveal) return prev;
      const elapsedThisTurn = Math.min(
        TURN_DURATION_MS,
        Math.max(0, TURN_DURATION_MS - Math.max(0, turnLeftMs))
      );
      const nextTotalRemaining = Math.max(0, prev.totalRemainingMs - elapsedThisTurn);
      const nextTurns = [
        ...prev.turns,
        {
          turn: prev.currentTurn,
          authorSlot: prev.activeSlot,
          authorName: prev.activeSlot === "p1" ? prev.p1Name : prev.p2Name,
          imageData
        }
      ];

      if (prev.currentTurn >= prev.maxTurns || nextTotalRemaining <= 500) {
        setLocalFinishedSummary({
          p1Name: prev.p1Name,
          p2Name: prev.p2Name,
          code: "LOCAL",
          turns: nextTurns
        });
        return null;
      }

      return {
        ...prev,
        totalRemainingMs: nextTotalRemaining,
        turns: nextTurns,
        latestImageData: imageData,
        currentTurn: prev.currentTurn + 1,
        activeSlot: prev.activeSlot === "p1" ? "p2" : "p1",
        awaitingReveal: true
      };
    });
  }

  function handleRevealLocalTurn() {
    setLocalGame((prev) => {
      if (!prev || !prev.awaitingReveal) return prev;
      const cap = Math.min(TURN_DURATION_MS, prev.totalRemainingMs);
      return {
        ...prev,
        awaitingReveal: false,
        turnEndsAt: Date.now() + cap
      };
    });
  }

  function handleSaveToGallery(entry) {
    try {
      const next = [
        {
          id: Date.now(),
          title: entry.title,
          date: new Date().toLocaleDateString(),
          imageData: entry.imageData
        },
        ...savedGallery
      ].slice(0, 8);
      localStorage.setItem(GALLERY_STORAGE_KEY, JSON.stringify(next));
      setSavedGallery(next);
      return true;
    } catch {
      return false;
    }
  }

  function handleClearGallery() {
    localStorage.removeItem(GALLERY_STORAGE_KEY);
    setSavedGallery([]);
  }

  // Decide active view
  if (mode === "local" && localFinishedSummary) {
    return (
      <div className="app-shell">
        <FinaleView
          summary={localFinishedSummary}
          soundEnabled={soundEnabled}
          onSaveToGallery={handleSaveToGallery}
          onBackToLobby={leaveSession}
        />
      </div>
    );
  }

  if (mode === "local" && localGame) {
    return (
      <div className="app-shell">
        <GameView
          mode="local"
          localGame={localGame}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((s) => !s)}
          onCommitLocalTurn={handleCommitLocalTurn}
          onRevealLocalTurn={handleRevealLocalTurn}
          onLeave={leaveSession}
        />
      </div>
    );
  }

  if (mode === "online" && roomData) {
    if (roomData.status === "finished" || roomData.game?.phase === "finished") {
      const summary = {
        p1Name: roomData.players?.p1?.name || "Player 1",
        p2Name: roomData.players?.p2?.name || "Player 2",
        code: roomData.code,
        turns: Object.values(roomData.turns || {}).sort((a, b) => a.turn - b.turn)
      };
      return (
        <div className="app-shell">
          <FinaleView
            summary={summary}
            soundEnabled={soundEnabled}
            onSaveToGallery={handleSaveToGallery}
            onBackToLobby={leaveSession}
          />
        </div>
      );
    }

    if (roomData.status === "playing" && roomData.game) {
      return (
        <div className="app-shell">
          <GameView
            mode="online"
            room={roomData}
            mySlot={mySlot}
            getServerNow={getServerNow}
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((s) => !s)}
            onCommitOnlineTurn={handleCommitOnlineTurn}
            onFallbackOnlineTurn={handleFallbackOnlineTurn}
            onLeave={leaveSession}
          />
        </div>
      );
    }

    return (
      <div className="app-shell">
        <WaitingRoomView
          room={roomData}
          playerId={playerId}
          mySlot={mySlot}
          onStartGame={handleStartOnlineGame}
          onLeaveRoom={leaveSession}
        />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <LobbyView
        firebaseStatus={firebaseStatus}
        playerName={playerName}
        onPlayerNameChange={(val) => {
          setPlayerName(val);
          localStorage.setItem(NAME_STORAGE_KEY, val);
        }}
        roomCodeInput={roomCodeInput}
        onRoomCodeInputChange={setRoomCodeInput}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onStartLocal={handleStartLocal}
        busyAction={busyAction}
        errorMsg={lobbyError}
        savedGallery={savedGallery}
        onClearGallery={handleClearGallery}
        onReloadFirebase={initFirebaseConnection}
      />
    </div>
  );
}
