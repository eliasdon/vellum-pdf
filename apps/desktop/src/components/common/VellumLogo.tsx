import React, { useId } from 'react';

interface VellumLogoProps {
  size?: number;
  className?: string;
}

/**
 * Brand mark for Vellum PDF — obsidian squircle with a folded-parchment & indigo-cyan V monogram.
 */
export const VellumLogo: React.FC<VellumLogoProps> = ({ size = 24, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${uid}-bg`} x1="16" y1="8" x2="112" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0D1226" />
          <stop offset="55%" stopColor="#111730" />
          <stop offset="100%" stopColor="#192140" />
        </linearGradient>
        <linearGradient id={`${uid}-rim`} x1="64" y1="6" x2="64" y2="122" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#64748B" stopOpacity="0.55" />
          <stop offset="40%" stopColor="#334155" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#0F172A" stopOpacity="0.5" />
        </linearGradient>
        <linearGradient id={`${uid}-ivory`} x1="25" y1="30" x2="64" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFDF7" />
          <stop offset="55%" stopColor="#F1F4FA" />
          <stop offset="100%" stopColor="#D7DFEE" />
        </linearGradient>
        <linearGradient id={`${uid}-crease`} x1="50" y1="74" x2="66" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#94A3B8" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#475569" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id={`${uid}-wing`} x1="94" y1="32" x2="54" y2="98" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7B61FF" />
          <stop offset="48%" stopColor="#5B7FFF" />
          <stop offset="100%" stopColor="#2FC4F6" />
        </linearGradient>
        <linearGradient id={`${uid}-ear`} x1="92" y1="31" x2="103" y2="43" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A5E4FF" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
      </defs>

      <rect x="6" y="6" width="116" height="116" rx="28" fill={`url(#${uid}-bg)`} />
      <rect
        x="6.75"
        y="6.75"
        width="114.5"
        height="114.5"
        rx="27.25"
        stroke={`url(#${uid}-rim)`}
        strokeWidth="1.5"
      />
      <path d="M23 31L51 43L67 74L52 96L23 31Z" fill={`url(#${uid}-ivory)`} />
      <path d="M52 96L67 74L63 67L52 96Z" fill={`url(#${uid}-crease)`} />
      <path d="M84 31H96L104 43L77 96H52L84 31Z" fill={`url(#${uid}-wing)`} />
      <path d="M96 31L104 43L93 40L96 31Z" fill={`url(#${uid}-ear)`} />
      <path
        d="M96 31L93 40L104 43"
        stroke="#E0F2FE"
        strokeOpacity="0.65"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </svg>
  );
};
