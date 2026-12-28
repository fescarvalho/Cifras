"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { db } from "@/lib/db-local";

export interface StageMetadata {
  bpm: number | null;
  timeSignature: string | null;
  rhythm: string | null;
  performanceNotes: string | null;
}

interface StageMetronomeBarProps {
  songId: string;
  initialData: StageMetadata;
  /** Controlled visibility of the expanded metronome / editor drawer */
  isMetronomeOpen: boolean;
  onToggleMetronomeOpen: () => void;
  isEditorOpen: boolean;
  onToggleEditorOpen: () => void;
  /** Compact dark styling for Performance Mode ("Tocar Missa") */
  darkSurface?: boolean;
  /** Notify parent when metadata is saved so Song object stays fresh */
  onMetadataSaved?: (next: StageMetadata) => void;
  /** Notify parent of live beat state for minimal header pulse indicator */
  onPulseStateChange?: (state: { isRunning: boolean; currentBeat: number; bpm: number }) => void;
}

const TIME_SIGNATURES = ["4/4", "3/4", "6/8", "2/4", "12/8"];

const RHYTHM_PRESETS = [
  "Dedilhado",
  "Balada",
  "Pop Rock",
  "Valsa",
  "Guarânia",
  "Samba",
  "Reggae",
  "Marcha",
];

function getBeatsPerMeasure(ts: string | null): number {
  if (!ts) return 4;
  const num = parseInt(ts.split("/")[0], 10);
  if (num === 12) return 4; // 12/8 felt in 4 compound beats
  if (num >= 2 && num <= 8) return num;
  return 4;
}

