import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { CameraMode, GameSnapshot } from '../game/GameState';

export type TouchControlKey =
  | 'throttle'
  | 'brakeOrReverse'
  | 'steerLeft'
  | 'steerRight';

interface GameUIProps {
  snapshot: GameSnapshot;
  onTouchControl: (control: TouchControlKey, active: boolean) => void;
  onCycleCamera: () => void;
  onRestart: () => void;
  onPause: () => void;
  onResume: () => void;
  onSkipIntro: () => void;
  onRetryLoad: () => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Perseguição',
  low: 'Baixa',
  hood: 'Capô',
};

interface HoldButtonProps {
  label: string;
  control: TouchControlKey;
  onChange: (control: TouchControlKey, active: boolean) => void;
  className: string;
  activeClassName: string;
  children: React.ReactNode;
}

/**
 * Multi-touch pointer button with fixed geometry (never resizes, shifts, or disappears).
 */
function HoldButton({
  label,
  control,
  onChange,
  className,
  activeClassName,
  children,
}: HoldButtonProps) {
  const activePointers = useRef(new Set<number>());
  const pressedRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    const clearAll = () => {
      if (activePointers.current.size > 0 || pressedRef.current) {
        activePointers.current.clear();
        pressedRef.current = false;
        setPressed(false);
        onChangeRef.current(control, false);
      }
    };
    window.addEventListener('blur', clearAll);
    return () => {
      window.removeEventListener('blur', clearAll);
      clearAll();
    };
  }, [control]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
    activePointers.current.add(e.pointerId);
    if (!pressedRef.current) {
      pressedRef.current = true;
      setPressed(true);
      onChange(control, true);
    }
  };

  const releasePointer = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    activePointers.current.delete(e.pointerId);
    if (activePointers.current.size === 0 && pressedRef.current) {
      pressedRef.current = false;
      setPressed(false);
      onChange(control, false);
    }
  };

  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={handlePointerDown}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
      onLostPointerCapture={releasePointer}
      onContextMenu={(e) => e.preventDefault()}
      className={`touch-none select-none flex flex-col items-center justify-center rounded-xl border transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-amber-400 ${
        pressed ? activeClassName : className
      }`}
    >
      {children}
    </button>
  );
}

