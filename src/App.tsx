/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { GameUI, type TouchControlKey } from './components/GameUI';
import { GameState, type GameSnapshot } from './game/GameState';
import { SceneManager } from './game/SceneManager';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class GameErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(err: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message:
        err instanceof Error
          ? err.message
          : 'Erro inesperado ao inicializar a aplicação 3D.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Star Park Drive ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="w-screen h-dvh bg-[#090d14] text-slate-100 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/35 bg-[#111824] p-6 text-center space-y-4">
            <h1 className="font-display text-xl font-bold text-white">
              Não foi possível iniciar a cena 3D
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
            >
              Recarregar experiência
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

function StarParkGame() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const gameStateRef = useRef<GameState | null>(null);
  const sceneManagerRef = useRef<SceneManager | null>(null);

  if (!gameStateRef.current) {
    gameStateRef.current = new GameState();
  }

  const [snapshot, setSnapshot] = useState<GameSnapshot>(
    () => gameStateRef.current!.snapshot,
  );

  useEffect(() => {
    const gameState = gameStateRef.current!;
    const unsubscribe = gameState.subscribe(setSnapshot);

    const container = mountRef.current;
    if (!container) return unsubscribe;

    let manager: SceneManager | null = null;
    try {
      manager = new SceneManager(container, gameState);
      sceneManagerRef.current = manager;
      void manager.initialize();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao inicializar o renderizador WebGL.';
      gameState.update({ phase: 'error', errorMessage: msg }, true);
    }

    return () => {
      unsubscribe();
      manager?.dispose();
      sceneManagerRef.current = null;
    };
  }, []);

  const handleTouchControl = useCallback(
    (control: TouchControlKey, active: boolean) => {
      sceneManagerRef.current?.setTouchControl(control, active);
    },
    [],
  );

  const handleRetryLoad = () => {
    const container = mountRef.current;
    const gameState = gameStateRef.current;
    if (!container || !gameState) return;
    sceneManagerRef.current?.dispose();
    sceneManagerRef.current = null;
    try {
      const manager = new SceneManager(container, gameState);
      sceneManagerRef.current = manager;
      void manager.initialize();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao inicializar o renderizador WebGL.';
      gameState.update({ phase: 'error', errorMessage: msg }, true);
    }
  };

  return (
    <main className="relative w-screen h-dvh min-h-[320px] overflow-hidden bg-[#090d14]">
      <div
        ref={mountRef}
        className="absolute inset-0 w-full h-full"
        aria-label="Cenário 3D Star Park Drive Experience"
      />
      <GameUI
        snapshot={snapshot}
        onTouchControl={handleTouchControl}
        onCycleCamera={() => sceneManagerRef.current?.cycleCamera()}
        onRestart={() => sceneManagerRef.current?.restart()}
        onPause={() => sceneManagerRef.current?.pause()}
        onResume={() => sceneManagerRef.current?.resume()}
        onSkipIntro={() => sceneManagerRef.current?.skipIntro()}
        onRetryLoad={handleRetryLoad}
      />
    </main>
  );
}

export default function App() {
  return (
    <GameErrorBoundary>
      <StarParkGame />
    </GameErrorBoundary>
  );
}
