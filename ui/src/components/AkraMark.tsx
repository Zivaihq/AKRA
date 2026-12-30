import React from 'react';

interface AkraMarkProps {
  size?: number;
  className?: string;
  [key: string]: unknown;
}

/* Neutral square mark that replaces the animated robot head. Extra props from
   the old head (state, color, shape) are accepted and ignored so the same
   call sites keep working. */
export function AkraMark({ size = 40, className = '' }: AkraMarkProps) {
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 inline-flex items-center justify-center font-semibold select-none ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: 0,
        background: '#007aff',
        color: '#ffffff',
        fontSize: Math.max(10, Math.round(size * 0.38)),
        lineHeight: 1,
      }}
    >
      A
    </span>
  );
}
