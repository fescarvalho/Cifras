"use client";

import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";

interface ReferenceAudioPlayerProps {
  url: string;
  title?: string;
  artist?: string;
  onClose: () => void;
  compact?: boolean;
}

type MediaSource =
  | { type: "youtube"; videoId: string; startSeconds: number }
  | { type: "audio"; src: string }
  | { type: "spotify"; embedUrl: string }
  | { type: "unsupported"; url: string };

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
    __ytApiPromise?: Promise<any>;
  }
}

function parseStartSeconds(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return parseInt(raw, 10);
  let total = 0;
  const h = raw.match(/(\d+)h/i);
  const m = raw.match(/(\d+)m/i);
  const s = raw.match(/(\d+)s/i);
  if (h) total += parseInt(h[1], 10) * 3600;
  if (m) total += parseInt(m[1], 10) * 60;
  if (s) total += parseInt(s[1], 10);
  return total;
}

export function parseReferenceMedia(rawUrl: string): MediaSource {
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();

    // YouTube (youtube.com, m.youtube.com, music.youtube.com, youtu.be)
    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtube-nocookie.com"
    ) {
      let videoId = parsed.searchParams.get("v");
      if (!videoId) {
        const pathMatch = parsed.pathname.match(/^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})/);
        if (pathMatch) videoId = pathMatch[1];
      }
      if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
        const startSeconds = parseStartSeconds(
          parsed.searchParams.get("t") || parsed.searchParams.get("start")
        );
        return { type: "youtube", videoId, startSeconds };
      }
    } else if (host === "youtu.be") {
      const id = parsed.pathname.replace(/^\//, "").split("/")[0];
      if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
        const startSeconds = parseStartSeconds(
          parsed.searchParams.get("t") || parsed.searchParams.get("start")
        );
        return { type: "youtube", videoId: id, startSeconds };
      }
    }

    // Spotify Track/Episode
    if (host === "open.spotify.com") {
      const spotifyMatch = parsed.pathname.match(/\/(track|episode)\/([a-zA-Z0-9]+)/);
      if (spotifyMatch) {
        return {
          type: "spotify",
          embedUrl: `https://open.spotify.com/embed/${spotifyMatch[1]}/${spotifyMatch[2]}?utm_source=generator&theme=0`,
        };
      }
    }

    // Direct audio file
    if (/\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)(\?.*)?$/i.test(parsed.pathname)) {
      return { type: "audio", src: trimmed };
    }
  } catch {
    // Fall through to unsupported
  }

  return { type: "unsupported", url: trimmed };
}

function loadYouTubeIframeAPI(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (window.__ytApiPromise) {
    return window.__ytApiPromise;
  }

  window.__ytApiPromise = new Promise((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      resolve(window.YT);
    };

    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      tag.async = true;
      tag.onerror = () => {
        window.__ytApiPromise = undefined;
        reject(new Error("Falha ao carregar player do YouTube"));
      };
      document.head.appendChild(tag);
    }

    // Fallback polling in case API was already loaded before callback registered
    const poll = setInterval(() => {
      if (window.YT && window.YT.Player) {
        clearInterval(poll);
        resolve(window.YT);
      }
    }, 150);

    setTimeout(() => {
      clearInterval(poll);
    }, 15000);
  });

  return window.__ytApiPromise;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

const SPEED_OPTIONS = [0.75, 1, 1.25];