export default function StageMetronomeBar({
  songId,
  initialData,
  isMetronomeOpen,
  onToggleMetronomeOpen,
  isEditorOpen,
  onToggleEditorOpen,
  darkSurface = false,
  onMetadataSaved,
  onPulseStateChange,
}: StageMetronomeBarProps) {
  const [bpm, setBpm] = useState<number>(initialData.bpm ?? 76);
  const [hasSavedBpm, setHasSavedBpm] = useState<boolean>(Boolean(initialData.bpm));
  const [timeSignature, setTimeSignature] = useState<string>(initialData.timeSignature || "4/4");
  const [rhythm, setRhythm] = useState<string>(initialData.rhythm || "");
  const [performanceNotes, setPerformanceNotes] = useState<string>(initialData.performanceNotes || "");

  // Metronome playback state (SILENT by default for Mass!)
  const [isRunning, setIsRunning] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [currentBeat, setCurrentBeat] = useState<number>(-1);
  const [tapCount, setTapCount] = useState(0);

  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const tapTimestampsRef = useRef<number[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const bpmRef = useRef(bpm);
  const beatsPerMeasure = getBeatsPerMeasure(timeSignature);
  const beatsPerMeasureRef = useRef(beatsPerMeasure);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  useEffect(() => {
    beatsPerMeasureRef.current = beatsPerMeasure;
  }, [beatsPerMeasure]);

  // Reset when switching songs
  useEffect(() => {
    setIsRunning(false);
    setCurrentBeat(-1);
    setBpm(initialData.bpm ?? 76);
    setHasSavedBpm(Boolean(initialData.bpm));
    setTimeSignature(initialData.timeSignature || "4/4");
    setRhythm(initialData.rhythm || "");
    setPerformanceNotes(initialData.performanceNotes || "");
    setSaveFeedback(null);
    tapTimestampsRef.current = [];
    setTapCount(0);
  }, [
    songId,
    initialData.bpm,
    initialData.timeSignature,
    initialData.rhythm,
    initialData.performanceNotes,
  ]);

  // Notify parent for compact header beat dot
  useEffect(() => {
    onPulseStateChange?.({ isRunning, currentBeat, bpm });
  }, [isRunning, currentBeat, bpm, onPulseStateChange]);

  const playClickSound = useCallback((isDownbeat: boolean) => {
    if (!soundEnabledRef.current || typeof window === "undefined") return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(isDownbeat ? 1100 : 760, ctx.currentTime);

      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(isDownbeat ? 0.22 : 0.13, ctx.currentTime + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.055);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.06);
    } catch {
      // Ignore audio errors
    }
  }, []);

  // Drift-free visual metronome timer
  useEffect(() => {
    if (!isRunning) {
      setCurrentBeat(-1);
      return;
    }

    let beat = 0;
    let nextTickTime = performance.now();
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const totalBeats = beatsPerMeasureRef.current;
      const activeBeat = beat % totalBeats;
      setCurrentBeat(activeBeat);
      playClickSound(activeBeat === 0);

      beat++;
      const intervalMs = 60000 / Math.max(30, Math.min(260, bpmRef.current));
      nextTickTime += intervalMs;
      const delay = Math.max(10, nextTickTime - performance.now());
      timerId = setTimeout(tick, delay);
    };

    tick();

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [isRunning, playClickSound]);

  // Cleanup AudioContext on unmount
  useEffect(() => {
    return () => {
      try {
        audioCtxRef.current?.close?.();
      } catch {
        // Ignore
      }
    };
  }, []);

  const persistMetadata = useCallback(
    async (overrides?: Partial<StageMetadata>) => {
      const next: StageMetadata = {
        bpm: overrides && "bpm" in overrides ? (overrides.bpm ?? null) : (hasSavedBpm ? bpm : null),
        timeSignature:
          overrides && "timeSignature" in overrides
            ? (overrides.timeSignature ?? null)
            : timeSignature || null,
        rhythm:
          overrides && "rhythm" in overrides
            ? (overrides.rhythm ?? null)
            : rhythm.trim() || null,
        performanceNotes:
          overrides && "performanceNotes" in overrides
            ? (overrides.performanceNotes ?? null)
            : performanceNotes.trim() || null,
      };

      setIsSaving(true);
      setSaveFeedback(null);

      try {
        // 1. Local Dexie cache
        const existing = await db.songs.get(songId);
        if (existing) {
          await db.songs.update(songId, next);
        }

        // 2. Notify parent immediately
        onMetadataSaved?.(next);

        // 3. Persist to Postgres or offline syncQueue
        if (!songId.startsWith("temp_")) {
          if (typeof navigator !== "undefined" && navigator.onLine) {
            const res = await fetch(`/api/songs/${encodeURIComponent(songId)}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(next),
            });
            if (!res.ok) throw new Error("Falha ao salvar no servidor");
          } else {
            await db.syncQueue.add({
              action: "UPDATE_SONG_CONTENT",
              payload: { id: songId, ...next },
              createdAt: new Date(),
            });
          }
        }

        setSaveFeedback("Salvo!");
        setTimeout(() => setSaveFeedback(null), 2000);
      } catch {
        // Queue offline on network error
        try {
          await db.syncQueue.add({
            action: "UPDATE_SONG_CONTENT",
            payload: { id: songId, ...next },
            createdAt: new Date(),
          });
          setSaveFeedback("Salvo offline!");
          setTimeout(() => setSaveFeedback(null), 2200);
        } catch {
          setSaveFeedback("Erro ao salvar");
          setTimeout(() => setSaveFeedback(null), 2500);
        }
      } finally {
        setIsSaving(false);
      }
    },
    [songId, bpm, hasSavedBpm, timeSignature, rhythm, performanceNotes, onMetadataSaved]
  );

  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    const prev = tapTimestampsRef.current;

    // Reset if more than 2 seconds since last tap
    if (prev.length > 0 && now - prev[prev.length - 1] > 2000) {
      tapTimestampsRef.current = [now];
      setTapCount(1);
      return;
    }

    const nextTaps = [...prev, now].slice(-6);
    tapTimestampsRef.current = nextTaps;
    setTapCount(nextTaps.length);

    if (nextTaps.length >= 2) {
      let totalDiff = 0;
      for (let i = 1; i < nextTaps.length; i++) {
        totalDiff += nextTaps[i] - nextTaps[i - 1];
      }
      const avgMs = totalDiff / (nextTaps.length - 1);
      const calculated = Math.round(60000 / avgMs);
      const clamped = Math.max(35, Math.min(240, calculated));
      setBpm(clamped);
      setHasSavedBpm(true);
    }
  }, []);

  const adjustBpm = (delta: number) => {
    setBpm((prev) => {
      const next = Math.max(35, Math.min(240, prev + delta));
      return next;
    });
    setHasSavedBpm(true);
  };

  const hasCueData = Boolean(
    hasSavedBpm || initialData.timeSignature || rhythm.trim() || performanceNotes.trim()
  );

  if (!hasCueData && !isMetronomeOpen && !isEditorOpen) {
    return null;
  }

  return (
    <div className={darkSurface ? "w-full mb-2" : "max-w-4xl mx-auto mt-2"}>
      {/* ── Stage Cue Strip ("Cola de Palco") ── */}
      {hasCueData && !isEditorOpen && (
        <div
          className={`px-3 py-1.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
            darkSurface
              ? "bg-slate-900/85 border-slate-800/90 text-slate-200"
              : "bg-indigo-50/80 dark:bg-slate-800/80 border-indigo-200/70 dark:border-slate-700/70 text-slate-800 dark:text-slate-200"
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
            {/* Clickable BPM pill that starts/opens visual metronome */}
            {hasSavedBpm && (
              <button
                type="button"
                onClick={() => {
                  if (!isMetronomeOpen) onToggleMetronomeOpen();
                  setIsRunning((r) => !r);
                }}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg font-mono font-bold text-[11px] border transition-all active:scale-95 ${
                  isRunning
                    ? "bg-amber-400/20 border-amber-400/50 text-amber-500 dark:text-amber-300"
                    : darkSurface
                    ? "bg-slate-800 border-slate-700 text-amber-300"
                    : "bg-white dark:bg-slate-900 border-indigo-200/80 dark:border-slate-700 text-indigo-700 dark:text-amber-300"
                }`}
                title="Clique para iniciar/pausar o Metrônomo Visual"
              >
                <span
                  className={`w-2 h-2 rounded-full transition-transform duration-75 ${
                    isRunning
                      ? currentBeat === 0
                        ? "bg-amber-400 scale-125 shadow-[0_0_8px_#fbbf24]"
                        : "bg-emerald-400 scale-110"
                      : "bg-slate-400"
                  }`}
                />
                <span>{bpm} BPM</span>
              </button>
            )}

            {/* Compasso */}
            {(initialData.timeSignature || hasSavedBpm) && (
              <span
                className={`px-2 py-0.5 rounded-lg font-mono font-bold text-[11px] border ${
                  darkSurface
                    ? "bg-slate-800/90 border-slate-700 text-slate-300"
                    : "bg-white/90 dark:bg-slate-900 border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                }`}
              >
                {timeSignature}
              </span>
            )}

            {/* Batida / Levada */}
            {rhythm.trim() && (
              <span
                className={`px-2 py-0.5 rounded-lg font-bold text-[11px] border ${
                  darkSurface
                    ? "bg-violet-500/20 border-violet-400/35 text-violet-200"
                    : "bg-violet-100/80 dark:bg-violet-950/60 border-violet-200/80 dark:border-violet-800/60 text-violet-700 dark:text-violet-300"
                }`}
              >
                🎸 {rhythm}
              </span>
            )}

            {/* Observações de palco */}
            {performanceNotes.trim() && (
              <span
                className={`text-[11px] font-medium truncate max-w-full ${
                  darkSurface ? "text-slate-300" : "text-slate-600 dark:text-slate-300"
                }`}
                title={performanceNotes}
              >
                📝 {performanceNotes}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleEditorOpen}
            className={`text-[10px] font-bold px-2 py-1 rounded-lg transition-all active:scale-95 shrink-0 ${
              darkSurface
                ? "bg-slate-800 text-slate-300 hover:text-white"
                : "bg-white/80 dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-slate-700"
            }`}
            title="Editar Cola de Palco"
          >
            Editar Cola
          </button>
        </div>
      )}

      {/* ── Visual Metronome + Tap Tempo Panel ── */}
      {isMetronomeOpen && (
        <div
          className={`mt-1.5 px-3 py-2.5 rounded-xl border flex flex-col gap-2.5 ${
            darkSurface
              ? "bg-slate-900/95 border-amber-400/30 text-slate-100"
              : "bg-white dark:bg-slate-900 border-amber-300/70 dark:border-amber-700/50 text-slate-900 dark:text-slate-100 shadow-sm"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Visual Beat Dots */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsRunning((r) => !r)}
                className={`min-h-[34px] px-3 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all active:scale-95 ${
                  isRunning
                    ? "bg-rose-500 text-white shadow-sm shadow-rose-500/30"
                    : "bg-amber-400 text-slate-950 shadow-sm shadow-amber-400/30"
                }`}
              >
                {isRunning ? (
                  <>
                    <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M6 6h12v12H6z" />
                    </svg>
                    <span>Parar</span>
                  </>
                ) : (
                  <>
                    <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                    <span>Pulsar</span>
                  </>
                )}
              </button>

              {/* Beat indicator circles */}
              <div className="flex items-center gap-1.5 px-1.5" aria-label="Pulso do metrônomo">
                {Array.from({ length: beatsPerMeasure }, (_, idx) => {
                  const active = isRunning && currentBeat === idx;
                  const isDownbeat = idx === 0;
                  return (
                    <span
                      key={idx}
                      className={`rounded-full transition-all duration-75 ${
                        isDownbeat ? "w-3.5 h-3.5" : "w-2.5 h-2.5"
                      } ${
                        active
                          ? isDownbeat
                            ? "bg-amber-400 scale-125 shadow-[0_0_12px_rgba(251,191,36,0.9)]"
                            : "bg-emerald-400 scale-120 shadow-[0_0_10px_rgba(52,211,153,0.8)]"
                          : darkSurface
                          ? "bg-slate-700"
                          : "bg-slate-300 dark:bg-slate-700"
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {/* BPM stepper + Tap Tempo + Silent/Sound toggle + Save */}
            <div className="flex flex-wrap items-center gap-1.5">
              {/* BPM - / value / + */}
              <div
                className={`flex items-center rounded-xl p-0.5 border ${
                  darkSurface
                    ? "bg-slate-950 border-slate-800"
                    : "bg-slate-100 dark:bg-slate-800 border-slate-200/70 dark:border-slate-700"
                }`}
              >
                <button
                  type="button"
                  onClick={() => adjustBpm(-2)}
                  className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg font-bold text-xs active:scale-95"
                  title="Diminuir BPM"
                >
                  −
                </button>
                <span className="font-mono font-extrabold text-xs px-1.5 min-w-[54px] text-center">
                  {bpm} <span className="text-[9px] font-normal opacity-70">BPM</span>
                </span>
                <button
                  type="button"
                  onClick={() => adjustBpm(2)}
                  className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg font-bold text-xs active:scale-95"
                  title="Aumentar BPM"
                >
                  +
                </button>
              </div>

              {/* TAP Tempo button */}
              <button
                type="button"
                onClick={handleTapTempo}
                className="min-h-[32px] px-3 rounded-xl bg-violet-600 active:bg-violet-500 text-white font-extrabold text-xs tracking-wide transition-all active:scale-90 shadow-sm"
                title="Bata no ritmo da música para detectar o BPM"
              >
                TAP{tapCount > 0 ? ` (${tapCount})` : ""}
              </button>

              {/* Silent vs Click sound toggle */}
              <button
                type="button"
                onClick={() => setSoundEnabled((s) => !s)}
                className={`min-h-[32px] px-2.5 rounded-xl text-[11px] font-bold border transition-all active:scale-95 ${
                  soundEnabled
                    ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-600 dark:text-emerald-300"
                    : darkSurface
                    ? "bg-slate-800 border-slate-700 text-slate-400"
                    : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
                }`}
                title={
                  soundEnabled
                    ? "Som ativado (modo ensaio). Clique para silenciar na missa."
                    : "Silencioso (ideal para a missa). Clique para ativar som no ensaio."
                }
              >
                {soundEnabled ? "🔊 Som" : "🔇 Visual"}
              </button>

              {/* Save BPM button */}
              <button
                type="button"
                onClick={() => persistMetadata({ bpm })}
                disabled={isSaving}
                className="min-h-[32px] px-2.5 rounded-xl bg-emerald-600 active:bg-emerald-700 text-white font-bold text-[11px] transition-all active:scale-95 disabled:opacity-50"
                title="Salvar BPM na música"
              >
                {saveFeedback || (isSaving ? "..." : "Salvar BPM")}
              </button>

              <button
                type="button"
                onClick={onToggleMetronomeOpen}
                className={`min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg ${
                  darkSurface ? "text-slate-400 hover:text-white" : "text-slate-400 hover:text-slate-700 dark:hover:text-white"
                }`}
                title="Recolher metrônomo"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Inline "Cola de Palco" Quick Editor ── */}
      {isEditorOpen && (
        <div
          className={`mt-1.5 p-3 rounded-xl border flex flex-col gap-2.5 text-xs ${
            darkSurface
              ? "bg-slate-900/95 border-violet-500/40 text-slate-100"
              : "bg-white dark:bg-slate-900 border-violet-300/80 dark:border-violet-700/60 text-slate-900 dark:text-slate-100 shadow-sm"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-extrabold text-violet-600 dark:text-violet-400 uppercase tracking-wider text-[11px]">
              📋 Cola de Palco (Salva na nuvem)
            </span>
            <button
              type="button"
              onClick={onToggleEditorOpen}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {/* BPM + Tap */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Andamento (BPM)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={35}
                  max={240}
                  value={hasSavedBpm ? bpm : ""}
                  placeholder="Ex: 72"
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      setHasSavedBpm(false);
                    } else {
                      setBpm(Number(val));
                      setHasSavedBpm(true);
                    }
                  }}
                  className={`w-full px-2.5 py-1.5 rounded-lg border font-mono font-bold text-xs focus:outline-none focus:ring-2 focus:ring-violet-500 ${
                    darkSurface
                      ? "bg-slate-950 border-slate-700 text-white"
                      : "bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700"
                  }`}
                />
                <button
                  type="button"
                  onClick={handleTapTempo}
                  className="px-2.5 py-1.5 rounded-lg bg-violet-600 text-white font-extrabold text-[11px] active:scale-90 transition-all shrink-0"
                >
                  TAP
                </button>
              </div>
            </div>

            {/* Compasso */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Compasso
              </label>
              <div className="flex items-center gap-1 flex-wrap">
                {TIME_SIGNATURES.map((ts) => (
                  <button
                    key={ts}
                    type="button"
                    onClick={() => setTimeSignature(ts)}
                    className={`px-2 py-1.5 rounded-lg font-mono font-bold text-[11px] border transition-all active:scale-95 ${
                      timeSignature === ts
                        ? "bg-violet-600 text-white border-violet-500"
                        : darkSurface
                        ? "bg-slate-950 border-slate-700 text-slate-300"
                        : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {ts}
                  </button>
                ))}
              </div>
            </div>

            {/* Batida / Levada */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Batida / Levada
              </label>
              <input
                type="text"
                value={rhythm}
                onChange={(e) => setRhythm(e.target.value)}
                placeholder="Ex: Dedilhado, Balada..."
                className={`w-full px-2.5 py-1.5 rounded-lg border text-xs focus:outline-none focus:ring-2 focus:ring-violet-500 ${
                  darkSurface
                    ? "bg-slate-950 border-slate-700 text-white"
                    : "bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700"
                }`}
              />
            </div>
          </div>

          {/* Quick Rhythm Preset Chips */}
          <div className="flex items-center gap-1 flex-wrap">
            {RHYTHM_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setRhythm(preset)}
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-all active:scale-95 ${
                  rhythm === preset
                    ? "bg-violet-600 text-white border-violet-500"
                    : darkSurface
                    ? "bg-slate-800 border-slate-700 text-slate-300"
                    : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          {/* Observações de palco */}
          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Observações de Palco (estrutura, entradas, dinâmica)
            </label>
            <input
              type="text"
              value={performanceNotes}
              onChange={(e) => setPerformanceNotes(e.target.value)}
              placeholder='Ex: "Começa só violão · Refrão 2x no final · Final desacelerando"'
              className={`w-full px-2.5 py-1.5 rounded-lg border text-xs focus:outline-none focus:ring-2 focus:ring-violet-500 ${
                darkSurface
                  ? "bg-slate-950 border-slate-700 text-white"
                  : "bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700"
              }`}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-0.5">
            {saveFeedback && (
              <span className="text-[11px] font-bold text-emerald-500">{saveFeedback}</span>
            )}
            <button
              type="button"
              onClick={onToggleEditorOpen}
              className={`px-3 py-1.5 rounded-lg font-bold text-xs border ${
                darkSurface
                  ? "border-slate-700 text-slate-300"
                  : "border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
            >
              Fechar
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={async () => {
                await persistMetadata();
                onToggleEditorOpen();
              }}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 active:bg-emerald-700 text-white font-bold text-xs transition-all active:scale-95 disabled:opacity-50"
            >
              {isSaving ? "Salvando..." : "Salvar Cola"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
