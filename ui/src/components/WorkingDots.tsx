import React from 'react';

interface WorkingDotsProps {
  size?: number;
}

export function WorkingDots({ size = 3.5 }: WorkingDotsProps) {
  return (
    <span className="inline-flex items-center gap-1 shrink-0 ml-1.5" title="Busy">
      <span
        style={{ width: `${size}px`, height: `${size}px` }}
        className="rounded-full bg-amber-400 animate-bounce [animation-delay:-0.3s]"
      />
      <span
        style={{ width: `${size}px`, height: `${size}px` }}
        className="rounded-full bg-amber-400 animate-bounce [animation-delay:-0.15s]"
      />
      <span
        style={{ width: `${size}px`, height: `${size}px` }}
        className="rounded-full bg-amber-400 animate-bounce"
      />
    </span>
  );
}
