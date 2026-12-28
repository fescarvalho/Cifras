"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getChordShapes, type ChordShape } from "@/utils/chordShapes";

const STRINGS = 6;
const FRETS = 5;
const W = 144;
const H = 160;
const PAD_X = 26;
const TOP = 28;
const BOTTOM_PAD = 22;
const STRING_GAP = (W - PAD_X * 2) / (STRINGS - 1);
const FRET_GAP = (H - TOP - BOTTOM_PAD) / FRETS;
const STRING_NAMES = ["E", "A", "D", "G", "B", "e"];

function ChordDiagram({ shape }: { shape: ChordShape }) {
  const sx = (s: number) => PAD_X + s * STRING_GAP;
  const fy = (row: number) => TOP + row * FRET_GAP;
  const dotY = (fret: number) => TOP + (fret - shape.baseFret + 0.5) * FRET_GAP;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`Diagrama do acorde ${shape.name}`}>
      {/* Nut / base fret label */}
      {shape.baseFret === 1 ? (
        <rect x={PAD_X - 1} y={TOP - 4} width={W - PAD_X * 2 + 2} height={4.5} rx={1.5} fill="#f8fafc" />
      ) : (
        <text x={3} y={dotY(shape.baseFret) + 3.5} fontSize={10} fontWeight="bold" fill="#fbbf24" fontFamily="monospace">
          {shape.baseFret}ª
        </text>
      )}

      {/* Frets */}
      {Array.from({ length: FRETS + 1 }, (_, i) => (
        <line key={`f${i}`} x1={PAD_X} x2={W - PAD_X} y1={fy(i)} y2={fy(i)} stroke="#475569" strokeWidth={1.1} />
      ))}

      {/* Strings (thicker on low strings) */}
      {Array.from({ length: STRINGS }, (_, i) => (
        <line
          key={`s${i}`}
          x1={sx(i)}
          x2={sx(i)}
          y1={TOP}
          y2={fy(FRETS)}
          stroke="#94a3b8"
          strokeWidth={1.6 - i * 0.14}
        />
      ))}

      {/* Open / muted markers above nut */}
      {shape.frets.map((f, s) =>
        f === 0 ? (
          <circle
            key={`o${s}`}
            cx={sx(s)}
            cy={TOP - 12}
            r={3.8}
            fill={shape.bassString === s ? "#fbbf24" : "none"}
            stroke={shape.bassString === s ? "#fbbf24" : "#34d399"}
            strokeWidth={1.6}
          />
        ) : f < 0 ? (
          <text key={`x${s}`} x={sx(s)} y={TOP - 8} fontSize={11} fontWeight="bold" textAnchor="middle" fill="#f87171" fontFamily="monospace">
            ×
          </text>
        ) : null,
      )}

      {/* Barre (Pestana) */}
      {shape.barre && (
        <rect
          x={sx(shape.barre.from) - 6}
          y={dotY(shape.barre.fret) - 6}
          width={sx(shape.barre.to) - sx(shape.barre.from) + 12}
          height={12}
          rx={6}
          fill="#f97316"
        />
      )}

      {/* Finger dots */}
      {shape.frets.map((f, s) => {
        if (f <= 0) return null;
        const row = f - shape.baseFret;
        if (row < 0 || row >= FRETS) return null;
        const inBarre =
          shape.barre && f === shape.barre.fret && s >= shape.barre.from && s <= shape.barre.to;
        const isBass = shape.bassString === s;
        if (inBarre && !isBass) return null;
        return (
          <circle
            key={`d${s}`}
            cx={sx(s)}
            cy={dotY(f)}
            r={isBass ? 6.5 : 6.0}
            fill={isBass ? "#fbbf24" : "#f97316"}
            stroke={isBass ? "#fef3c7" : "#fff7ed"}
            strokeWidth={isBass ? 1.5 : 1}
          />
        );
      })}

      {/* String labels at bottom (E A D G B e) */}
      {STRING_NAMES.map((name, i) => (
        <text
          key={`lbl${i}`}
          x={sx(i)}
          y={fy(FRETS) + 14}
          fontSize={9.5}
          fontWeight="bold"
          textAnchor="middle"
          fill={shape.bassString === i ? "#fbbf24" : "#94a3b8"}
          fontFamily="monospace"
        >
          {name}
        </text>
      ))}
    </svg>
  );
}

