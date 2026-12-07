import React, { createContext, useCallback, useContext, useState } from 'react';
import type { LinkItem, OpenerConfig } from '../types';
import { InAppPlayerModal } from '../components/InAppPlayerModal';
import {
  getPlayerWindowMode,
  getTauriInvoke,
  openTauriBrowserWindow,
  openTauriPlayerWindow,
} from '../utils/links';
import { resolvePlayableMedia } from '../utils/player';

export interface PlayerSession {
  title: string;
  links: LinkItem[];
  initialIndex: number;
}

interface PlayerContextValue {
  openInAppPlayer: (session: PlayerSession) => void;
  closeInAppPlayer: () => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export const PlayerProvider: React.FC<{
  children: React.ReactNode;
  localOpenMode: string;
  openerCfg: OpenerConfig;
  onToast: (msg: string) => void;
}> = ({ children, localOpenMode, openerCfg, onToast }) => {
  const [session, setSession] = useState<PlayerSession | null>(null);

  const openInAppPlayer = useCallback(
    (next: PlayerSession) => {
      const target = next.links[Math.max(0, Math.min(next.links.length - 1, next.initialIndex))] || next.links[0];
      const media = target?.url ? resolvePlayableMedia(target.url) : null;
      const inTauri = Boolean(getTauriInvoke());
      const mode = getPlayerWindowMode();

      if (inTauri && target?.url && media && media.mode !== 'video') {
        if (mode === 'browser_app') {
          void openTauriBrowserWindow(target.url, onToast);
          return;
        }
        if (mode === 'native_window') {
          void openTauriPlayerWindow(target.url, target.label || next.title, onToast);
          return;
        }
      }

      setSession(next);
    },
    [onToast]
  );

  const closeInAppPlayer = useCallback(() => {
    setSession(null);
  }, []);

  return (
    <PlayerContext.Provider value={{ openInAppPlayer, closeInAppPlayer }}>
      {children}
      {session && (
        <InAppPlayerModal
          session={session}
          localOpenMode={localOpenMode}
          openerCfg={openerCfg}
          onClose={closeInAppPlayer}
          onToast={onToast}
        />
      )}
    </PlayerContext.Provider>
  );
};

export function useInAppPlayer(): PlayerContextValue | null {
  return useContext(PlayerContext);
}