export default function ReferenceAudioPlayer({
  url,
  title,
  artist,
  onClose,
  compact = false,
}: ReferenceAudioPlayerProps) {
  const media = useMemo(() => parseReferenceMedia(url), [url]);

  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(100);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isLooping, setIsLooping] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isLoopingRef = useRef(isLooping);
  useEffect(() => {
    isLoopingRef.current = isLooping;
  }, [isLooping]);

  // ── YouTube hidden audio-only IFrame Player ──
  useEffect(() => {
    if (media.type !== "youtube") return;

    let cancelled = false;
    let progressTimer: ReturnType<typeof setInterval> | null = null;

    setIsReady(false);
    setIsPlaying(false);
    setIsBuffering(true);
    setErrorMsg(null);
    setCurrentTime(media.startSeconds || 0);
    setDuration(0);

    loadYouTubeIframeAPI()
      .then((YT) => {
        if (cancelled || !ytHostRef.current) return;

        // Ensure clean mount node for YT.Player
        ytHostRef.current.innerHTML = "";
        const mountEl = document.createElement("div");
        ytHostRef.current.appendChild(mountEl);

        const player = new YT.Player(mountEl, {
          height: "1",
          width: "1",
          videoId: media.videoId,
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            start: media.startSeconds || 0,
            origin: typeof window !== "undefined" ? window.location.origin : undefined,
          },
          events: {
            onReady: (event: any) => {
              if (cancelled) return;
              setIsReady(true);
              setIsBuffering(false);
              try {
                const dur = event.target.getDuration?.() ?? 0;
                if (dur > 0) setDuration(dur);
                event.target.setVolume?.(100);
                event.target.playVideo?.();
              } catch {
                // Autoplay may be blocked by browser policy until user taps Play
              }

              progressTimer = setInterval(() => {
                try {
                  const p = ytPlayerRef.current;
                  if (!p || typeof p.getCurrentTime !== "function") return;
                  const t = p.getCurrentTime();
                  const d = p.getDuration();
                  if (Number.isFinite(t)) setCurrentTime(t);
                  if (Number.isFinite(d) && d > 0) setDuration(d);
                } catch {
                  // Ignore transient YT API errors
                }
              }, 350);
            },
            onStateChange: (event: any) => {
              if (cancelled) return;
              const state = event.data;
              // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
              if (state === 1) {
                setIsPlaying(true);
                setIsBuffering(false);
                setErrorMsg(null);
                const d = event.target.getDuration?.();
                if (Number.isFinite(d) && d > 0) setDuration(d);
              } else if (state === 2 || state === 5) {
                setIsPlaying(false);
                setIsBuffering(false);
              } else if (state === 3) {
                setIsBuffering(true);
              } else if (state === 0) {
                if (isLoopingRef.current) {
                  event.target.seekTo?.(0, true);
                  event.target.playVideo?.();
                } else {
                  setIsPlaying(false);
                  setIsBuffering(false);
                }
              }
            },
            onError: (event: any) => {
              if (cancelled) return;
              setIsBuffering(false);
              setIsPlaying(false);
              const code = event?.data;
              if (code === 101 || code === 150) {
                setErrorMsg("Este vídeo bloqueia reprodução incorporada pelo autor.");
              } else if (code === 100) {
                setErrorMsg("Vídeo não encontrado ou privado.");
              } else {
                setErrorMsg("Não foi possível reproduzir este link de áudio.");
              }
            },
          },
        });

        ytPlayerRef.current = player;
      })
      .catch((err) => {
        if (!cancelled) {
          setIsBuffering(false);
          setErrorMsg(err?.message || "Erro ao inicializar player.");
        }
      });

    return () => {
      cancelled = true;
      if (progressTimer) clearInterval(progressTimer);
      try {
        ytPlayerRef.current?.stopVideo?.();
        ytPlayerRef.current?.destroy?.();
      } catch {
        // Ignore cleanup errors
      }
      ytPlayerRef.current = null;
    };
  }, [media]);

  // ── Native HTML5 <audio> for direct audio links ──
  useEffect(() => {
    if (media.type !== "audio") return;
    const el = audioRef.current;
    if (!el) return;

    setIsReady(false);
    setIsPlaying(false);
    setIsBuffering(true);
    setErrorMsg(null);
    setCurrentTime(0);
    setDuration(0);

    const onLoadedMetadata = () => {
      setIsReady(true);
      setIsBuffering(false);
      if (Number.isFinite(el.duration)) setDuration(el.duration);
      el.play().catch(() => {
        setIsPlaying(false);
      });
    };
    const onTimeUpdate = () => setCurrentTime(el.currentTime);
    const onPlay = () => {
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const onPause = () => setIsPlaying(false);
    const onWaiting = () => setIsBuffering(true);
    const onCanPlay = () => setIsBuffering(false);
    const onEnded = () => {
      if (isLoopingRef.current) {
        el.currentTime = 0;
        el.play().catch(() => {});
      } else {
        setIsPlaying(false);
      }
    };
    const onError = () => {
      setIsBuffering(false);
      setIsPlaying(false);
      setErrorMsg("Não foi possível carregar este arquivo de áudio.");
    };

    el.addEventListener("loadedmetadata", onLoadedMetadata);
    el.addEventListener("timeupdate", onTimeUpdate);
    el.addEventListener("play", onPlay);
    el.addEventListener("pause", onPause);
    el.addEventListener("waiting", onWaiting);
    el.addEventListener("canplay", onCanPlay);
    el.addEventListener("ended", onEnded);
    el.addEventListener("error", onError);

    return () => {
      el.pause();
      el.removeEventListener("loadedmetadata", onLoadedMetadata);
      el.removeEventListener("timeupdate", onTimeUpdate);
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("waiting", onWaiting);
      el.removeEventListener("canplay", onCanPlay);
      el.removeEventListener("ended", onEnded);
      el.removeEventListener("error", onError);
    };
  }, [media]);

  const togglePlay = useCallback(() => {
    if (media.type === "youtube") {
      const p = ytPlayerRef.current;
      if (!p) return;
      try {
        if (isPlaying) {
          p.pauseVideo?.();
        } else {
          p.playVideo?.();
        }
      } catch {
        // Ignore
      }
    } else if (media.type === "audio") {
      const el = audioRef.current;
      if (!el) return;
      if (isPlaying) {
        el.pause();
      } else {
        el.play().catch(() => {});
      }
    }
  }, [media.type, isPlaying]);

  const seekTo = useCallback(
    (targetSeconds: number) => {
      const clamped = Math.max(0, duration > 0 ? Math.min(duration, targetSeconds) : targetSeconds);
      setCurrentTime(clamped);
      if (media.type === "youtube") {
        ytPlayerRef.current?.seekTo?.(clamped, true);
      } else if (media.type === "audio" && audioRef.current) {
        audioRef.current.currentTime = clamped;
      }
    },
    [media.type, duration]
  );

  const skipBy = useCallback(
    (delta: number) => {
      seekTo(currentTime + delta);
    },
    [currentTime, seekTo]
  );

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.min(100, Math.max(0, nextVol));
      setVolume(clamped);
      const muted = clamped === 0;
      setIsMuted(muted);

      if (media.type === "youtube") {
        const p = ytPlayerRef.current;
        if (!p) return;
        if (muted) {
          p.mute?.();
        } else {
          p.unMute?.();
          p.setVolume?.(clamped);
        }
      } else if (media.type === "audio" && audioRef.current) {
        audioRef.current.muted = muted;
        audioRef.current.volume = clamped / 100;
      }
    },
    [media.type]
  );

  const toggleMute = useCallback(() => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (media.type === "youtube") {
      const p = ytPlayerRef.current;
      if (!p) return;
      if (nextMuted) p.mute?.();
      else {
        p.unMute?.();
        if (volume === 0) {
          setVolume(80);
          p.setVolume?.(80);
        }
      }
    } else if (media.type === "audio" && audioRef.current) {
      audioRef.current.muted = nextMuted;
    }
  }, [isMuted, media.type, volume]);

  const cycleSpeed = useCallback(() => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
    if (media.type === "youtube") {
      ytPlayerRef.current?.setPlaybackRate?.(next);
    } else if (media.type === "audio" && audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  }, [media.type, playbackRate]);

  // ── Spotify compact audio embed ──
  if (media.type === "spotify") {
    return (
      <div
        className={`shrink-0 z-30 border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl px-3 py-2 pb-safe ${
          compact ? "rounded-t-2xl" : ""
        }`}
      >
        <div className="max-w-4xl mx-auto flex items-center gap-2">
          <iframe
            src={media.embedUrl}
            width="100%"
            height="80"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
            className="rounded-xl border-0 flex-1"
            title={title || "Player de áudio"}
          />
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 active:scale-95 transition-all shrink-0"
            title="Fechar player"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    );
  }

  // ── Unsupported URL fallback ──
  if (media.type === "unsupported") {
    return (
      <div className="shrink-0 z-30 border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl px-3 py-2.5 pb-safe">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-600 dark:text-slate-300 truncate">
            Link de áudio não compatível com o player embutido.
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={media.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 rounded-lg bg-violet-600 text-white font-bold"
            >
              Abrir link
            </a>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
              title="Fechar"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`shrink-0 z-30 border-t backdrop-blur-xl px-3 py-2.5 pb-safe shadow-[0_-4px_20px_rgba(0,0,0,0.12)] ${
        compact
          ? "bg-slate-900/95 border-slate-800 text-slate-100"
          : "bg-white/95 dark:bg-slate-900/95 border-slate-200/90 dark:border-slate-800 text-slate-900 dark:text-slate-100"
      }`}
    >
      {/* Hidden 1x1 YouTube iframe (audio-only playback, never shows video page) */}
      {media.type === "youtube" && (
        <div
          ref={ytHostRef}
          aria-hidden="true"
          className="fixed -left-[9999px] -top-[9999px] w-[1px] h-[1px] opacity-[0.01] pointer-events-none overflow-hidden"
        />
      )}

      {/* Hidden HTML5 audio element for direct audio links */}
      {media.type === "audio" && (
        <audio ref={audioRef} src={media.src} preload="metadata" className="hidden" />
      )}

      <div className="max-w-4xl mx-auto flex flex-col gap-2">
        {errorMsg ? (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-rose-500 dark:text-rose-400 font-semibold truncate">
              {errorMsg}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-500 dark:text-rose-300 border border-rose-400/30 font-bold"
              >
                Abrir link
              </a>
              <button
                type="button"
                onClick={onClose}
                className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                title="Fechar player"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Row 1: Controls + Song info + Audio options + Close */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                {/* -10s */}
                <button
                  type="button"
                  onClick={() => skipBy(-10)}
                  disabled={!isReady}
                  className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-[11px] font-bold transition-all active:scale-95 disabled:opacity-40 ${
                    compact
                      ? "bg-slate-800 text-slate-300 active:bg-slate-700"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 active:bg-slate-200 dark:active:bg-slate-700"
                  }`}
                  title="Voltar 10 segundos"
                >
                  -10s
                </button>

                {/* Play / Pause */}
                <button
                  type="button"
                  onClick={togglePlay}
                  disabled={!isReady && isBuffering}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full bg-gradient-to-r from-rose-500 to-violet-600 text-white shadow-md shadow-rose-500/25 active:scale-95 transition-all disabled:opacity-60 shrink-0"
                  title={isPlaying ? "Pausar" : "Reproduzir"}
                >
                  {isBuffering ? (
                    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                      <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z" />
                    </svg>
                  ) : isPlaying ? (
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z" />
                    </svg>
                  ) : (
                    <svg className="w-4 h-4 ml-0.5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  )}
                </button>

                {/* +10s */}
                <button
                  type="button"
                  onClick={() => skipBy(10)}
                  disabled={!isReady}
                  className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-[11px] font-bold transition-all active:scale-95 disabled:opacity-40 ${
                    compact
                      ? "bg-slate-800 text-slate-300 active:bg-slate-700"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 active:bg-slate-200 dark:active:bg-slate-700"
                  }`}
                  title="Avançar 10 segundos"
                >
                  +10s
                </button>

                {/* Title & Artist */}
                {(title || artist) && (
                  <div className="min-w-0 ml-1 hidden sm:block">
                    {title && (
                      <p className="text-xs font-bold truncate max-w-[180px] md:max-w-[260px]">
                        {title}
                      </p>
                    )}
                    {artist && (
                      <p className="text-[10px] text-slate-400 truncate max-w-[180px] md:max-w-[260px]">
                        {artist}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Right audio options: Speed, Loop, Volume, Close */}
              <div className="flex items-center gap-1.5 shrink-0">
                {/* Speed */}
                <button
                  type="button"
                  onClick={cycleSpeed}
                  className={`min-h-[32px] px-2 rounded-lg text-[11px] font-mono font-bold transition-all active:scale-95 ${
                    playbackRate !== 1
                      ? "bg-violet-600 text-white"
                      : compact
                      ? "bg-slate-800 text-slate-300"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                  title="Velocidade de reprodução"
                >
                  {playbackRate}x
                </button>

                {/* Loop */}
                <button
                  type="button"
                  onClick={() => setIsLooping((v) => !v)}
                  className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg transition-all active:scale-95 ${
                    isLooping
                      ? "bg-violet-600 text-white"
                      : compact
                      ? "bg-slate-800 text-slate-400"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                  }`}
                  title={isLooping ? "Repetição ativada" : "Repetir música"}
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                </button>

                {/* Mute + Volume slider */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleMute}
                    className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg transition-all active:scale-95 ${
                      compact
                        ? "bg-slate-800 text-slate-300"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    }`}
                    title={isMuted ? "Ativar som" : "Silenciar"}
                  >
                    {isMuted || volume === 0 ? (
                      <svg className="w-4 h-4 text-rose-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
                      </svg>
                    ) : (
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                      </svg>
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => handleVolumeChange(Number(e.target.value))}
                    aria-label="Volume"
                    className="hidden md:block w-16 accent-violet-500 cursor-pointer h-1.5"
                  />
                </div>

                {/* Close player */}
                <button
                  type="button"
                  onClick={onClose}
                  className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg transition-all active:scale-95 ${
                    compact
                      ? "bg-slate-800 text-slate-400 hover:text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white"
                  }`}
                  title="Fechar player"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Row 2: Seek progress bar + timestamps */}
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono font-semibold text-slate-400 min-w-[34px] text-right">
                {formatTime(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={duration > 0 ? Math.floor(duration) : 100}
                value={duration > 0 ? Math.min(Math.floor(currentTime), Math.floor(duration)) : 0}
                disabled={!isReady || duration <= 0}
                onChange={(e) => seekTo(Number(e.target.value))}
                aria-label="Progresso da música"
                className="flex-1 h-1.5 accent-rose-500 cursor-pointer disabled:opacity-40"
              />
              <span className="text-[10px] font-mono font-semibold text-slate-400 min-w-[34px]">
                {duration > 0 ? formatTime(duration) : "--:--"}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
