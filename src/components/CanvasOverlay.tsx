"use client";

import React, { useEffect, useRef, useCallback, useState } from "react";
import { db } from "@/lib/db-local";
import { getSupabaseClient } from "@/lib/supabase";

export interface CanvasOverlayProps {
  /** Shared song.id used across Library, Setlists, Performance Mode, and other devices */
  songId: string;
  /** Optional legacy setlistSong.id for migrating/cleaning older local-only annotations */
  setlistSongId?: string | null;
  /** Optional initial annotation DataURL already loaded on the Song object from the server */
  initialAnnotationDataUrl?: string | null;
  /** Whether Pencil Mode ("Modo Lápis") is currently active */
  isActive: boolean;
  /** Stroke color (defaults to neon yellow #facc15) */
  strokeColor?: string;
  /** Stroke width in CSS pixels (defaults to 2.75) */
  strokeWidth?: number;
  /** Incrementing counter to trigger clearing all annotations */
  clearSignal?: number;
  /** Callback notified whether the canvas currently has any saved/drawn strokes */
  onAnnotationStateChange?: (hasAnnotation: boolean) => void;
  /** Callback notified whenever the annotation is saved, cleared, or updated remotely */
  onAnnotationSaved?: (dataUrl: string | null) => void;
}

interface Point {
  x: number;
  y: number;
}

