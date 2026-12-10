import React, { useState } from 'react';
import {
  UPPER_BODY_ZONES,
  formatPainTimestamp,
} from '../utils/painAnalytics';

const TIER_STYLES = {
  mild: {
    gradId: 'pain-glow-mild',
    stroke: '#d97706',
    fill: '#fef3c7',
    badgeBg: 'bg-amber-100 text-amber-900 border-amber-300',
    glowStart: 'rgba(245, 158, 11, 0.72)',
    glowEnd: 'rgba(245, 158, 11, 0)',
  },
  moderate: {
    gradId: 'pain-glow-moderate',
    stroke: '#ea580c',
    fill: '#ffedd5',
    badgeBg: 'bg-orange-100 text-orange-900 border-orange-300',
    glowStart: 'rgba(249, 115, 22, 0.78)',
    glowEnd: 'rgba(249, 115, 22, 0)',
  },
  severe: {
    gradId: 'pain-glow-severe',
    stroke: '#e11d48',
    fill: '#ffe4e6',
    badgeBg: 'bg-rose-100 text-rose-900 border-rose-300',
    glowStart: 'rgba(244, 63, 94, 0.85)',
    glowEnd: 'rgba(244, 63, 94, 0)',
  },
};

export default function UpperBodyPainMap({
  mode = 'input', // 'input' | 'heatmap'
  selectedZoneIds = [],
  onToggleZone = null,
  zoneStats = {},
}) {
  const [inspectedZoneId, setInspectedZoneId] = useState(null);
  const [hoveredInputZoneId, setHoveredInputZoneId] = useState(null);

  const inspectedStat =
    mode === 'heatmap' &&
    inspectedZoneId &&
    zoneStats?.[inspectedZoneId]?.count > 0
      ? zoneStats[inspectedZoneId]
      : null;

  const inspectedZoneMeta = inspectedStat
    ? UPPER_BODY_ZONES.find((z) => z.id === inspectedStat.zoneId)
    : null;

  return (
    <div className="relative w-full flex flex-col items-center select-none">
      {/* Anatomical Orientation Header */}
      <div className="w-full flex items-center justify-between px-3 mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
        <span>R (Anatomical Right)</span>
        <span>Front-Facing Upper Body</span>
        <span>L (Anatomical Left)</span>
      </div>

      {/* Main Responsive SVG Container */}
      <div className="relative w-full max-w-[340px] aspect-[320/340]">
        <svg
          viewBox="0 0 320 340"
          className="w-full h-full overflow-visible"
          role="img"
          aria-label="Interactive Upper-Body Anatomical Diagram"
        >
          <defs>
            {/* Radial Heatmap Glows (Rendered on SVG zones only when log count > 0) */}
            <radialGradient id="pain-glow-mild" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={TIER_STYLES.mild.glowStart} />
              <stop offset="65%" stopColor="rgba(245, 158, 11, 0.25)" />
              <stop offset="100%" stopColor={TIER_STYLES.mild.glowEnd} />
            </radialGradient>

            <radialGradient id="pain-glow-moderate" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={TIER_STYLES.moderate.glowStart} />
              <stop offset="65%" stopColor="rgba(249, 115, 22, 0.28)" />
              <stop offset="100%" stopColor={TIER_STYLES.moderate.glowEnd} />
            </radialGradient>

            <radialGradient id="pain-glow-severe" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={TIER_STYLES.severe.glowStart} />
              <stop offset="65%" stopColor="rgba(244, 63, 94, 0.34)" />
              <stop offset="100%" stopColor={TIER_STYLES.severe.glowEnd} />
            </radialGradient>

            <linearGradient id="body-silhouette-grad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#f1f5f9" />
            </linearGradient>
          </defs>

          {/* Subtle Clinical Anatomical Guide Lines */}
          <line x1="160" y1="16" x2="160" y2="322" stroke="#e2e8f0" strokeWidth="1" strokeDasharray="3 4" />
          <line x1="28" y1="118" x2="292" y2="118" stroke="#e2e8f0" strokeWidth="1" strokeDasharray="3 4" />

          {/* Minimalist Anatomical Upper-Body Vector Silhouette */}
          <g fill="url(#body-silhouette-grad)" stroke="#94a3b8" strokeWidth="1.75" strokeLinejoin="round">
            {/* Head */}
            <ellipse cx="160" cy="38" rx="22" ry="26" />
            {/* Neck base */}
            <path d="M 145 60 L 143 84 L 177 84 L 175 60" />

            {/* Right Arm (Viewer's Left - Anatomical Right) */}
            <path d="M 102 104 C 82 108 72 126 67 150 L 58 194 L 44 256 C 41 268 38 286 44 294 C 49 300 58 296 62 284 L 68 260 L 82 200 L 96 146 L 106 146" />

            {/* Left Arm (Viewer's Right - Anatomical Left) */}
            <path d="M 218 104 C 238 108 248 126 253 150 L 262 194 L 276 256 C 279 268 282 286 276 294 C 271 300 262 296 258 284 L 252 260 L 238 200 L 224 146 L 214 146" />

            {/* Shoulders, Clavicle, Upper Torso & Ribcage */}
            <path d="M 143 84 C 128 94 114 100 102 104 C 102 124 104 140 108 158 L 114 238 C 115 262 117 286 118 308 L 202 308 C 203 286 205 262 206 238 L 212 158 C 216 140 218 124 218 104 C 206 100 192 94 177 84 Z" />
          </g>

          {/* Subtle Anatomical Contours (Clavicle & Sternum lines) */}
          <g fill="none" stroke="#cbd5e1" strokeWidth="1.2" strokeLinecap="round">
            <path d="M 146 98 Q 124 102 106 112" />
            <path d="M 174 98 Q 196 102 214 112" />
            <path d="M 122 146 Q 140 156 156 150" />
            <path d="M 198 146 Q 180 156 164 150" />
            <line x1="160" y1="108" x2="160" y2="176" />
          </g>

          {/* Interactive 8 Upper-Body Anatomical Zones */}
          {UPPER_BODY_ZONES.map((zone) => {
            const stat = zoneStats?.[zone.id] || { count: 0, tier: 'none' };
            const hasLogs = mode === 'heatmap' && stat.count > 0;
            const tierStyle = hasLogs ? TIER_STYLES[stat.tier] : null;
            const isSelected = mode === 'input' && selectedZoneIds.includes(zone.id);
            const isHovered =
              (mode === 'input' && hoveredInputZoneId === zone.id) ||
              (mode === 'heatmap' && inspectedZoneId === zone.id);

            return (
              <g
                key={zone.id}
                role="button"
                tabIndex={0}
                aria-label={`${zone.label}${hasLogs ? `: ${stat.count} reports` : ''}`}
                onClick={() => {
                  if (mode === 'input' && onToggleZone) {
                    onToggleZone(zone.id);
                  } else if (mode === 'heatmap' && stat.count > 0) {
                    setInspectedZoneId((prev) => (prev === zone.id ? null : zone.id));
                  }
                }}
                onMouseEnter={() => {
                  if (mode === 'input') {
                    setHoveredInputZoneId(zone.id);
                  } else if (mode === 'heatmap' && stat.count > 0) {
                    setInspectedZoneId(zone.id);
                  }
                }}
                onMouseLeave={() => {
                  if (mode === 'input') {
                    setHoveredInputZoneId(null);
                  } else if (mode === 'heatmap') {
                    setInspectedZoneId((prev) => (prev === zone.id ? null : prev));
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (mode === 'input' && onToggleZone) {
                      onToggleZone(zone.id);
                    } else if (mode === 'heatmap' && stat.count > 0) {
                      setInspectedZoneId((prev) => (prev === zone.id ? null : zone.id));
                    }
                  }
                }}
                className={
                  mode === 'input' || hasLogs ? 'cursor-pointer focus:outline-none' : 'cursor-default focus:outline-none'
                }
              >
                {/* Heatmap Soft Radial Glow — rendered ONLY when count > 0 */}
                {hasLogs && tierStyle && (
                  <circle
                    cx={zone.cx}
                    cy={zone.cy}
                    r={zone.r + 18}
                    fill={`url(#${tierStyle.gradId})`}
                    pointerEvents="none"
                  />
                )}

                {/* Patient Check-In Active Selection Ring */}
                {isSelected && (
                  <circle
                    cx={zone.cx}
                    cy={zone.cy}
                    r={zone.r + 6}
                    fill="rgba(2, 132, 199, 0.14)"
                    stroke="#0284c7"
                    strokeWidth="2"
                    pointerEvents="none"
                  />
                )}

                {/* Zone Target Circle */}
                <circle
                  cx={zone.cx}
                  cy={zone.cy}
                  r={zone.r}
                  fill={
                    mode === 'input'
                      ? isSelected
                        ? 'rgba(14, 165, 233, 0.25)'
                        : isHovered
                          ? 'rgba(14, 165, 233, 0.10)'
                          : 'rgba(255, 255, 255, 0.68)'
                      : hasLogs && tierStyle
                        ? tierStyle.fill
                        : 'rgba(255, 255, 255, 0.38)'
                  }
                  stroke={
                    mode === 'input'
                      ? isSelected
                        ? '#0284c7'
                        : isHovered
                          ? '#38bdf8'
                          : '#94a3b8'
                      : hasLogs && tierStyle
                        ? tierStyle.stroke
                        : '#cbd5e1'
                  }
                  strokeWidth={isSelected || hasLogs || isHovered ? 2.2 : 1.3}
                  strokeDasharray={mode === 'input' && !isSelected ? '3 2' : hasLogs ? undefined : '2 3'}
                />

                {/* Inner Pin / Real Count Label */}
                {mode === 'heatmap' && hasLogs ? (
                  <text
                    x={zone.cx}
                    y={zone.cy + 4}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="800"
                    fill={tierStyle.stroke}
                    pointerEvents="none"
                  >
                    {stat.count}
                  </text>
                ) : (
                  <circle
                    cx={zone.cx}
                    cy={zone.cy}
                    r={isSelected ? 4.5 : 3}
                    fill={
                      isSelected
                        ? '#0284c7'
                        : isHovered
                          ? '#0ea5e9'
                          : '#94a3b8'
                    }
                    pointerEvents="none"
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Patient Mode Hover Label */}
        {mode === 'input' && hoveredInputZoneId && (
          <div className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 bg-slate-900/95 text-white text-[11px] font-bold px-3 py-1 rounded-full shadow-lg whitespace-nowrap">
            {UPPER_BODY_ZONES.find((z) => z.id === hoveredInputZoneId)?.label}
          </div>
        )}

        {/* Doctor Heatmap Real Floating Tooltip Card (strictly real computed logs, never shown on 0 logs) */}
        {mode === 'heatmap' && inspectedStat && inspectedZoneMeta && (
          <div
            className="z-30 w-64 bg-white/98 backdrop-blur-md rounded-2xl shadow-2xl border border-slate-200 p-3.5 text-xs space-y-1.5 animate-fade-in"
            style={{
              position: 'absolute',
              left: inspectedZoneMeta.cx > 180 ? 'auto' : '8px',
              right: inspectedZoneMeta.cx > 180 ? '8px' : 'auto',
              top: inspectedZoneMeta.cy > 190 ? '12px' : 'auto',
              bottom: inspectedZoneMeta.cy > 190 ? 'auto' : '12px',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-black text-slate-900">
                {inspectedStat.label}: {inspectedStat.mostCommonSensation} — {inspectedStat.count}{' '}
                {inspectedStat.count === 1 ? 'report' : 'reports'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                  TIER_STYLES[inspectedStat.tier]?.badgeBg || 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                Avg. Severity: {inspectedStat.severityText} ({inspectedStat.avgSeverityRounded}/10)
              </span>
            </div>

            <div className="text-[11px] text-slate-500 font-medium">
              Last logged: {formatPainTimestamp(inspectedStat.latestLog?.createdAt)}
            </div>

            {inspectedStat.latestLog?.notes && inspectedStat.latestLog.notes.trim() && (
              <div className="p-2 rounded-xl bg-slate-50 border border-slate-200/70 text-[11px] text-slate-700 italic leading-snug">
                &ldquo;{inspectedStat.latestLog.notes.trim()}&rdquo;
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
