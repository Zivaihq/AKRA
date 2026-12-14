/**
 * Pixel-perfect SVG icons reproducing the exact symbols from the screenshot.
 */

import React from 'react';

export function AppStoreIcon({ className = 'w-5 h-5 text-[#B2B6BE]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {/* Apple App Store tri-stick 'A' glyph */}
      <path d="M12 3.8L5.2 18" />
      <path d="M12 3.8L18.8 18" />
      <path d="M7 13.8h10" />
    </svg>
  );
}

export function FilesIcon({ className = 'w-5 h-5 text-[#B2B6BE]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {/* Folder icon with rounded tab & body matching macOS Finder */}
      <path d="M3.75 6.75A2.25 2.25 0 0 1 6 4.5h3.38a2.25 2.25 0 0 1 1.76.84l1.12 1.41a1.5 1.5 0 0 0 1.17.56H18a2.25 2.25 0 0 1 2.25 2.25v8.19A2.25 2.25 0 0 1 18 20H6a2.25 2.25 0 0 1-2.25-2.25V6.75Z" />
    </svg>
  );
}

export function ActionsIcon({ className = 'w-5 h-5 text-[#B2B6BE]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {/* Two stacked rounded rhombuses/layers matching Apple Shortcuts/Actions icon */}
      <path d="M12 4.2 4.2 8.5 12 12.8 19.8 8.5 12 4.2Z" />
      <path d="M4.2 13 12 17.3 19.8 13" />
    </svg>
  );
}

export function ClipboardIcon({ className = 'w-5 h-5 text-[#B2B6BE]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {/* Overlapping document sheets with rounded corners matching the screenshot */}
      <path d="M7 15.5H5.5A2.5 2.5 0 0 1 3 13V5.5A2.5 2.5 0 0 1 5.5 3h7A2.5 2.5 0 0 1 15 5.5V7" />
      <path d="M9 10a2 2 0 0 1 2-2h5l4 4v7a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V10Z" />
      <path d="M16 8v4h4" />
    </svg>
  );
}

export function MicIcon({ className = 'w-5 h-5 text-[#9CA3AF]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {/* Apple style microphone outline */}
      <rect x="8.5" y="3" width="7" height="11" rx="3.5" />
      <path d="M5 10v1.5a7 7 0 0 0 14 0V10" />
      <path d="M12 18.5V22" />
    </svg>
  );
}

export function CommandIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <span className={`inline-block font-sans ${className}`} style={{ fontFeatureSettings: '"tnum"' }}>
      ⌘
    </span>
  );
}
