// Iconos de linea para los controles tactiles. SVG propios: los simbolos de texto cambian de forma con cada movil.

import type { ReactNode } from "react";

const PATHS = {
  pause: <><path d="M9 6v12" /><path d="M15 6v12" /></>,
  camera: <><path d="M4 8h3l1.6-2h6.8L17 8h3v10H4z" /><circle cx="12" cy="13" r="3.2" /></>,
  back: <><path d="M9 5 4 10l5 5" /><path d="M4 10h9a6 6 0 0 1 0 12h-1" transform="translate(0 -2)" /></>,
  hand: <><path d="M7 12V7.5a1.4 1.4 0 0 1 2.8 0V11" /><path d="M9.8 11V5.6a1.4 1.4 0 0 1 2.8 0V11" /><path d="M12.6 11V6.6a1.4 1.4 0 0 1 2.8 0V12" /><path d="M15.4 11.4V9a1.3 1.3 0 0 1 2.6 0v5.4a5.6 5.6 0 0 1-5.6 5.6c-2.6 0-4-1.200-5.200-3.400L5 13.200c-.6-1.200 1-2.200 2-1.200" /></>,
  light: <><path d="M4 10h8l4-3v10l-4-3H4z" /><path d="M19 8.500 21 7" /><path d="M19.500 12H22" /><path d="M19 15.500 21 17" /></>,
  bite: <><path d="M4 8c5-3 11-3 16 0l-2.200 4-2.400-3-1.700 4L12 9l-1.700 4-1.700-4-2.400 3z" /><path d="M5 17c4.500 2.600 9.500 2.600 14 0" /></>,
  run: <><path d="m6 6 6 6-6 6" /><path d="m12.500 6 6 6-6 6" /></>,
  sonar: <><circle cx="12" cy="12" r="1.600" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="8.600" /></>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Ico({ name }: { name: IconName }) {
  return (
    <svg className="touch-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
