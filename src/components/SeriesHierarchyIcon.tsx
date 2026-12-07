import React from 'react';
import type { EntryKind } from '../types';

interface SeriesHierarchyIconProps {
  kind: EntryKind | string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

/**
 * Unified series-lineage icon system:
 * - main (正传): Root spine core node (Level 0)
 * - spinoff (一级外传): 1st-order curved branch off the root node (Level 1)
 * - sub_spinoff (外传的外传): 2nd-order nested curved branch off a spinoff (Level 2)
 * - movie (剧场版): Independent cinema node branching cleanly from the main stem
 */
export const SeriesHierarchyIcon: React.FC<SeriesHierarchyIconProps> = ({
  kind,
  size = 'md',
  className = '',
}) => {
  const normKind: EntryKind =
    kind === 'spinoff' || kind === 'sub_spinoff' || kind === 'movie' ? kind : 'main';

  const boxSize =
    size === 'xs'
      ? 'w-4 h-4 rounded-[5px]'
      : size === 'sm'
      ? 'w-5 h-5 rounded-[6px]'
      : 'w-6 h-6 rounded-[8px]';

  const svgSize = size === 'xs' ? 'w-3 h-3' : size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  const badgeTone =
    normKind === 'main'
      ? 'bg-gradient-to-br from-indigo-500 to-indigo-600 border-indigo-400/50 text-white shadow-[0_1px_2px_rgba(79,70,229,0.28)]'
      : normKind === 'spinoff'
      ? 'bg-gradient-to-br from-violet-100 to-indigo-50 border-violet-300/85 text-violet-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
      : normKind === 'sub_spinoff'
      ? 'bg-gradient-to-br from-amber-100 to-orange-50 border-amber-300/85 text-amber-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
      : 'bg-gradient-to-br from-sky-100 to-cyan-50 border-sky-300/85 text-sky-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]';

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 border ${boxSize} ${badgeTone} ${className}`}
      aria-hidden="true"
    >
      {normKind === 'main' && (
        <svg viewBox="0 0 20 20" fill="none" className={svgSize}>
          {/* Root core node + solid main vertical trunk + subtle branch hints */}
          <circle cx="7.5" cy="6" r="3" fill="currentColor" />
          <path
            d="M7.5 9V16.2"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M7.5 11.2C7.5 13 9.2 13.8 12.2 13.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity="0.52"
          />
          <circle cx="14" cy="13.8" r="1.6" fill="currentColor" opacity="0.52" />
        </svg>
      )}

      {normKind === 'spinoff' && (
        <svg viewBox="0 0 20 20" fill="none" className={svgSize}>
          {/* Faint parent root + primary curved branch -> solid 1st-level spinoff node */}
          <circle cx="5.8" cy="5.2" r="2" fill="currentColor" opacity="0.4" />
          <path
            d="M5.8 7.2V10.6C5.8 12.7 7.3 13.8 9.6 13.8H11.8"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="14.2" cy="13.8" r="2.8" fill="currentColor" />
        </svg>
      )}

      {normKind === 'sub_spinoff' && (
        <svg viewBox="0 0 20 20" fill="none" className={svgSize}>
          {/* Faint root -> faint 1st-level node -> curved secondary branch -> solid 2nd-level node */}
          <circle cx="4.8" cy="4.4" r="1.6" fill="currentColor" opacity="0.34" />
          <path
            d="M4.8 6V8.4C4.8 9.6 5.6 10.2 6.8 10.2H8.4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.46"
          />
          <circle cx="9.6" cy="10.2" r="1.7" fill="currentColor" opacity="0.52" />
          <path
            d="M9.6 11.9V13.4C9.6 14.8 10.5 15.5 12 15.5H13.2"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
          <circle cx="15.2" cy="15.5" r="2.4" fill="currentColor" />
        </svg>
      )}

      {normKind === 'movie' && (
        <svg viewBox="0 0 20 20" fill="none" className={svgSize}>
          {/* Unified stem -> cinema diamond/prism feature node */}
          <circle cx="5.5" cy="5.5" r="1.9" fill="currentColor" opacity="0.42" />
          <path
            d="M5.5 7.4V10.8C5.5 12.6 6.8 13.6 8.8 13.6H10.5"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
          <rect
            x="11"
            y="10.1"
            width="5.6"
            height="5.6"
            rx="1.5"
            fill="currentColor"
          />
        </svg>
      )}
    </span>
  );
};
