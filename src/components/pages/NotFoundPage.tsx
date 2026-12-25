'use client';

import Link from 'next/link';
import { DitherShader } from '@/lib/dither';
import InkFill from '@/components/portfolio/InkFill';
import SchemeToggle from '@/components/portfolio/SchemeToggle';
import home from '@/components/portfolio/PortfolioHome.module.css';
import styles from './NotFoundPage.module.css';

/** "404" sampled from noise by a run that never converges: it sharpens, then slips back. */
const SHARED = `
float lostBox(vec2 p, vec2 c, vec2 half2) {
  vec2 d = abs(p - c) - half2;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// distances to the digits; one unit is the digit height
float lostFour(vec2 p) {
  float d = lostBox(p, vec2(0.17, 0.0), vec2(0.085, 0.5));
  d = min(d, lostBox(p, vec2(-0.02, -0.12), vec2(0.32, 0.08)));
  return min(d, lostBox(p, vec2(-0.255, 0.19), vec2(0.085, 0.31)));
}
float lostZero(vec2 p) {
  return abs(length(p * vec2(1.32, 1.0)) - 0.415) - 0.085;
}

float lostSettled(float t) { return 0.62 + 0.26 * sin(t * 0.45); }

vec2 lostPoint(vec2 uv, vec2 res, float t) {
  float size = min(res.y * 0.62, res.x * 0.36);
  vec2 p = (uv - vec2(0.5, 0.48)) * res / size;
  float drift = 1.0 - lostSettled(t);
  return p + drift * 0.30 * vec2(snoise(p * 2.6 + vec2(t * 0.10, 3.0)), snoise(p * 2.6 + vec2(9.0, -t * 0.09)));
}
`;

const FIELD = `${SHARED}
float field(vec2 uv, vec2 res, float t) {
  float settled = lostSettled(t);
  vec2 p = lostPoint(uv, res, t);
  float d = min(lostZero(p), min(lostFour(p + vec2(0.86, 0.0)), lostFour(p - vec2(0.86, 0.0))));
  float soft = mix(0.16, 0.02, settled);
  float digits = (1.0 - smoothstep(-soft, soft, d)) * mix(0.45, 0.92, settled);
  vec2 e = (uv - 0.5) * 2.0;
  float vignette = (1.0 - smoothstep(0.35, 1.0, abs(e.y))) * (1.0 - smoothstep(0.45, 1.0, abs(e.x)));
  float cloud = smoothstep(0.30, 0.9, fbm(uv * res / 46.0 + vec2(t * 0.05, -t * 0.03)));
  float noise = vignette * (0.05 + 0.6 * cloud) * mix(1.0, 0.55, settled);
  return max(digits * (0.82 + 0.18 * cloud), noise);
}
`;

const COLOR_FIELD = `${SHARED}
vec3 colorField(vec2 uv, vec2 res, float t) {
  vec2 p = lostPoint(uv, res, t);
  if (lostZero(p) < 0.02) return paletteColor(1.0).rgb;
  float four = min(lostFour(p + vec2(0.86, 0.0)), lostFour(p - vec2(0.86, 0.0)));
  return four < 0.02 ? paletteColor(0.5).rgb : paletteColor(0.0).rgb;
}
`;

const PALETTE = ['--dither-paper', 'grey', '--dither-ink', 'orange'] as const;

export default function NotFoundPage() {
  return (
    <div className={home.root}>
      <SchemeToggle />
      <section className={styles.page}>
        <div className={styles.noise}>
          <DitherShader className={styles.shader} field={FIELD} colorField={COLOR_FIELD} palette={PALETTE} fps={24} stillTime={2} />
        </div>
        <h1>404: page not found</h1>
        <p>This one never made it out of the noise.</p>
        <Link className={home.viewAll} href="/">Back to home<InkFill /></Link>
      </section>
    </div>
  );
}
