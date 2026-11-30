import React, { useMemo } from 'react';

interface VoiceWaveformProps {
  level: number; // 0..1
  source: 'mic' | 'agent' | 'idle';
  callState: 'idle' | 'ringing' | 'connected' | 'ended';
  tone?: 'light' | 'dark';
}

const BAR_COUNT = 29;

export const VoiceWaveform: React.FC<VoiceWaveformProps> = ({
  level,
  source,
  callState,
  tone = 'light',
}) => {
  const weights = useMemo(() => {
    const mid = (BAR_COUNT - 1) / 2;
    return Array.from({ length: BAR_COUNT }, (_, idx) => {
      const dist = Math.abs(idx - mid) / mid;
      const bell = Math.cos((dist * Math.PI) / 2);
      const harmonic = 0.72 + 0.28 * Math.sin(idx * 1.35);
      return Math.max(0.14, bell * harmonic);
    });
  }, []);

  const fillColor =
    callState === 'ringing'
      ? '#14B8A6'
      : source === 'agent'
      ? '#0D7A6E'
      : source === 'mic'
      ? '#0B3D61'
      : tone === 'light'
      ? '#CBD5E1'
      : '#334155';

  const maxH = 38;
  const viewW = BAR_COUNT * 7;

  return (
    <svg
      viewBox={`0 0 ${viewW} 44`}
      className="mx-auto h-11 w-full max-w-[260px]"
      aria-hidden="true"
    >
      {weights.map((weight, idx) => {
        const base = callState === 'ringing' ? 0.24 : 0.14;
        const activeBoost = callState === 'connected' ? level * weight * 0.92 : 0;
        const barH = Math.max(4, Math.min(maxH, (base + activeBoost) * maxH));
        const y = (44 - barH) / 2;
        return (
          <rect
            key={idx}
            x={idx * 7 + 2}
            y={y}
            width={3}
            height={barH}
            rx={1.5}
            fill={fillColor}
            className="transition-all duration-100"
          />
        );
      })}
    </svg>
  );
};
