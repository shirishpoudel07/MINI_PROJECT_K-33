import React from 'react';

/**
 * Ice Sheet - 4-Layer Aura Gradient Background
 * Base Backdrop: #faf8f2 (on body)
 * Transparent 4-layer CSS blend-mode stack behind z-index: 1 content wrapper
 */
export default function AuraBackground({ className = '', style = {}, children, isFixed = false }) {
  if (isFixed) {
    return (
      <div
        className={`aura-fixed-backdrop ${className}`}
        aria-hidden="true"
        style={style}
      >
        <div className="aura-layer-1" aria-hidden="true" />
        <div className="aura-layer-2" aria-hidden="true" />
        <div className="aura-layer-3" aria-hidden="true" />
        <div className="aura-layer-4" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div
      className={`aura-bg relative min-h-screen ${className}`}
      style={{
        overflowX: 'hidden',
        ...style
      }}
    >
      <div className="aura-layer-1" aria-hidden="true" />
      <div className="aura-layer-2" aria-hidden="true" />
      <div className="aura-layer-3" aria-hidden="true" />
      <div className="aura-layer-4" aria-hidden="true" />

      {children && (
        <div className="relative z-[1] w-full h-full flex flex-col">
          {children}
        </div>
      )}
    </div>
  );
}