export default function CanvasOverlay({
  songId,
  setlistSongId = null,
  initialAnnotationDataUrl = null,
  isActive,
  strokeColor = "#facc15", // Neon yellow highlight
  strokeWidth = 2.75,
  clearSignal = 0,
  onAnnotationStateChange,
  onAnnotationSaved,
}: CanvasOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef<boolean>(false);
  const lastPointRef = useRef<Point | null>(null);
  const isDirtyRef = useRef<boolean>(false);
  const hasContentRef = useRef<boolean>(false);
  const snapshotDataUrlRef = useRef<string | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const realtimeChannelRef = useRef<any>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  const notifyState = useCallback(
    (hasAnnotation: boolean) => {
      hasContentRef.current = hasAnnotation;
      onAnnotationStateChange?.(hasAnnotation);
    },
    [onAnnotationStateChange]
  );

  /**
   * Draws a Base64 dataURL image onto the canvas context, scaled to current CSS dimensions.
   */
  const drawDataUrlToCanvas = useCallback((dataUrl: string | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, sizeRef.current.width, sizeRef.current.height);
    ctx.restore();

    if (!dataUrl) return;

    const img = new Image();
    img.onload = () => {
      const currentCanvas = canvasRef.current;
      if (!currentCanvas) return;
      const currentCtx = currentCanvas.getContext("2d");
      if (!currentCtx) return;
      const currentDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
      currentCtx.save();
      currentCtx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
      currentCtx.clearRect(0, 0, sizeRef.current.width, sizeRef.current.height);
      currentCtx.drawImage(img, 0, 0, sizeRef.current.width, sizeRef.current.height);
      currentCtx.restore();
    };
    img.src = dataUrl;
  }, []);

  /**
   * Exports the current canvas at 1x CSS resolution (max 1200px wide) so PNG stays
   * lightweight for Postgres storage and fast Supabase Realtime broadcasting.
   */
  const exportCanvasDataUrl = useCallback((): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const { width, height } = sizeRef.current;
    if (width <= 0 || height <= 0) return null;

    const scale = width > 1200 ? 1200 / width : 1;
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = Math.max(1, Math.round(width * scale));
    exportCanvas.height = Math.max(1, Math.round(height * scale));

    const exportCtx = exportCanvas.getContext("2d");
    if (!exportCtx) {
      return canvas.toDataURL("image/png");
    }

    exportCtx.drawImage(canvas, 0, 0, exportCanvas.width, exportCanvas.height);
    return exportCanvas.toDataURL("image/png");
  }, []);

  /**
   * Saves annotation locally in Dexie (always keyed by songId so Library, Setlists,
   * and Performance Mode all share it).
   */
  const saveLocalAnnotation = useCallback(
    async (dataUrl: string | null) => {
      try {
        if (!dataUrl) {
          await db.annotations.delete(songId);
          if (setlistSongId && setlistSongId !== songId) {
            await db.annotations.delete(setlistSongId);
          }
        } else {
          await db.annotations.put({
            id: songId,
            songId,
            setlistSongId: null,
            dataUrl,
            updatedAt: new Date(),
          });
          // Clean up any legacy per-setlistSong record so it doesn't diverge
          if (setlistSongId && setlistSongId !== songId) {
            await db.annotations.delete(setlistSongId).catch(() => {});
          }
        }

        const existingSong = await db.songs.get(songId);
        if (existingSong) {
          await db.songs.update(songId, { annotationDataUrl: dataUrl });
        }
      } catch (err) {
        console.error("Erro ao guardar anotação no Dexie:", err);
      }
    },
    [songId, setlistSongId]
  );

  /**
   * Persists annotation to Postgres (or offline syncQueue) and broadcasts via Supabase Realtime.
   */
  const syncAnnotationToCloud = useCallback(
    async (dataUrl: string | null) => {
      onAnnotationSaved?.(dataUrl);

      if (songId.startsWith("temp_")) return;

      // Broadcast live to other devices viewing this song (Library, Setlist, or Performance Mode)
      if (typeof navigator !== "undefined" && navigator.onLine && realtimeChannelRef.current) {
        try {
          realtimeChannelRef.current
            .send({
              type: "broadcast",
              event: "annotation-update",
              payload: {
                songId,
                annotationDataUrl: dataUrl,
                updatedAt: Date.now(),
              },
            })
            .catch(() => {});
        } catch {
          // Ignore silently if offline
        }
      }

      // Persist to Postgres via PATCH /api/songs/[id]
      const queueOffline = async () => {
        try {
          await db.syncQueue.add({
            action: "UPDATE_SONG_ANNOTATION",
            payload: { songId, annotationDataUrl: dataUrl },
            createdAt: new Date(),
          });
        } catch (err) {
          console.error("Erro ao enfileirar anotação offline:", err);
        }
      };

      if (typeof navigator !== "undefined" && navigator.onLine) {
        try {
          const res = await fetch(`/api/songs/${encodeURIComponent(songId)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ annotationDataUrl: dataUrl }),
          });
          if (!res.ok) {
            await queueOffline();
          }
        } catch {
          await queueOffline();
        }
      } else {
        await queueOffline();
      }
    },
    [songId, onAnnotationSaved]
  );

  /**
   * Saves the current canvas bitmap (Base64) into Dexie.js + Postgres + Realtime.
   */
  const saveCanvas = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || !isDirtyRef.current) return;

    try {
      if (!hasContentRef.current) {
        snapshotDataUrlRef.current = null;
        isDirtyRef.current = false;
        await saveLocalAnnotation(null);
        await syncAnnotationToCloud(null);
        return;
      }

      const dataUrl = exportCanvasDataUrl();
      snapshotDataUrlRef.current = dataUrl;
      isDirtyRef.current = false;

      await saveLocalAnnotation(dataUrl);
      await syncAnnotationToCloud(dataUrl);
    } catch (err) {
      console.error("Erro ao salvar anotação:", err);
    }
  }, [exportCanvasDataUrl, saveLocalAnnotation, syncAnnotationToCloud]);

  /**
   * Synchronizes the <canvas> bitmap dimensions with its parent cipher container.
   */
  const syncCanvasDimensions = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.parentElement) return;

    const parent = canvas.parentElement;
    const cssWidth = Math.max(parent.scrollWidth, parent.clientWidth, 1);
    const cssHeight = Math.max(parent.scrollHeight, parent.clientHeight, 1);

    if (
      Math.abs(sizeRef.current.width - cssWidth) < 2 &&
      Math.abs(sizeRef.current.height - cssHeight) < 2
    ) {
      return;
    }

    // Capture current drawing before resizing if dirty
    if (isDirtyRef.current && hasContentRef.current && sizeRef.current.width > 0) {
      try {
        snapshotDataUrlRef.current = exportCanvasDataUrl();
      } catch {
        // Ignore if canvas is empty/tainted
      }
    }

    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    sizeRef.current = { width: cssWidth, height: cssHeight };

    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokeWidth;
    }

    if (snapshotDataUrlRef.current) {
      drawDataUrlToCanvas(snapshotDataUrlRef.current);
    }
  }, [drawDataUrlToCanvas, exportCanvasDataUrl, strokeColor, strokeWidth]);

  /**
   * Subscribe to Supabase Realtime for live Pencil Mode sync across all devices & views.
   */
  useEffect(() => {
    if (!songId || songId.startsWith("temp_")) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    const supabase = getSupabaseClient();
    if (!supabase) return;

    let channel: any = null;
    try {
      channel = supabase.channel(`song-annotation-${songId}`, {
        config: {
          broadcast: { self: false },
        },
      });

      channel
        .on("broadcast", { event: "annotation-update" }, ({ payload }: any) => {
          if (!payload || payload.songId !== songId) return;
          const incomingDataUrl: string | null = payload.annotationDataUrl ?? null;

          snapshotDataUrlRef.current = incomingDataUrl;
          isDirtyRef.current = false;
          notifyState(Boolean(incomingDataUrl));
          syncCanvasDimensions();
          drawDataUrlToCanvas(incomingDataUrl);
          onAnnotationSaved?.(incomingDataUrl);
          saveLocalAnnotation(incomingDataUrl);
        })
        .subscribe(() => {});

      realtimeChannelRef.current = channel;
    } catch {
      // Silent fallback offline
    }

    return () => {
      try {
        if (channel) {
          supabase.removeChannel(channel).catch(() => {});
        }
        realtimeChannelRef.current = null;
      } catch {
        // Silent cleanup
      }
    };
  }, [songId, drawDataUrlToCanvas, notifyState, onAnnotationSaved, saveLocalAnnotation, syncCanvasDimensions]);

  /**
   * Load saved annotation (local Dexie first for instant display, then reconcile with cloud).
   */
  useEffect(() => {
    let cancelled = false;
    setIsLoaded(false);
    isDirtyRef.current = false;
    snapshotDataUrlRef.current = null;

    async function loadAnnotation() {
      try {
        let localRecord = await db.annotations.get(songId);
        let migratedFromLegacy = false;

        if (!localRecord && setlistSongId && setlistSongId !== songId) {
          const legacyRecord = await db.annotations.get(setlistSongId);
          if (legacyRecord) {
            localRecord = legacyRecord;
            migratedFromLegacy = true;
          }
        }

        let localDataUrl = localRecord?.dataUrl ?? null;
        const localUpdatedAt = localRecord?.updatedAt ? new Date(localRecord.updatedAt).getTime() : 0;

        if (!localDataUrl) {
          const localSong = await db.songs.get(songId);
          localDataUrl = localSong?.annotationDataUrl ?? initialAnnotationDataUrl ?? null;
        }

        if (cancelled) return;

        snapshotDataUrlRef.current = localDataUrl;
        notifyState(Boolean(localDataUrl));
        syncCanvasDimensions();
        drawDataUrlToCanvas(localDataUrl);
        setIsLoaded(true);

        // Migrate any legacy setlistSong-keyed annotation to the shared songId key
        if (migratedFromLegacy && localDataUrl) {
          await saveLocalAnnotation(localDataUrl);
        }

        // Reconcile with latest cloud annotation when online (unless there's a pending local sync)
        if (
          typeof navigator !== "undefined" &&
          navigator.onLine &&
          !songId.startsWith("temp_")
        ) {
          const pendingOps = await db.syncQueue
            .where("action")
            .equals("UPDATE_SONG_ANNOTATION")
            .toArray();
          const hasPendingForSong = pendingOps.some((op) => op.payload?.songId === songId);

          if (!hasPendingForSong) {
            try {
              const res = await fetch(`/api/songs/${encodeURIComponent(songId)}`, {
                cache: "no-store",
              });
              if (res.ok && !cancelled && !isDirtyRef.current && !isDrawingRef.current) {
                const serverData = await res.json();
                const serverDataUrl: string | null = serverData?.annotationDataUrl ?? null;
                const serverUpdatedAt = serverData?.updatedAt
                  ? new Date(serverData.updatedAt).getTime()
                  : 0;

                if (serverDataUrl !== localDataUrl) {
                  // Apply server value if server has a drawing, or if server was updated/cleared more recently
                  const shouldApplyServer =
                    Boolean(serverDataUrl) ||
                    (serverDataUrl === null && serverUpdatedAt >= localUpdatedAt);

                  if (shouldApplyServer) {
                    snapshotDataUrlRef.current = serverDataUrl;
                    notifyState(Boolean(serverDataUrl));
                    syncCanvasDimensions();
                    drawDataUrlToCanvas(serverDataUrl);
                    onAnnotationSaved?.(serverDataUrl);
                    await saveLocalAnnotation(serverDataUrl);
                  }
                }
              }
            } catch {
              // Offline or transient network error — keep local cache
            }
          }
        }
      } catch (err) {
        console.error("Erro ao carregar anotação:", err);
        if (!cancelled) setIsLoaded(true);
      }
    }

    loadAnnotation();

    return () => {
      cancelled = true;
      if (isDirtyRef.current) {
        saveCanvas();
      }
    };
  }, [
    songId,
    setlistSongId,
    initialAnnotationDataUrl,
    drawDataUrlToCanvas,
    notifyState,
    onAnnotationSaved,
    saveCanvas,
    saveLocalAnnotation,
    syncCanvasDimensions,
  ]);

  /**
   * Observe parent container size changes (font size A+/A-, tablet rotation, layout shifts).
   */
  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;

    syncCanvasDimensions();

    const observer = new ResizeObserver(() => {
      syncCanvasDimensions();
    });

    observer.observe(parent);
    window.addEventListener("resize", syncCanvasDimensions);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncCanvasDimensions);
    };
  }, [syncCanvasDimensions, isLoaded]);

  /**
   * Persist automatically whenever Pencil Mode is toggled OFF.
   */
  useEffect(() => {
    if (!isActive && isDirtyRef.current) {
      saveCanvas();
    }
  }, [isActive, saveCanvas]);

  /**
   * Clear canvas, delete locally, clear in Postgres, and broadcast clear to all devices.
   */
  const lastClearSignalRef = useRef<number>(clearSignal);
  useEffect(() => {
    if (clearSignal === lastClearSignalRef.current) return;
    lastClearSignalRef.current = clearSignal;

    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, sizeRef.current.width, sizeRef.current.height);
        ctx.restore();
      }
    }

    snapshotDataUrlRef.current = null;
    isDirtyRef.current = false;
    notifyState(false);

    (async () => {
      await saveLocalAnnotation(null);
      await syncAnnotationToCloud(null);
    })();
  }, [clearSignal, notifyState, saveLocalAnnotation, syncAnnotationToCloud]);

  /**
   * Prevent native page scrolling on touch devices when Pencil Mode is active.
   */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isActive) return;

    const preventTouchScroll = (e: TouchEvent) => {
      if (isActive) {
        e.preventDefault();
      }
    };

    canvas.addEventListener("touchstart", preventTouchScroll, { passive: false });
    canvas.addEventListener("touchmove", preventTouchScroll, { passive: false });

    return () => {
      canvas.removeEventListener("touchstart", preventTouchScroll);
      canvas.removeEventListener("touchmove", preventTouchScroll);
    };
  }, [isActive]);

  const getCoordinates = (
    clientX: number,
    clientY: number
  ): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  };

  const beginStroke = (point: Point | null) => {
    if (!isActive || !point) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = strokeColor;
    ctx.lineWidth = strokeWidth;

    isDrawingRef.current = true;
    lastPointRef.current = point;
    isDirtyRef.current = true;
    notifyState(true);

    // Draw a subtle dot for single taps
    ctx.beginPath();
    ctx.arc(point.x, point.y, strokeWidth / 2, 0, Math.PI * 2);
    ctx.fill();
  };

  const moveStroke = (point: Point | null) => {
    if (!isActive || !isDrawingRef.current || !point || !lastPointRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const prev = lastPointRef.current;
    const midX = (prev.x + point.x) / 2;
    const midY = (prev.y + point.y) / 2;

    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();

    lastPointRef.current = point;
  };

  const endStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    saveCanvas();
  };

  // Touch handlers
  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (!isActive) return;
    e.stopPropagation();
    const touch = e.touches[0];
    if (!touch) return;
    beginStroke(getCoordinates(touch.clientX, touch.clientY));
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (!isActive || !isDrawingRef.current) return;
    e.stopPropagation();
    const touch = e.touches[0];
    if (!touch) return;
    moveStroke(getCoordinates(touch.clientX, touch.clientY));
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (!isActive) return;
    e.stopPropagation();
    endStroke();
  };

  // Mouse fallback handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isActive || e.button !== 0) return;
    e.stopPropagation();
    beginStroke(getCoordinates(e.clientX, e.clientY));
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isActive || !isDrawingRef.current) return;
    e.stopPropagation();
    moveStroke(getCoordinates(e.clientX, e.clientY));
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isActive) return;
    e.stopPropagation();
    endStroke();
  };

  return (
    <canvas
      ref={canvasRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      className={`absolute inset-0 z-15 bg-transparent transition-opacity ${
        isActive
          ? "pointer-events-auto cursor-crosshair ring-2 ring-amber-400/50 rounded-2xl"
          : "pointer-events-none"
      }`}
      style={{
        touchAction: isActive ? "none" : "auto",
      }}
    />
  );
}