export function GameUI({
  snapshot,
  onTouchControl,
  onCycleCamera,
  onRestart,
  onPause,
  onResume,
  onSkipIntro,
  onRetryLoad,
}: GameUIProps) {
  const {
    phase,
    loadProgress,
    loadLabel,
    backgroundLoadingLabel,
    errorMessage,
    speedKmh,
    steerNormalized,
    gear,
    vehicleStatus,
    doorState,
    objectiveStage,
    objectiveText,
    cameraMode,
    distanceToBay,
  } = snapshot;

  // Loading Overlay
  if (phase === 'loading') {
    return (
      <div className="fixed inset-0 z-20 flex flex-col items-center justify-center bg-[#090d14] px-6 text-slate-100">
        <div className="w-full max-w-md space-y-6 text-center">
          <div className="space-y-1.5">
            <p className="text-xs font-medium tracking-[0.22em] text-amber-400 uppercase">
              3D Drive Experience
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-wider text-white">
              STAR PARK
            </h1>
          </div>

          <div className="space-y-2.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800 border border-slate-700/70">
              <div
                className="h-full bg-amber-400 transition-all duration-200"
                style={{ width: `${Math.max(4, loadProgress)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="truncate pr-3">{loadLabel}</span>
              <span className="font-telemetry text-slate-200 shrink-0">
                {loadProgress}%
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Error Overlay
  if (phase === 'error') {
    return (
      <div className="fixed inset-0 z-20 flex flex-col items-center justify-center bg-[#090d14] px-6 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-[#111824] p-6 text-center space-y-4">
          <h2 className="font-display text-xl font-bold text-white">
            Erro ao carregar modelos 3D
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            {errorMessage ||
              'Não foi possível baixar os modelos do repositório.'}
          </p>
          <button
            type="button"
            onClick={onRetryLoad}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  const steerPercent = Math.round(steerNormalized * 50); // -50..+50 offset from center
  const isDoorOpen = doorState === 'open' || doorState === 'opening';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between">
      {/* Top Minimalist HUD */}
      <header className="w-full px-3 pt-3 sm:px-5 sm:pt-4 flex items-start justify-between gap-2">
        {/* Top-Left: Brand + Vehicle State + Speed */}
        <div className="pointer-events-auto flex items-center gap-3 sm:gap-4 rounded-xl bg-[#0a0f18]/88 border border-white/12 px-3.5 py-2 sm:px-4 sm:py-2.5">
          <div className="flex flex-col">
            <span className="font-display text-sm sm:text-base font-bold tracking-wider text-white whitespace-nowrap">
              STAR PARK
            </span>
            <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
              {vehicleStatus}
            </span>
          </div>

          <div className="h-7 w-px bg-white/10" aria-hidden="true" />

          <div className="flex items-baseline gap-1.5">
            <span className="font-display font-telemetry text-2xl sm:text-3xl font-bold text-amber-400 leading-none">
              {speedKmh}
            </span>
            <span className="text-[10px] font-semibold tracking-wider text-slate-400">
              KM/H
            </span>
          </div>

          <div className="hidden xs:flex sm:flex items-center gap-2">
            <div className="h-7 w-px bg-white/10" aria-hidden="true" />
            <div className="flex flex-col items-center min-w-[28px]">
              <span className="font-telemetry text-sm font-bold text-sky-400 leading-none">
                {gear}
              </span>
              <div className="mt-1.5 relative w-10 h-1 rounded-full bg-slate-700 overflow-hidden">
                <div
                  className="absolute top-0 h-full w-3 rounded-full bg-amber-400"
                  style={{ left: `calc(50% + ${steerPercent}% - 6px)` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Top-Center: Compact Objective Bar (Desktop & Wide Screens) */}
        <div className="hidden md:flex items-center gap-3 rounded-xl bg-[#0a0f18]/88 border border-white/12 px-4 py-2.5">
          <span
            className={`text-xs font-semibold whitespace-nowrap ${
              objectiveStage === 'completed'
                ? 'text-emerald-400'
                : isDoorOpen
                  ? 'text-sky-400'
                  : 'text-amber-400'
            }`}
          >
            {objectiveStage === 'completed'
              ? 'Concluído'
              : distanceToBay > 0
                ? `${distanceToBay} m`
                : 'Na Vaga'}
          </span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="text-xs sm:text-sm font-medium text-slate-100 whitespace-nowrap">
            {objectiveText}
          </span>
        </div>

        {/* Top-Right: Utility Actions (Camera, Restart, Pause) */}
        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onCycleCamera}
            title="Alternar câmera (C)"
            className="h-10 px-2.5 sm:px-3 rounded-xl bg-[#0a0f18]/88 border border-white/12 text-slate-200 hover:text-white hover:border-white/25 flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
          >
            <Camera className="w-4 h-4 text-sky-400" />
            <span className="hidden sm:inline">{CAMERA_LABELS[cameraMode]}</span>
          </button>

          <button
            type="button"
            onClick={onRestart}
            title="Reiniciar posição (R)"
            className="h-10 w-10 sm:w-auto sm:px-3 rounded-xl bg-[#0a0f18]/88 border border-white/12 text-slate-200 hover:text-white hover:border-white/25 flex items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span className="hidden sm:inline">Reiniciar</span>
          </button>

          {phase === 'playing' && (
            <button
              type="button"
              onClick={onPause}
              title="Pausar (P)"
              aria-label="Pausar"
              className="h-10 w-10 rounded-xl bg-[#0a0f18]/88 border border-white/12 text-slate-200 hover:text-white hover:border-white/25 flex items-center justify-center shrink-0 transition-colors"
            >
              <Pause className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Mobile Compact Objective Strip */}
      <div className="md:hidden px-3 pt-1.5 flex justify-center">
        <div className="rounded-lg bg-[#0a0f18]/84 border border-white/10 px-3 py-1 flex items-center gap-2 text-xs">
          <span
            className={`font-semibold whitespace-nowrap ${
              objectiveStage === 'completed'
                ? 'text-emerald-400'
                : isDoorOpen
                  ? 'text-sky-400'
                  : 'text-amber-400'
            }`}
          >
            {objectiveStage === 'completed'
              ? 'Estacionado'
              : `${distanceToBay} m`}
          </span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-100 truncate max-w-[230px]">
            {objectiveText}
          </span>
        </div>
      </div>

      {/* Subtle Background Campus Streaming Text */}
      {backgroundLoadingLabel && (
        <div className="px-4 pt-1 flex justify-center">
          <span className="text-[11px] font-medium text-slate-300/85 bg-[#0a0f18]/70 px-2.5 py-0.5 rounded-md border border-white/8">
            {backgroundLoadingLabel}
          </span>
        </div>
      )}

      {/* Center Overlays (Intro Prompt / Pause / Arrival Parked) */}
      <div className="flex-1 flex items-center justify-center px-4">
        {phase === 'intro' && (
          <div className="pointer-events-auto mt-auto mb-6 flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={onSkipIntro}
              className="rounded-xl bg-[#0a0f18]/90 border border-amber-400/40 px-5 py-2.5 text-xs sm:text-sm font-semibold text-amber-300 hover:bg-amber-500 hover:text-slate-950 transition-colors whitespace-nowrap"
            >
              Assumir Controle Agora
            </button>
          </div>
        )}

        {phase === 'paused' && (
          <div className="pointer-events-auto w-full max-w-xs rounded-2xl bg-[#0b111c]/95 border border-white/15 p-6 text-center space-y-4">
            <div className="space-y-1">
              <h2 className="font-display text-2xl font-bold text-white tracking-wide">
                Jogo Pausado
              </h2>
              <p className="text-xs text-slate-400">
                Use WASD ou os controles na tela para dirigir até o Star Park.
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onResume}
                className="w-full h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                Continuar
              </button>
              <button
                type="button"
                onClick={onRestart}
                className="w-full h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                Reiniciar Percurso
              </button>
            </div>
          </div>
        )}

        {phase === 'parked' && (
          <div className="pointer-events-auto w-full max-w-sm rounded-2xl bg-[#0b111c]/95 border border-emerald-400/35 p-6 text-center space-y-4">
            <div className="mx-auto w-11 h-11 rounded-full bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-2xl font-bold text-white tracking-wide">
                Bem-vindo ao Star Park
              </h2>
              <p className="text-sm text-slate-300">
                Você entrou pelas portas automáticas e estacionou na vaga VIP com
                segurança.
              </p>
            </div>
            <button
              type="button"
              onClick={onRestart}
              className="w-full h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Dirigir Novamente
            </button>
          </div>
        )}
      </div>

      {/* Fixed Bottom Controls (Touch & Mouse, Simultaneous Multi-Touch, Fixed Size) */}
      {(phase === 'playing' || phase === 'intro') && (
        <footer className="w-full px-3 sm:px-6 pb-[max(0.85rem,env(safe-area-inset-bottom))] flex items-end justify-between gap-4">
          {/* Left Side: Steer Left & Steer Right */}
          <div className="pointer-events-auto flex items-center gap-2.5 sm:gap-3">
            <HoldButton
              label="Virar à esquerda"
              control="steerLeft"
              onChange={onTouchControl}
              className="w-[68px] h-[64px] sm:w-[76px] sm:h-[70px] bg-[#0a0f18]/85 border-white/15 text-slate-100"
              activeClassName="w-[68px] h-[64px] sm:w-[76px] sm:h-[70px] bg-amber-500/25 border-amber-400 text-amber-300"
            >
              <ChevronLeft className="w-7 h-7" />
              <span className="text-[10px] font-semibold tracking-wide">
                ESQ
              </span>
            </HoldButton>

            <HoldButton
              label="Virar à direita"
              control="steerRight"
              onChange={onTouchControl}
              className="w-[68px] h-[64px] sm:w-[76px] sm:h-[70px] bg-[#0a0f18]/85 border-white/15 text-slate-100"
              activeClassName="w-[68px] h-[64px] sm:w-[76px] sm:h-[70px] bg-amber-500/25 border-amber-400 text-amber-300"
            >
              <ChevronRight className="w-7 h-7" />
              <span className="text-[10px] font-semibold tracking-wide">
                DIR
              </span>
            </HoldButton>
          </div>

          {/* Subtle Desktop Keyboard Hint */}
          <div className="hidden lg:flex items-center gap-2 text-[11px] text-slate-400 pb-2">
            <span>WASD / Setas para dirigir</span>
            <span aria-hidden="true">·</span>
            <span>Arraste na tela para girar câmera</span>
          </div>

          {/* Right Side: Brake/Reverse & Accelerate */}
          <div className="pointer-events-auto flex items-center gap-2.5 sm:gap-3">
            <HoldButton
              label="Frear ou Ré"
              control="brakeOrReverse"
              onChange={onTouchControl}
              className="w-[72px] h-[64px] sm:w-[80px] sm:h-[70px] bg-[#0a0f18]/85 border-white/15 text-rose-300"
              activeClassName="w-[72px] h-[64px] sm:w-[80px] sm:h-[70px] bg-rose-500/30 border-rose-400 text-rose-200"
            >
              <ChevronDown className="w-6 h-6" />
              <span className="text-[10px] font-semibold tracking-wide">
                FREIO/RÉ
              </span>
            </HoldButton>

            <HoldButton
              label="Acelerar"
              control="throttle"
              onChange={onTouchControl}
              className="w-[76px] h-[64px] sm:w-[86px] sm:h-[70px] bg-[#0a0f18]/85 border-amber-400/35 text-amber-300"
              activeClassName="w-[76px] h-[64px] sm:w-[86px] sm:h-[70px] bg-amber-500/30 border-amber-400 text-amber-200"
            >
              <ChevronUp className="w-7 h-7" />
              <span className="text-[10px] font-semibold tracking-wide">
                ACELERAR
              </span>
            </HoldButton>
          </div>
        </footer>
      )}
    </div>
  );
}
