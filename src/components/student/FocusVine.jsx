import { useEffect, useId, useRef, useState } from 'react';
import vine from './focus-art/pomodoro-vine.webp';
import growthMap from './focus-art/vine-growth-map.png';
import { useMediaQuery } from '../../lib/useMediaQuery.js';

export default function FocusVine({ elapsed, running }) {
  const id = useId();
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const tick = useRef({ elapsed, at: Date.now() });
  const [frameElapsed, setFrameElapsed] = useState(elapsed);
  useEffect(() => {
    tick.current = { elapsed, at: Date.now() };
  }, [elapsed]);
  useEffect(() => {
    if (!running || reducedMotion) return undefined;
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      const { elapsed: base, at } = tick.current;
      if (base < 1_200_000) setFrameElapsed(base + Math.max(0, Math.min(1000, Date.now() - at)));
    }, 100);
    return () => window.clearInterval(interval);
  }, [running, reducedMotion]);
  const seconds = (running && !reducedMotion ? Math.max(elapsed, frameElapsed) : elapsed) / 1000;
  const progress = reducedMotion ? Math.floor(seconds / 30) * 30 : seconds;
  const growth = Math.min(1, progress / 600);
  const reach = growth + .3 * growth * (1 - growth);
  const spread = .085 + (245 / 255 + 1 / 24 - .085) * reach;
  const ripe = Math.max(0, Math.min(1, (progress - 600) / 600));
  const art = <image href={vine} width="1100" height="734" />;
  return (
    <svg className="yb-focus-vine" viewBox="0 0 1100 734" aria-hidden="true">
      <defs>
        <filter id={`${id}-front`} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
          <feColorMatrix type="matrix" values={`0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  -24 0 0 0 ${24 * spread}`} />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
        <mask id={`${id}-ink`} maskUnits="userSpaceOnUse" x="0" y="0" width="1100" height="734">
          <image href={growthMap} width="1100" height="734" filter={`url(#${id}-front)`} />
        </mask>
        <clipPath id={`${id}-fruit`}>
          <path d="M605 404 Q605 321 684 294 Q724 282 754 291 Q828 275 868 320 Q911 363 885 433 Q859 513 756 522 Q634 524 605 435Z" />
        </clipPath>
      </defs>
      <g mask={`url(#${id}-ink)`}>
        {art}
        <g clipPath={`url(#${id}-fruit)`}>
          <g className="yb-focus-unripe" opacity={1 - ripe * ripe * (3 - 2 * ripe)}>{art}</g>
        </g>
      </g>
    </svg>
  );
}
