import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react'
import { useTriCaster } from '#/lib/tricaster'
import type { AudioMixerPrefix } from '#/lib/tricaster/shortcuts.gen'
import { type ChannelFade, FadeEngine } from './fade-engine'

const Ctx = createContext<FadeEngine | null>(null)

/**
 * Lives at the app root (inside TriCasterProvider) so a fade keeps running
 * when you leave the audio page.
 */
export function FadeEngineProvider({ children }: { children: ReactNode }) {
  const tc = useTriCaster()
  const engine = useMemo(() => new FadeEngine(tc), [tc])
  useEffect(() => () => engine.dispose(), [engine])
  return <Ctx.Provider value={engine}>{children}</Ctx.Provider>
}

export function useFadeEngine(): FadeEngine {
  const e = useContext(Ctx)
  if (!e) throw new Error('useFadeEngine must be used inside <FadeEngineProvider>')
  return e
}

/** The fade running on a channel right now, if any. */
export function useChannelFade(ch: AudioMixerPrefix): ChannelFade | undefined {
  const e = useFadeEngine()
  return useSyncExternalStore(
    useCallback((cb) => e.subscribe(cb), [e]),
    () => e.get(ch),
    () => undefined,
  )
}

/** Progress (0..1) of a group's fades, or undefined when none are running. */
export function useGroupFade(group: string): number | undefined {
  const e = useFadeEngine()
  return useSyncExternalStore(
    useCallback((cb) => e.subscribe(cb), [e]),
    () => e.groupProgress(group),
    () => undefined,
  )
}

export function useAnyFade(): boolean {
  const e = useFadeEngine()
  return useSyncExternalStore(
    useCallback((cb) => e.subscribe(cb), [e]),
    () => e.active,
    () => false,
  )
}