interface ChordPopoverProps {
  chord: string;
  /** Chord shape actually fingered when capo is active */
  playAs?: string;
  capo?: number;
  anchor: DOMRect;
  onClose: () => void;
}

const POPOVER_W = 212;
const POPOVER_H = 304;
const GAP = 10;
const MARGIN = 8;

export default function ChordPopover({ chord, playAs, capo = 0, anchor, onClose }: ChordPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const shapes = useMemo(() => getChordShapes(playAs ?? chord), [chord, playAs]);
  const [variantIdx, setVariantIdx] = useState(0);

  useEffect(() => {
    setVariantIdx(0);
  }, [chord, playAs]);

  const shape = shapes[variantIdx] ?? shapes[0] ?? null;

  useLayoutEffect(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const centerX = anchor.left + anchor.width / 2;
    const left = Math.min(Math.max(MARGIN, centerX - POPOVER_W / 2), vw - POPOVER_W - MARGIN);
    const fitsAbove = anchor.top - POPOVER_H - GAP >= MARGIN;
    const top = fitsAbove
      ? anchor.top - POPOVER_H - GAP
      : Math.min(anchor.bottom + GAP, vh - POPOVER_H - MARGIN);
    setPos({ left, top });
  }, [anchor]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={`Acorde ${chord}`}
      style={{
        position: "fixed",
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
        width: POPOVER_W,
        zIndex: 100,
        visibility: pos ? "visible" : "hidden",
      }}
      className="rounded-2xl border border-white/15 bg-slate-900/90 backdrop-blur-xl shadow-2xl shadow-black/50 p-3.5 flex flex-col items-center gap-1 text-slate-100"
    >
      <div className="w-full flex items-start justify-between border-b border-white/10 pb-1.5 mb-0.5 gap-1">
        <div className="flex flex-col leading-tight min-w-0">
          <span className="font-mono text-lg font-extrabold text-orange-400 truncate">{chord}</span>
          {shape?.qualityLabel && (
            <span className="text-[10px] font-medium text-slate-400 truncate">
              {shape.qualityLabel}
            </span>
          )}
          {capo > 0 && playAs && playAs !== chord && (
            <span className="text-[10px] font-semibold text-amber-300 mt-0.5">
              Capo {capo}ª · Shape {playAs}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white active:bg-white/10 shrink-0"
          aria-label="Fechar"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {shape ? (
        <>
          <ChordDiagram shape={shape} />

          {/* Sounding notes pill */}
          {shape.notes && shape.notes.length > 0 && (
            <div className="w-full flex items-center justify-center gap-1 flex-wrap text-[10px] font-mono text-slate-300 pt-0.5">
              {shape.notes.map((n, i) => (
                <span
                  key={`${n}-${i}`}
                  className={`px-1.5 py-0.5 rounded-md border ${
                    i === 0
                      ? "bg-amber-400/15 border-amber-400/40 text-amber-300 font-bold"
                      : "bg-slate-800/90 border-white/10 text-slate-300"
                  }`}
                >
                  {n}
                </span>
              ))}
            </div>
          )}

          {/* Variation switcher */}
          {shapes.length > 1 && (
            <div className="w-full flex items-center justify-between pt-1.5 mt-1 border-t border-white/10 text-[11px]">
              <button
                type="button"
                onClick={() => setVariantIdx((i) => (i - 1 + shapes.length) % shapes.length)}
                className="min-w-[28px] min-h-[26px] flex items-center justify-center rounded-lg bg-slate-800 text-slate-300 active:scale-95 transition-all"
                title="Posição anterior"
              >
                ‹
              </button>
              <span className="font-mono text-[10px] font-semibold text-slate-400">
                Posição {variantIdx + 1} / {shapes.length}
              </span>
              <button
                type="button"
                onClick={() => setVariantIdx((i) => (i + 1) % shapes.length)}
                className="min-w-[28px] min-h-[26px] flex items-center justify-center rounded-lg bg-slate-800 text-slate-300 active:scale-95 transition-all"
                title="Próxima posição"
              >
                ›
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="text-xs text-slate-400 py-10 text-center">Diagrama indisponível</p>
      )}
    </div>,
    document.body,
  );
}
