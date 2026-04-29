import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Upload, Download, RefreshCw, Check, X, Info, Camera, Zap, Layers, Sliders, Palette, Eye, Maximize2, Activity } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- CORE LOGIC ---
const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: number, b: number, t: number) => clamp(a + (b - a) * t);

function blurData(d: Uint8ClampedArray, w: number, h: number, r: number) {
  const copy = new Uint8ClampedArray(d);
  const result = new Uint8ClampedArray(d);
  const radius = Math.max(1, r);
  
  // Horizontal pass
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let tr = 0, tg = 0, tb = 0, count = 0;
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = Math.min(w - 1, Math.max(0, x + dx));
        const ni = (y * w + nx) * 4;
        tr += copy[ni];
        tg += copy[ni + 1];
        tb += copy[ni + 2];
        count++;
      }
      const i = (y * w + x) * 4;
      result[i] = tr / count;
      result[i + 1] = tg / count;
      result[i + 2] = tb / count;
    }
  }
  
  // Vertical pass
  const resultCopy = new Uint8ClampedArray(result);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let tr = 0, tg = 0, tb = 0, count = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = Math.min(h - 1, Math.max(0, y + dy));
        const ni = (ny * w + x) * 4;
        tr += resultCopy[ni];
        tg += resultCopy[ni + 1];
        tb += resultCopy[ni + 2];
        count++;
      }
      const i = (y * w + x) * 4;
      result[i] = tr / count;
      result[i + 1] = tg / count;
      result[i + 2] = tb / count;
    }
  }
  return result;
}
const fade = (v: number, f: number) => v * f + (1 - f) * 255;
const ctr = (v: number, c: number) => clamp((v - 128) * c + 128);

function grain(d: Uint8ClampedArray, i: number, s: number) {
  const g = (Math.random() - 0.5) * 40 * s;
  d[i] = clamp(d[i] + g);
  d[i + 1] = clamp(d[i + 1] + g);
  d[i + 2] = clamp(d[i + 2] + g);
}

// --- PRESETS ---
const applyComplexVals = (d: Uint8ClampedArray, w: number, h: number, t: number, v: any) => {
  const cx = w / 2, cy = h / 2, mx = Math.sqrt(cx * cx + cy * cy);
  let pi = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = pi * 4;
      let r = d[i], g = d[i + 1], b = d[i + 2];

      const exp = (v.exposure || 0) * 1.5;
      r = clamp(r + exp); g = clamp(g + exp); b = clamp(b + exp);

      if (v.contrast) {
        const contrast = 1 + v.contrast / 100;
        r = ctr(r, contrast); g = ctr(g, contrast); b = ctr(b, contrast);
      }

      const temp = (v.temp || 0) * 0.6;
      const tint = (v.tint || 0) * 0.4;
      r = clamp(r + temp); b = clamp(b - temp);
      g = clamp(g + tint);

      if (v.lift) {
        const lift = v.lift * 0.8;
        r = mix(r, clamp(r + lift * (1 - r / 255)), 1);
        g = mix(g, clamp(g + lift * (1 - g / 255)), 1);
        b = mix(b, clamp(b + lift * (1 - b / 255)), 1);
      }

      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const highlights = (v.highlights || 0) * 0.5;
      const shadows = (v.shadows || 0) * 0.5;
      if (l > 128) {
        const f = (l - 128) / 127;
        r = clamp(r + highlights * f); g = clamp(g + highlights * f); b = clamp(b + highlights * f);
      } else {
        const f = (128 - l) / 128;
        r = clamp(r + shadows * f); g = clamp(g + shadows * f); b = clamp(b + shadows * f);
      }

      const sat = 1 + (v.saturation || 0) / 100 + (v.vibrance || 0) / 200;
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = mix(gray, r, sat); g = mix(gray, g, sat); b = mix(gray, b, sat);

      if (v.shadowamt || v.highlightamt) {
        const sl = 0.299 * r + 0.587 * g + 0.114 * b;
        if (sl < 128 && v.shadowamt) {
          const f = (1 - sl / 128) * (v.shadowamt / 100);
          const h = (v.shadowhue || 220) * (Math.PI / 180);
          r = mix(r, r + Math.cos(h) * 30, f);
          g = mix(g, g + Math.sin(h) * 20, f);
          b = mix(b, b + 40, f); 
        }
        if (sl > 128 && v.highlightamt) {
          const f = ((sl - 128) / 127) * (v.highlightamt / 100);
          const h = (v.highlighthue || 45) * (Math.PI / 180);
          r = mix(r, r + Math.cos(h) * 40, f);
          g = mix(g, g + Math.sin(h) * 30, f);
          b = mix(b, b - 10, f);
        }
      }

      if (v.vignette) {
        const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) / mx;
        const vig = 1 - dist * dist * (v.vignette / 100) * 0.8;
        r = clamp(r * vig); g = clamp(g * vig); b = clamp(b * vig);
      }

      if (v.haze) {
        const haze = v.haze * 0.4;
        r = mix(r, 200, haze / 100);
        g = mix(g, 200, haze / 100);
        b = mix(b, 200, haze / 100);
      }

      d[i] = mix(d[i], r, t);
      d[i + 1] = mix(d[i + 1], g, t);
      d[i + 2] = mix(d[i + 2], b, t);

      if (v.grain) grain(d, i, t * (v.grain / 100));
      pi++;
    }
  }
};

const PRESETS = [
  {
    id: '90s',
    name: '90s Film',
    desc: 'Warm tones, faded highlights, grain',
    swatch: 'linear-gradient(135deg, #c49a6c, #8b6040)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        let r = mix(d[i], fade(clamp(d[i] * 1.15 + 20), 0.88), t);
        let g = mix(d[i + 1], fade(clamp(d[i + 1] * 1.05 + 10), 0.88), t);
        let b = mix(d[i + 2], fade(clamp(d[i + 2] * 0.75 + 15), 0.88), t);
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
        grain(d, i, t * 0.4);
      }
    }
  },
  {
    id: 'mono',
    name: 'Monochrome',
    desc: 'Luminance B&W with grain',
    swatch: 'linear-gradient(135deg, #eee, #555)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const l = ctr(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2], 1.1);
        d[i] = mix(d[i], l, t);
        d[i + 1] = mix(d[i + 1], l, t);
        d[i + 2] = mix(d[i + 2], l, t);
        grain(d, i, t * 0.25);
      }
    }
  },
  {
    id: 'imax',
    name: 'IMAX',
    desc: 'Cinematic contrast, blue push',
    swatch: 'linear-gradient(135deg, #2a4a8a, #0a0a2e)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const r = mix(d[i], clamp(ctr(d[i], 1.25) * 0.90), t);
        const g = mix(d[i + 1], clamp(ctr(d[i + 1], 1.25) * 0.95), t);
        const b = mix(d[i + 2], clamp(ctr(d[i + 2], 1.25) * 1.15), t);
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
      }
    }
  },
  {
    id: 'lomo',
    name: 'Lomo',
    desc: 'Vignette + cross-process color shift',
    swatch: 'linear-gradient(135deg, #8b3a8b, #3a3a8b)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      const cx = w / 2, cy = h / 2, mx = Math.sqrt(cx * cx + cy * cy);
      let pi = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = pi * 4;
        const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) / mx;
        const v = 1 - dist * dist * 0.8 * t;
        d[i] = mix(d[i], clamp(clamp(d[i] * v) * 0.9 + 20 * t), t);
        d[i + 1] = mix(d[i + 1], clamp(clamp(d[i + 1] * v) * 0.85), t);
        d[i + 2] = mix(d[i + 2], clamp(clamp(d[i + 2] * v) * 1.10), t);
        grain(d, i, t * 0.3);
        pi++;
      }
    }
  },
  {
    id: 'sepia',
    name: 'Sepia',
    desc: 'Warm antiqued tone',
    swatch: 'linear-gradient(135deg, #c8a87a, #8b6940)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        d[i] = mix(r, clamp(r * 0.393 + g * 0.769 + b * 0.189), t);
        d[i + 1] = mix(g, clamp(r * 0.349 + g * 0.686 + b * 0.168), t);
        d[i + 2] = mix(b, clamp(r * 0.272 + g * 0.534 + b * 0.131), t);
      }
    }
  },
  {
    id: 'kodachrome',
    name: 'Kodachrome',
    desc: 'Vivid slide film, boosted reds',
    swatch: 'linear-gradient(135deg, #e84c3d, #f39c12)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = mix(d[i], ctr(clamp(d[i] * 1.2 - 10), 1.10), t);
        d[i + 1] = mix(d[i + 1], ctr(d[i + 1], 1.05), t);
        d[i + 2] = mix(d[i + 2], ctr(clamp(d[i + 2] * 0.85), 1.10), t);
      }
    }
  },
  {
    id: 'noir',
    name: 'Noir',
    desc: 'High contrast B&W with heavy grain',
    swatch: 'linear-gradient(135deg, #111, #666)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const c = ctr(l, 1.6);
        const cv = clamp(c < 128 ? c * 0.7 : Math.min(255, c * 1.1 + 15));
        d[i] = mix(d[i], cv, t);
        d[i + 1] = mix(d[i + 1], cv, t);
        d[i + 2] = mix(d[i + 2], cv, t);
        grain(d, i, t * 0.5);
      }
    }
  },
  {
    id: 'polaroid',
    name: 'Polaroid',
    desc: 'Lifted shadows, instant film warmth',
    swatch: 'linear-gradient(135deg, #d4e8c2, #f5e6a3)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = mix(d[i], fade(clamp(d[i] * 1.05 + 15), 0.85), t);
        d[i + 1] = mix(d[i + 1], fade(clamp(d[i + 1] * 1.05 + 10), 0.82), t);
        d[i + 2] = mix(d[i + 2], fade(clamp(d[i + 2] * 0.90 + 25), 0.80), t);
        grain(d, i, t * 0.2);
      }
    }
  },
  {
    id: 'vhs',
    name: 'VHS',
    desc: 'Scan lines, color bleed, glitch',
    swatch: 'linear-gradient(135deg, #1a1a4a, #4a1a1a)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const y = Math.floor(i / 4 / w);
        if (y % 3 === 0 && t > 0.3) {
          d[i] = clamp(d[i] + 20 * t);
          d[i + 2] = clamp(d[i + 2] - 20 * t);
        }
        const shift = Math.round(4 * t);
        const si = Math.min(d.length - 4, i + shift * 4);
        d[i] = mix(d[i], mix(d[i], d[si], t * 0.5), t);
        d[i + 1] = mix(d[i + 1], clamp(d[i + 1] * 0.85), t);
        grain(d, i, t * 0.6);
      }
    }
  },
  {
    id: 'cross',
    name: 'Cross Process',
    desc: 'Crushed blacks, cyan push',
    swatch: 'linear-gradient(135deg, #00a8a8, #a8a800)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const r = clamp(d[i] * 0.7 - 20);
        const g = clamp(d[i + 1] * 1.1 + 15);
        const b = clamp(d[i + 2] * 1.3 + 30);
        d[i] = mix(d[i], ctr(r, 1.20), t);
        d[i + 1] = mix(d[i + 1], ctr(g, 1.10), t);
        d[i + 2] = mix(d[i + 2], ctr(b, 1.15), t);
      }
    }
  },
  {
    id: 'infrared',
    name: 'Infrared',
    desc: 'Blown highlights, surreal tones',
    swatch: 'linear-gradient(135deg, #e8e8e8, #4a1a4a)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const ir = clamp(d[i + 1] * 1.4);
        const blown = l > 180 ? clamp(l * 1.3 + 30) : clamp(l * 0.6);
        d[i] = mix(d[i], blown, t);
        d[i + 1] = mix(d[i + 1], blown, t);
        d[i + 2] = mix(d[i + 2], clamp(ir * 0.3 + (l > 200 ? 255 : 30)), t);
        grain(d, i, t * 0.3);
      }
    }
  },
  {
    id: 'matte',
    name: 'Faded Matte',
    desc: 'Lifted blacks, desaturated',
    swatch: 'linear-gradient(135deg, #c8b8a8, #a89888)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = mix(d[i], clamp(d[i] * 0.85 + 30), t);
        d[i + 1] = mix(d[i + 1], clamp(d[i + 1] * 0.85 + 25), t);
        d[i + 2] = mix(d[i + 2], clamp(d[i + 2] * 0.82 + 35), t);
      }
    }
  },
  {
    id: 'cyanotype',
    name: 'Cyanotype',
    desc: 'Blue photographic print',
    swatch: 'linear-gradient(135deg, #1a5a8a, #a8d8f0)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        d[i] = mix(d[i], clamp(l * 0.20 + 10), t);
        d[i + 1] = mix(d[i + 1], clamp(l * 0.60 + 30), t);
        d[i + 2] = mix(d[i + 2], clamp(l * 0.90 + 80), t);
      }
    }
  },
  {
    id: 'daguerreotype',
    name: 'Daguerreotype',
    desc: 'Silver metallic + heavy vignette',
    swatch: 'linear-gradient(135deg, #888880, #3a3a38)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      const cx = w / 2, cy = h / 2, mx = Math.sqrt(cx * cx + cy * cy);
      let pi = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = pi * 4;
        const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) / mx;
        const v = 1 - dist * dist * 1.1 * t;
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const silver = ctr(clamp(l * v), 1.15);
        d[i] = mix(d[i], clamp(silver * 1.02), t);
        d[i + 1] = mix(d[i + 1], silver, t);
        d[i + 2] = mix(d[i + 2], clamp(silver * 0.96), t);
        grain(d, i, t * 0.35);
        pi++;
      }
    }
  },
  {
    id: 'photobooth90s',
    name: "90's Photobooth",
    desc: 'Harsh flash, high contrast',
    swatch: 'linear-gradient(135deg, #e0d8d0, #b0c4de)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      for (let i = 0; i < d.length; i += 4) {
        // High contrast
        const r = ctr(d[i], 1.4);
        const g = ctr(d[i + 1], 1.4);
        const b = ctr(d[i + 2], 1.4);
        
        // Slight desaturation
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        const desatR = mix(r, l, 0.3);
        const desatG = mix(g, l, 0.3);
        const desatB = mix(b, l, 0.3);
        
        // Color shift: cool shadows, warm highlights
        const shiftR = clamp(desatR + (desatR > 128 ? 15 : -10));
        const shiftG = clamp(desatG + (desatG > 128 ? 5 : -5));
        const shiftB = clamp(desatB + (desatB < 128 ? 15 : -10));
        
        // Overall brightness bump
        d[i] = mix(d[i], clamp(shiftR + 10), t);
        d[i + 1] = mix(d[i + 1], clamp(shiftG + 10), t);
        d[i + 2] = mix(d[i + 2], clamp(shiftB + 10), t);
      }
    }
  },
  {
    id: 'tokyo-dusk',
    name: 'Tokyo Dusk',
    desc: 'Warm green haze',
    swatch: 'linear-gradient(135deg,#4a6a3a,#8a7040,#2a3a2a)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      applyComplexVals(d, w, h, t, { exposure:5, contrast:15, highlights:-20, shadows:20, blacks:15, clarity:10, temp:15, tint:5, vibrance:20, saturation:10, shadowhue:120, shadowamt:30, highlighthue:45, highlightamt:35, lift:20, haze:20, halation:25, vignette:30 });
    }
  },
  {
    id: 'teal-orange',
    name: 'Teal & Orange',
    desc: 'Cinematic split tone',
    swatch: 'linear-gradient(135deg,#1a4a4a,#8a5a20)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      applyComplexVals(d, w, h, t, { contrast:25, highlights:-15, shadows:10, blacks:5, clarity:15, temp:-5, vibrance:15, saturation:-5, shadowhue:185, shadowamt:45, highlighthue:32, highlightamt:40, lift:5, vignette:40, halation:15 });
    }
  },
  {
    id: 'film-fade',
    name: 'Film Fade',
    desc: 'Lifted faded film',
    swatch: 'linear-gradient(135deg,#c8b8a0,#a09080)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      applyComplexVals(d, w, h, t, { exposure:-5, contrast:-10, highlights:-25, shadows:30, blacks:30, lift:35, saturation:-20, vibrance:-10, shadowhue:220, shadowamt:15, highlighthue:40, highlightamt:10, grain:35, vignette:20 });
    }
  },
  {
    id: 'fuji-gold',
    name: 'Fuji Gold',
    desc: 'Golden film warmth',
    swatch: 'linear-gradient(135deg,#c8a040,#804020)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      applyComplexVals(d, w, h, t, { exposure:8, contrast:20, highlights:-10, shadows:15, whites:-5, clarity:8, temp:30, tint:-8, vibrance:25, saturation:15, shadowhue:38, shadowamt:20, highlighthue:50, highlightamt:30, grain:20, vignette:25, halation:20 });
    }
  },
  {
    id: 'moonlight',
    name: 'Moonlight',
    desc: 'Cool desaturated',
    swatch: 'linear-gradient(135deg,#2a3a4a,#1a2a3a)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      applyComplexVals(d, w, h, t, { exposure:-10, contrast:30, highlights:-30, shadows:-10, blacks:-10, clarity:20, temp:-25, tint:5, saturation:-30, vibrance:-15, shadowhue:210, shadowamt:35, highlighthue:200, highlightamt:10, vignette:50, grain:15 });
    }
  },
  {
    id: 'washed-out',
    name: 'Washed Out',
    desc: 'Overexposed haze',
    swatch: 'linear-gradient(135deg,#e8e0d0,#c0b8a8)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      applyComplexVals(d, w, h, t, { exposure:20, contrast:-20, highlights:10, shadows:40, blacks:40, lift:45, saturation:-25, temp:10, haze:40, grain:20, vignette:10 });
    }
  },
  {
    id: 'neon-noir',
    name: 'Neon Noir',
    desc: 'Dark chroma split',
    swatch: 'linear-gradient(135deg,#1a0a2a,#0a1a2a)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      applyComplexVals(d, w, h, t, { exposure:-15, contrast:40, highlights:-20, shadows:-20, blacks:-20, clarity:30, saturation:20, vibrance:10, shadowhue:270, shadowamt:50, highlighthue:185, highlightamt:30, vignette:60, chroma:40, grain:25 });
    }
  },
  {
    id: 'amber-glass',
    name: 'Amber Glass',
    desc: 'Warm crushed blacks',
    swatch: 'linear-gradient(135deg,#804010,#402008)',
    apply: (d: Uint8ClampedArray, w: number, h: number, t: number) => {
      applyComplexVals(d, w, h, t, { exposure:-8, contrast:35, highlights:-25, shadows:5, blacks:-15, clarity:12, temp:35, tint:-10, saturation:5, vibrance:10, shadowhue:25, shadowamt:30, highlighthue:45, highlightamt:45, vignette:45, halation:40, grain:30 });
    }
  }
];

// --- EFFECTS ---
const EFFECTS = [
  {
    id: 'grain',
    name: 'Film Grain',
    desc: 'Organic texture',
    tooltip: 'Simulates the random optical texture of photographic film. Higher intensity increases the size and opacity of the grain particles.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const g = (Math.random() - 0.5) * 60 * s;
        d[i] = clamp(d[i] + g);
        d[i + 1] = clamp(d[i + 1] + g);
        d[i + 2] = clamp(d[i + 2] + g);
      }
    }
  },
  {
    id: 'vignette',
    name: 'Vignette',
    desc: 'Darkened edges',
    tooltip: 'Darkens the corners of the image, simulating the light falloff typical of vintage camera lenses. Intensity controls the darkness and spread.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      const cx = w / 2, cy = h / 2, mx = Math.sqrt(cx * cx + cy * cy);
      let pi = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = pi * 4;
        const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) / mx;
        const v = 1 - dist * dist * 1.4 * s;
        d[i] = clamp(d[i] * v);
        d[i + 1] = clamp(d[i + 1] * v);
        d[i + 2] = clamp(d[i + 2] * v);
        pi++;
      }
    }
  },
  {
    id: 'halation',
    name: 'Halation',
    desc: 'Red highlight glow',
    tooltip: 'Creates a red-orange halo around bright highlights, mimicking the light scattering effect found in motion picture film.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (l > 200) {
          const glow = ((l - 200) / 55) * s * 80;
          d[i] = clamp(d[i] + glow);
          d[i + 1] = clamp(d[i + 1] + glow * 0.2);
          d[i + 2] = clamp(d[i + 2] + glow * 0.1);
        }
      }
    }
  },
  {
    id: 'leak',
    name: 'Light Leak',
    desc: 'Orange corner flare',
    tooltip: 'Simulates light leaking into the camera body, creating an orange flare in the corner. Intensity controls the brightness and reach.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      let pi = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = pi * 4;
        const dx = x / w, dy = y / h;
        const leak = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) * 2) * s;
        d[i] = clamp(d[i] + 255 * leak * 0.7);
        d[i + 1] = clamp(d[i + 1] + 140 * leak * 0.3);
        d[i + 2] = clamp(d[i + 2] + 30 * leak * 0.1);
        pi++;
      }
    }
  },
  {
    id: 'dust',
    name: 'Dust & Scratch',
    desc: 'Analog imperfections',
    tooltip: 'Adds random white and dark specks/lines to simulate physical damage and dust on old film negatives.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      const n = Math.round(15 * s);
      for (let k = 0; k < n; k++) {
        const sx = Math.random() * w;
        const len = 10 + Math.random() * 80;
        const vert = Math.random() > 0.5;
        for (let j = 0; j < len; j++) {
          const x = Math.round(vert ? sx : sx + j);
          const y = Math.round(vert ? Math.random() * h : Math.random() * h * 0.3 + h * 0.2);
          if (x >= 0 && x < w && y >= 0 && y < h) {
            const i = (y * w + x) * 4;
            const delta = (Math.random() > 0.5 ? 120 : -60) * s;
            d[i] = clamp(d[i] + delta);
            d[i + 1] = clamp(d[i + 1] + delta);
            d[i + 2] = clamp(d[i + 2] + delta);
          }
        }
      }
    }
  },
  {
    id: 'chroma',
    name: 'Chromatic Aberration',
    desc: 'RGB channel split',
    tooltip: 'Splits the red and blue color channels at the edges of high-contrast areas, mimicking cheap lens distortion.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      const shift = Math.round(6 * s);
      const copy = new Uint8ClampedArray(d);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const ri = Math.min(d.length - 4, (y * w + Math.min(w - 1, x + shift)) * 4);
        const bi = Math.max(0, (y * w + Math.max(0, x - shift)) * 4);
        d[i] = copy[ri];
        d[i + 2] = copy[bi];
      }
    }
  },
  {
    id: 'bloom',
    name: 'Dreamy Bloom',
    desc: 'Soft ethereal blur',
    tooltip: 'Applies a soft, glowing blur to the image, creating an ethereal Orton effect that softens details and boosts highlights.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      const copy = new Uint8ClampedArray(d);
      const radius = Math.max(1, Math.round(12 * s));
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          let r = 0, g = 0, b = 0, count = 0;
          
          for (let dy = -radius; dy <= radius; dy += radius) {
            for (let dx = -radius; dx <= radius; dx += radius) {
              let nx = x + dx;
              let ny = y + dy;
              nx = nx < 0 ? 0 : (nx >= w ? w - 1 : nx);
              ny = ny < 0 ? 0 : (ny >= h ? h - 1 : ny);
              let ni = (ny * w + nx) * 4;
              r += copy[ni];
              g += copy[ni + 1];
              b += copy[ni + 2];
              count++;
            }
          }
          
          const br = r / count;
          const bg = g / count;
          const bb = b / count;
          
          const sr = 255 - ((255 - d[i]) * (255 - br)) / 255;
          const sg = 255 - ((255 - d[i + 1]) * (255 - bg)) / 255;
          const sb = 255 - ((255 - d[i + 2]) * (255 - bb)) / 255;
          
          d[i] = mix(d[i], sr, s * 0.8);
          d[i + 1] = mix(d[i + 1], sg, s * 0.8);
          d[i + 2] = mix(d[i + 2], sb, s * 0.8);
        }
      }
    }
  },
  {
    id: 'plastic',
    name: 'Plastic Lens',
    desc: 'Edge softness & blur',
    tooltip: 'Simulates the optical distortion of toy cameras (like Holga). Keeps the center sharp while progressively blurring the edges.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      const copy = new Uint8ClampedArray(d);
      const cx = w / 2, cy = h / 2, mx = Math.sqrt(cx * cx + cy * cy);
      const maxRadius = Math.max(1, Math.round(8 * s));
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) / mx;
          const i = (y * w + x) * 4;
          if (dist > 0.3) {
            const blurAmount = Math.floor((dist - 0.3) * maxRadius * 2);
            if (blurAmount > 0) {
              let r = 0, g = 0, b = 0, count = 0;
              for (let dy = -blurAmount; dy <= blurAmount; dy += blurAmount) {
                for (let dx = -blurAmount; dx <= blurAmount; dx += blurAmount) {
                  let nx = x + dx;
                  let ny = y + dy;
                  nx = nx < 0 ? 0 : (nx >= w ? w - 1 : nx);
                  ny = ny < 0 ? 0 : (ny >= h ? h - 1 : ny);
                  let ni = (ny * w + nx) * 4;
                  r += copy[ni];
                  g += copy[ni + 1];
                  b += copy[ni + 2];
                  count++;
                }
              }
              d[i] = r / count;
              d[i + 1] = g / count;
              d[i + 2] = b / count;
            }
          }
        }
      }
    }
  },
  {
    id: 'split',
    name: 'Split Toning',
    desc: 'Cinematic color grade',
    tooltip: 'Applies a cinematic color grade by tinting shadows with cool teal tones and highlights with warm orange tones.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const shadowFactor = Math.max(0, 1 - l / 128);
        const highlightFactor = Math.max(0, (l - 128) / 127);
        
        d[i] = mix(d[i], d[i] + 255 * highlightFactor - 50 * shadowFactor, s * 0.5);
        d[i + 1] = mix(d[i + 1], d[i + 1] + 150 * highlightFactor + 50 * shadowFactor, s * 0.5);
        d[i + 2] = mix(d[i + 2], d[i + 2] - 50 * highlightFactor + 100 * shadowFactor, s * 0.5);
      }
    }
  },
  {
    id: 'fog',
    name: 'Expired Fog',
    desc: 'Milky shadow tint',
    tooltip: 'Lifts the black point and adds a milky, warm tint to the shadows, simulating the chemical degradation of expired film.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const fogFactor = Math.max(0, 1 - l / 200) * s;
        d[i] = mix(d[i], clamp(d[i] + 60), fogFactor);
        d[i + 1] = mix(d[i + 1], clamp(d[i + 1] + 20), fogFactor);
        d[i + 2] = mix(d[i + 2], clamp(d[i + 2] + 50), fogFactor);
      }
    }
  },
  {
    id: 'solar',
    name: 'Solarization',
    desc: 'Inverted highlights',
    tooltip: 'Inverts the brightest highlights to dark tones, replicating a surreal darkroom mistake (the Sabattier effect).',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (l > 128) {
          const factor = ((l - 128) / 127) * s;
          d[i] = mix(d[i], 255 - d[i], factor);
          d[i + 1] = mix(d[i + 1], 255 - d[i + 1], factor);
          d[i + 2] = mix(d[i + 2], 255 - d[i + 2], factor);
        }
      }
    }
  },
  {
    id: 'bleed',
    name: 'Emulsion Bleed',
    desc: 'Vertical color smear',
    tooltip: 'Smears colors vertically, simulating the physical bleeding of development chemicals in instant film like Polaroids.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      const shift = Math.round(10 * s);
      const copy = new Uint8ClampedArray(d);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const sy = Math.max(0, y - shift);
          const si = (sy * w + x) * 4;
          d[i] = mix(d[i], Math.max(d[i], copy[si]), s * 0.8);
          d[i + 2] = mix(d[i + 2], Math.max(d[i + 2], copy[si + 2]), s * 0.8);
        }
      }
    }
  },
  {
    id: 'flash',
    name: 'Disposable Flash',
    desc: 'Harsh center blowout',
    tooltip: 'Simulates the harsh, direct flash of a 90s disposable camera or photobooth, blowing out the center and darkening the edges.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      const cx = w / 2;
      const cy = h * 0.4; // Flash usually comes from slightly above center
      const maxDist = Math.sqrt(cx * cx + Math.max(cy * cy, (h - cy) * (h - cy)));
      let pi = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = pi * 4;
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const nd = dist / maxDist;
          
          // Flash curve: very bright at center, dropping off quickly
          const flashPower = Math.max(0, 1 - nd * 2.5) * 120 * s; 
          const vignettePower = Math.max(0, nd - 0.4) * 80 * s; 
          
          d[i] = clamp(d[i] + flashPower - vignettePower);
          d[i + 1] = clamp(d[i + 1] + flashPower - vignettePower);
          d[i + 2] = clamp(d[i + 2] + flashPower - vignettePower);
          
          // Slightly desaturate the blown out areas
          if (flashPower > 0) {
              const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
              const desat = Math.min(1, flashPower / 100);
              d[i] = mix(d[i], l, desat * 0.6);
              d[i + 1] = mix(d[i + 1], l, desat * 0.6);
              d[i + 2] = mix(d[i + 2], l, desat * 0.6);
          }
          pi++;
        }
      }
    }
  },
  {
    id: 'bleach',
    name: 'Bleach Bypass',
    desc: 'Metallic high contrast',
    tooltip: 'Retains silver in the film — desaturates colors, boosts contrast, and adds a metallic grey sheen. Used in cinematic classics like Se7en.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i+1], b = d[i+2];
        const lum = 0.299*r + 0.587*g + 0.114*b;
        let nr = lerp(r, lum, s * 0.7);
        let ng = lerp(g, lum, s * 0.7);
        let nb = lerp(b, lum, s * 0.7);
        const cf = 1 + s * 0.6;
        nr = clamp(((nr - 128) * cf) + 128);
        ng = clamp(((ng - 128) * cf) + 128);
        nb = clamp(((nb - 128) * cf) + 128);
        const lumN = (nr + ng + nb) / 3;
        if (lumN > 200) {
          nr = clamp(lerp(nr, 230, s * 0.3));
          ng = clamp(lerp(ng, 225, s * 0.3));
          nb = clamp(lerp(nb, 215, s * 0.25));
        }
        if (lumN < 50) {
          nr = clamp(lerp(nr, 20, s * 0.4));
          ng = clamp(lerp(ng, 22, s * 0.4));
          nb = clamp(lerp(nb, 25, s * 0.4));
        }
        d[i]=nr; d[i+1]=ng; d[i+2]=nb;
      }
    }
  },
  {
    id: 'cinestill',
    name: 'Cinestill 800T',
    desc: 'Tungsten cinema look',
    tooltip: 'Tungsten-balanced cinema film look. Heavy warm-orange in highlights, teal-blue in shadows, and characteristic red halation around light sources.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      for (let i = 0; i < d.length; i += 4) {
        let r = d[i], g = d[i+1], b = d[i+2];
        const lum = (r + g + b) / 3 / 255;
        const shadowW = Math.pow(Math.max(0, 1 - lum * 2), 1.5) * s;
        r = clamp(lerp(r, r * 0.75, shadowW));
        g = clamp(lerp(g, g * 0.95, shadowW));
        b = clamp(lerp(b, b * 1.25 + 15, shadowW));
        const highlightW = Math.pow(Math.max(0, lum * 2 - 1), 1.5) * s;
        r = clamp(lerp(r, Math.min(255, r * 1.2 + 20), highlightW));
        g = clamp(lerp(g, g * 1.05, highlightW));
        b = clamp(lerp(b, b * 0.7, highlightW));
        r = clamp(r + s * 8);
        g = clamp(g + s * 5);
        b = clamp(b - s * 10);
        d[i]=r; d[i+1]=g; d[i+2]=b;
      }
      if (s > 0.1) {
        const blurR = Math.max(4, Math.round(Math.min(w, h) / 15));
        const blurred = blurData(d, w, h, blurR);
        for (let i = 0; i < d.length; i += 4) {
          const lum = (d[i] + d[i+1] + d[i+2]) / 3 / 255;
          if (lum > 0.6) {
            const hw = Math.pow((lum - 0.6) / 0.4, 2) * s * 0.9;
            d[i]   = clamp(lerp(d[i],   Math.min(255, blurred[i]   * 1.4), hw));
            d[i+1] = clamp(lerp(d[i+1], blurred[i+1] * 0.7,                hw * 0.3));
            d[i+2] = clamp(lerp(d[i+2], blurred[i+2] * 0.5,                hw * 0.2));
          }
        }
      }
    }
  },
  {
    id: 'ortho',
    name: 'Orthochromatic B&W',
    desc: 'Red-blind vintage B&W',
    tooltip: 'Early film look blind to red. Reds go dark, blues and greens go bright. Extremely dramatic on portraits and skies.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i+1], b = d[i+2];
        const normalLum = 0.299*r + 0.587*g + 0.114*b;
        const orthoLum = clamp(r * 0.05 + g * 0.52 + b * 0.43);
        const lum = lerp(normalLum, orthoLum, s);
        const c = clamp(((lum - 128) * (1 + s * 0.4)) + 128);
        d[i]=c; d[i+1]=c; d[i+2]=c;
      }
    }
  },
  {
    id: 'colorzone',
    name: 'Color Zone Isolation',
    desc: 'Selective hue retention',
    tooltip: 'Keeps one specific hue range in color while desaturating everything else. Perfect for "color pop" effects.',
    params: [
      { id: 'targetHue', name: 'Target Hue', min: 0, max: 360, default: 0 },
      { id: 'hueRange', name: 'Hue Range', min: 1, max: 60, default: 30 }
    ],
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number, ctx?: CanvasRenderingContext2D, extra?: any) => {
      const targetHue = extra?.targetHue ?? 0;
      const hueRange = extra?.hueRange ?? 30;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i] / 255, g = d[i+1] / 255, b = d[i+2] / 255;
        const mx = Math.max(r,g,b), mn = Math.min(r,g,b);
        const l = (mx + mn) / 2;
        let h = 0, sat = 0;
        if (mx !== mn) {
          const delta = mx - mn;
          sat = l > 0.5 ? delta / (2 - mx - mn) : delta / (mx + mn);
          switch(mx) {
            case r: h = ((g - b) / delta + (g < b ? 6 : 0)) / 6; break;
            case g: h = ((b - r) / delta + 2) / 6; break;
            case b: h = ((r - g) / delta + 4) / 6; break;
          }
        }
        const pixelHue = h * 360;
        let hueDist = Math.abs(pixelHue - targetHue);
        if (hueDist > 180) hueDist = 360 - hueDist;
        const keepColor = Math.max(0, 1 - (hueDist / Math.max(1, hueRange)));
        const finalKeep = lerp(1, keepColor, s);
        const lum = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2];
        d[i]   = clamp(lerp(lum, d[i],   finalKeep));
        d[i+1] = clamp(lerp(lum, d[i+1], finalKeep));
        d[i+2] = clamp(lerp(lum, d[i+2], finalKeep));
      }
    }
  },
  {
    id: 'border',
    name: 'Film Rebate Border',
    desc: 'Sprocket hole frame',
    tooltip: 'Draws a physical film frame border around the image, including sprocket holes and frame numbers.',
    isCanvasEffect: true,
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number, ctx?: CanvasRenderingContext2D) => {
      if (!ctx || s < 0.05) return;
      const borderW = Math.round(Math.min(w, h) * 0.06 * s);
      const sprocketH = Math.round(borderW * 0.55);
      const sprocketW = Math.round(borderW * 0.4);
      const alpha = Math.min(1, s * 1.5);
      ctx.fillStyle = `rgba(0,0,0,${alpha})`;
      ctx.fillRect(0, 0, w, borderW);
      ctx.fillRect(0, h - borderW, w, borderW);
      const sideW = Math.round(borderW * 0.4);
      ctx.fillRect(0, 0, sideW, h);
      ctx.fillRect(w - sideW, 0, sideW, h);
      ctx.fillStyle = `rgba(18,18,18,${alpha})`;
      const sprocketCount = Math.floor(w / (sprocketW * 2.8));
      const spacingX = w / sprocketCount;
      for (let k = 0; k < sprocketCount; k++) {
        const sx = spacingX * k + spacingX * 0.3;
        const sy = (borderW - sprocketH) / 2;
        ctx.beginPath();
        // @ts-ignore
        if (ctx.roundRect) ctx.roundRect(sx, sy, sprocketW, sprocketH, 2);
        else ctx.rect(sx, sy, sprocketW, sprocketH);
        ctx.fill();
        ctx.beginPath();
        // @ts-ignore
        if (ctx.roundRect) ctx.roundRect(sx, h - borderW + sy, sprocketW, sprocketH, 2);
        else ctx.rect(sx, h - borderW + sy, sprocketW, sprocketH);
        ctx.fill();
      }
      ctx.save();
      ctx.fillStyle = `rgba(180,160,120,${alpha * 0.7})`;
      ctx.font = `${Math.max(8, borderW * 0.35)}px monospace`;
      ctx.translate(sideW * 0.6, h * 0.5);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText('DARKROOM  ▶  05A', 0, 0);
      ctx.restore();
    }
  },
  {
    id: 'duotone',
    name: 'Duotone',
    desc: 'Shadow/Highlight remapping',
    tooltip: 'Maps shadows to one color and highlights to another, completely replacing the original colors with a two-tone gradient.',
    params: [
      { id: 'shadowHue', name: 'Shadow Hue', min: 0, max: 360, default: 220 },
      { id: 'highlightHue', name: 'Highlight Hue', min: 0, max: 360, default: 45 }
    ],
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number, ctx?: CanvasRenderingContext2D, extra?: any) => {
      const shadowHue = extra?.shadowHue ?? 220;
      const highlightHue = extra?.highlightHue ?? 45;
      function hueToRgb(hue: number, sat: number, light: number) {
        const h = hue / 360;
        const q = light < 0.5 ? light*(1+sat) : light+sat-light*sat;
        const p = 2*light - q;
        function hue2rgb(t: number) {
          if(t<0)t+=1;if(t>1)t-=1;
          if(t<1/6)return p+(q-p)*6*t;
          if(t<1/2)return q;
          if(t<2/3)return p+(q-p)*(2/3-t)*6;
          return p;
        }
        return [hue2rgb(h+1/3)*255, hue2rgb(h)*255, hue2rgb(h-1/3)*255];
      }
      const shadowRGB    = hueToRgb(shadowHue,    0.6, 0.25);
      const highlightRGB = hueToRgb(highlightHue, 0.5, 0.85);
      for (let i = 0; i < d.length; i += 4) {
        const lum = (0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2]) / 255;
        const tr = lerp(shadowRGB[0], highlightRGB[0], lum);
        const tg = lerp(shadowRGB[1], highlightRGB[1], lum);
        const tb = lerp(shadowRGB[2], highlightRGB[2], lum);
        d[i]   = clamp(lerp(d[i],   tr, s));
        d[i+1] = clamp(lerp(d[i+1], tg, s));
        d[i+2] = clamp(lerp(d[i+2], tb, s));
      }
    }
  },
  {
    id: 'lensdist',
    name: 'Lens Distortion',
    desc: 'Barrel warping',
    tooltip: 'Adds barrel distortion to the image, warping it towards the edges to simulate the look of cheap or wide-angle lenses.',
    apply: (d: Uint8ClampedArray, w: number, h: number, s: number) => {
      const src = new Uint8ClampedArray(d);
      const cx = w / 2, cy = h / 2;
      const k = s * 0.35;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const nx = (x - cx) / cx;
          const ny = (y - cy) / cy;
          const r2 = nx*nx + ny*ny;
          const distort = 1 + k * r2;
          const sx = nx / distort * cx + cx;
          const sy = ny / distort * cy + cy;
          const i = (y*w + x)*4;
          if (sx >= 0 && sx < w-1 && sy >= 0 && sy < h-1) {
            const x0=Math.floor(sx), y0=Math.floor(sy);
            const x1=x0+1, y1=y0+1;
            const fx=sx-x0, fy=sy-y0;
            const i00=(y0*w+x0)*4, i10=(y0*w+x1)*4;
            const i01=(y1*w+x0)*4, i11=(y1*w+x1)*4;
            for (let c=0;c<3;c++) {
              const top    = lerp(src[i00+c], src[i10+c], fx);
              const bottom = lerp(src[i01+c], src[i11+c], fx);
              d[i+c] = clamp(lerp(top, bottom, fy));
            }
          }
        }
      }
    }
  }
];

export default function App() {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [activePreset, setActivePreset] = useState(PRESETS[0].id);
  const [globalIntensity, setGlobalIntensity] = useState(0.8);
  const [highlightRolloff, setHighlightRolloff] = useState(0);
  const [enabledEffects, setEnabledEffects] = useState<Record<string, any>>(
    EFFECTS.reduce((acc, eff) => {
      const base: any = { enabled: false, intensity: 0.5 };
      // @ts-ignore
      if (eff.params) {
        // @ts-ignore
        eff.params.forEach(p => {
          base[p.id] = p.default;
        });
      }
      return { ...acc, [eff.id]: base };
    }, {})
  );

  const [activeTab, setActiveTab] = useState('develop'); // develop, effects, color, output
  const [isProcessing, setIsProcessing] = useState(false);
  const [shutterActive, setShutterActive] = useState(false);
  const [canvasGlow, setCanvasGlow] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const originalCanvasRef = useRef<HTMLCanvasElement>(null);
  const resultCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processImage = useCallback(() => {
    if (!image || !resultCanvasRef.current || !originalCanvasRef.current) return;

    setIsProcessing(true);
    
    // Use setTimeout to allow the UI to show the processing state
    setTimeout(() => {
      const canvas = resultCanvasRef.current!;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      const w = image.width;
      const h = image.height;

      // Set dimensions
      canvas.width = w;
      canvas.height = h;
      originalCanvasRef.current!.width = w;
      originalCanvasRef.current!.height = h;

      // Draw original to both
      const oCtx = originalCanvasRef.current!.getContext('2d');
      oCtx?.drawImage(image, 0, 0, w, h);
      ctx.drawImage(image, 0, 0, w, h);

      // Get pixel data
      const imageData = ctx.getImageData(0, 0, w, h);
      const d = imageData.data;

      // 1. Apply Preset
      const preset = PRESETS.find(p => p.id === activePreset);
      if (preset) {
        preset.apply(d, w, h, globalIntensity);
      }

      // 1.5 Apply Highlight Rolloff
      if (highlightRolloff > 0) {
        const lut = new Uint8Array(256);
        for (let i = 0; i < 256; i++) {
          const t = i / 255;
          let v = t;
          if (t > 0.7) {
            const excess = (t - 0.7) / 0.3;
            const rolled = 0.7 + 0.3 * (1 - Math.pow(1 - excess, 2.5));
            v = lerp(t, rolled, highlightRolloff);
          }
          lut[i] = clamp(Math.round(v * 255));
        }
        for (let i = 0; i < d.length; i += 4) {
          d[i]   = lut[d[i]];
          d[i+1] = lut[d[i+1]];
          d[i+2] = lut[d[i+2]];
        }
      }

      // 2. Apply Effects
      EFFECTS.forEach(eff => {
        const config = enabledEffects[eff.id];
        // @ts-ignore
        if (config.enabled && !eff.isCanvasEffect) {
          // @ts-ignore
          eff.apply(d, w, h, config.intensity, undefined, config);
        }
      });

      // 3. Put data back
      ctx.putImageData(imageData, 0, 0);

      // 4. Apply Canvas Effects
      EFFECTS.forEach(eff => {
        const config = enabledEffects[eff.id];
        // @ts-ignore
        if (config.enabled && eff.isCanvasEffect) {
          // @ts-ignore
          eff.apply(d, w, h, config.intensity, ctx, config);
        }
      });

      // 5. Special VHS Scanlines
      if (activePreset === 'vhs') {
        for (let y = 0; y < h; y += 3) {
          ctx.fillStyle = `rgba(0,0,0,${0.08 * globalIntensity})`;
          ctx.fillRect(0, y, w, 1);
        }
      }
      
      setIsProcessing(false);
    }, 0);
  }, [image, activePreset, globalIntensity, highlightRolloff, enabledEffects]);

  useEffect(() => {
    processImage();
  }, [processImage]);

  // Shutter flash effect when preset changes
  useEffect(() => {
    if (image) {
      setShutterActive(true);
      const timer = setTimeout(() => setShutterActive(false), 150);
      return () => clearTimeout(timer);
    }
  }, [activePreset]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => setImage(img);
        img.src = event.target?.result as string;
      };
      reader.readAsDataURL(file);
    }
  };

  const handleDownload = () => {
    if (!resultCanvasRef.current) return;
    setIsExporting(true);
    
    // Scanline animation simulation
    const timer = setTimeout(() => {
      const link = document.createElement('a');
      link.download = `darkroom-${activePreset}-${Date.now()}.jpg`;
      link.href = resultCanvasRef.current!.toDataURL('image/jpeg', 0.92);
      link.click();
      
      setTimeout(() => setIsExporting(false), 1000);
    }, 500);
  };

  const toggleEffect = (id: string) => {
    setEnabledEffects(prev => ({
      ...prev,
      [id]: { ...prev[id], enabled: !prev[id].enabled }
    }));
  };

  const setEffectIntensity = (id: string, intensity: number) => {
    setCanvasGlow(true);
    setEnabledEffects(prev => ({
      ...prev,
      [id]: { ...prev[id], intensity }
    }));
    setTimeout(() => setCanvasGlow(false), 300);
  };

  const setEffectParam = (id: string, paramId: string, value: number) => {
    setCanvasGlow(true);
    setEnabledEffects(prev => ({
      ...prev,
      [id]: { ...prev[id], [paramId]: value }
    }));
    setTimeout(() => setCanvasGlow(false), 300);
  };

  const setIntensity = (val: number) => {
    setCanvasGlow(true);
    setGlobalIntensity(val);
    setTimeout(() => setCanvasGlow(false), 300);
  };

  return (
    <div className="h-screen flex flex-col bg-[var(--surface-0)] text-[var(--text-primary)] overflow-hidden">
      {/* Header Bar */}
      <header className="h-[52px] flex items-center justify-between px-4 lg:px-6 bg-[var(--surface-1)] border-b border-[var(--border-subtle)] backdrop-blur-xl z-50 animate-fade-in shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-blink" />
            <h1 className="text-lg lg:text-xl font-playfair italic tracking-tight">Darkroom</h1>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2">
          {['RAW', '16-BIT', 'PRO'].map(chip => (
            <div key={chip} className="px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)]/30">
              <span className="text-[8px] font-mono tracking-[0.2em] text-[var(--text-dim)]">{chip}</span>
            </div>
          ))}
        </div>

        <div className="hidden sm:flex items-center gap-4">
          <div className="w-20 h-7 opacity-30">
            <svg viewBox="0 0 80 28" className="w-full h-full">
              <path 
                d="M0 28 Q 10 28, 20 20 T 40 5 T 60 20 T 80 28" 
                fill="none" 
                stroke="var(--accent)" 
                strokeWidth="1" 
              />
            </svg>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Sidebar: Film Strip */}
        <aside className="w-full lg:w-[220px] h-[90px] lg:h-full bg-[var(--surface-1)] border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] flex flex-col overflow-hidden z-40 shrink-0 transition-transform duration-400 ease-out translate-x-0">
          <div className="p-2 lg:p-4 flex flex-col h-full">
            <div className="hidden lg:block mb-4">
              <span className="text-[8px] font-mono text-[var(--text-dim)] tracking-[0.25em] uppercase">Film Stock</span>
              <div className="h-px bg-[var(--border-subtle)] mt-1.5" />
            </div>
            
            <div className="flex-1 overflow-x-auto lg:overflow-y-auto overflow-y-hidden lg:overflow-x-hidden flex flex-row lg:flex-col gap-2 lg:space-y-1.5 custom-scrollbar pb-1 lg:pb-0 lg:pr-1">
              {PRESETS.map((p, idx) => (
                <motion.button
                  key={p.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.03 }}
                  onClick={() => setActivePreset(p.id)}
                  className={`flex-shrink-0 w-[100px] lg:w-full h-full lg:h-[72px] flex flex-col lg:flex-row items-center rounded border transition-all text-left overflow-hidden group ${
                    activePreset === p.id 
                      ? 'bg-[var(--surface-3)] border-[var(--border-soft)] border-b-2 lg:border-b-0 lg:border-l-2 border-[var(--accent)] shadow-[inset_0_4px_12px_-4px_var(--glow-accent)] lg:shadow-[inset_4px_0_12px_-4px_var(--glow-accent)]' 
                      : 'bg-[var(--surface-2)] border-[var(--border-subtle)] hover:bg-[var(--surface-3)] hover:border-[var(--border-soft)]'
                  }`}
                >
                  <motion.div 
                    whileTap={{ scale: 1.05 }}
                    className="w-full h-6 lg:w-12 lg:h-full flex-shrink-0" 
                    style={{ background: p.swatch }}
                  />
                  <div className="p-1.5 lg:p-2.5 flex flex-col justify-center items-center lg:items-start min-w-0 w-full">
                    <span className="text-[9px] lg:text-[10px] font-bold uppercase tracking-wider mb-0.5 truncate w-full text-center lg:text-left">{p.name}</span>
                    <span className="hidden lg:block text-[9px] text-[var(--text-muted)] leading-tight line-clamp-2">{p.desc}</span>
                  </div>
                </motion.button>
              ))}
            </div>
          </div>
        </aside>

        {/* Center: Canvas Workspace */}
        <section className="flex-1 bg-[var(--surface-0)] relative flex flex-col items-center justify-center p-3 lg:p-6 overflow-hidden animate-fade-in min-h-0">
          {/* Shutter Flash */}
          <div className={`shutter-flash ${shutterActive ? 'active' : ''}`} />
          
          {/* Progress Bar */}
          {isProcessing && (
            <div className="absolute top-0 left-0 w-full h-0.5 z-50 overflow-hidden">
              <div className="h-full w-full animate-shimmer" />
            </div>
          )}

          {!image ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              className="w-full max-w-[600px] aspect-[4/3] border border-dashed border-[var(--border-medium)] rounded-md flex flex-col items-center justify-center cursor-pointer hover:border-[var(--border-strong)] hover:bg-[var(--glow-accent)] transition-all group animate-fade-slide-up"
            >
              <div className="relative mb-6">
                <svg width="48" height="48" viewBox="0 0 48 48" className="text-[var(--text-dim)] group-hover:rotate-[30deg] transition-transform duration-500">
                  <circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" strokeWidth="1" />
                  <path d="M24 2 L24 46 M2 24 L46 24 M8 8 L40 40 M40 8 L8 40" stroke="currentColor" strokeWidth="0.5" opacity="0.3" />
                  <path d="M12 12 L36 12 L36 36 L12 36 Z" fill="none" stroke="currentColor" strokeWidth="1" />
                </svg>
              </div>
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors">
                Drop photo or click to upload
              </p>
              <p className="text-[9px] text-[var(--text-dim)] mt-2 uppercase tracking-[0.3em]">JPG, PNG, WEBP</p>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept="image/*"
                className="hidden"
              />
            </motion.div>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 lg:gap-6 min-h-0">
              <div className="flex-1 w-full flex items-center justify-center gap-2 lg:gap-4 min-h-0">
                {/* Original */}
                <div className="flex-1 flex flex-col h-full min-w-0">
                  <div className="mb-1 lg:mb-2 flex items-center justify-between">
                    <span className="text-[8px] font-mono text-[var(--text-dim)] tracking-[0.25em] uppercase">Original</span>
                  </div>
                  <div className="flex-1 bg-[var(--surface-2)] rounded border border-[var(--border-subtle)] flex items-center justify-center overflow-hidden p-1 lg:p-2">
                    <canvas ref={originalCanvasRef} className="max-w-full max-h-full object-contain" />
                  </div>
                </div>

                {/* Divider */}
                <div className="flex flex-col items-center justify-center gap-1 lg:gap-2 text-[var(--text-dim)]">
                  <div className="w-px h-full bg-[var(--border-subtle)]" />
                  <div className="flex gap-1 text-[8px]">
                    <span>◀</span>
                    <span>▶</span>
                  </div>
                  <div className="w-px h-full bg-[var(--border-subtle)]" />
                </div>

                {/* Edited */}
                <div className="flex-1 flex flex-col h-full min-w-0">
                  <div className="mb-1 lg:mb-2 flex items-center justify-between">
                    <span className="text-[8px] font-mono text-[var(--text-dim)] tracking-[0.25em] uppercase">Edited</span>
                  </div>
                  <div className={`flex-1 bg-[var(--surface-2)] rounded border border-[var(--border-subtle)] flex items-center justify-center overflow-hidden p-1 lg:p-2 canvas-glow ${canvasGlow ? 'active' : ''}`}>
                    <canvas ref={resultCanvasRef} className="max-w-full max-h-full object-contain" />
                    {isExporting && <div className="absolute inset-0 pointer-events-none bg-[var(--accent)]/10 animate-scanline h-0.5 w-full" />}
                  </div>
                </div>
              </div>

              {/* Bottom Toolbar */}
              <motion.div 
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                className="flex items-center gap-2 bg-[var(--surface-2)] p-1.5 lg:p-2.5 rounded-lg border border-[var(--border-subtle)] shadow-2xl shrink-0"
              >
                <button
                  onClick={() => setImage(null)}
                  className="px-3 py-1.5 lg:px-4 lg:py-2 rounded bg-[var(--surface-3)] border border-[var(--border-soft)] hover:bg-[var(--surface-4)] hover:border-[var(--border-medium)] transition-all font-mono text-[9px] lg:text-[10px] uppercase tracking-widest flex items-center gap-2"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span className="hidden sm:inline">Change</span>
                </button>
                <button
                  onClick={handleDownload}
                  className={`px-4 py-1.5 lg:px-6 lg:py-2 rounded bg-white text-black hover:bg-gray-200 transition-all font-mono text-[9px] lg:text-[10px] font-bold uppercase tracking-widest flex items-center gap-2 border border-[var(--accent)]/40 hover:shadow-[0_0_15px_var(--glow-accent)] ${isExporting ? 'scale-[0.97]' : ''}`}
                >
                  {isExporting ? <Check className="w-3 h-3" /> : <Download className="w-3 h-3" />}
                  <span className="hidden sm:inline">{isExporting ? 'Exported' : 'Export'}</span>
                </button>
              </motion.div>
            </div>
          )}
        </section>

        {/* Right Sidebar: Controls Panel */}
        <aside className="w-full lg:w-[300px] h-[40vh] lg:h-full bg-[var(--surface-1)] border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] flex flex-col overflow-hidden z-40 shrink-0 animate-fade-in" style={{ animationDelay: '0.1s' }}>
          {/* Tab Bar */}
          <div className="h-[44px] bg-[var(--surface-2)] border-b border-[var(--border-subtle)] flex relative">
            {[
              { id: 'develop', icon: Sliders, label: 'Develop' },
              { id: 'effects', icon: Layers, label: 'Effects' },
              { id: 'color', icon: Palette, label: 'Color' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 flex flex-col items-center justify-center gap-1 transition-all ${
                  activeTab === tab.id ? 'text-[var(--accent)]' : 'text-[var(--text-dim)] hover:text-[var(--text-muted)] hover:bg-[var(--surface-3)]'
                }`}
              >
                <tab.icon className="w-3.5 h-3.5" />
                <span className="text-[8px] uppercase tracking-widest font-bold">{tab.label}</span>
              </button>
            ))}
            {/* Active Tab Underline */}
            <motion.div 
              className="absolute bottom-0 h-0.5 bg-[var(--accent)]"
              initial={false}
              animate={{ 
                left: `${['develop', 'effects', 'color'].indexOf(activeTab) * 33.333}%`,
                width: '33.333%'
              }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            />
          </div>

          {/* Tab Content */}
          <div className="flex-1 overflow-y-auto p-4 custom-scrollbar space-y-6">
            <AnimatePresence mode="wait">
              {activeTab === 'develop' && (
                <motion.div
                  key="develop"
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  className="space-y-6"
                >
                  <section>
                    <div className="mb-4">
                      <span className="text-[8px] font-mono text-[var(--text-dim)] tracking-[0.25em] uppercase">Global Intensity</span>
                      <div className="h-px bg-[var(--border-subtle)] mt-1.5" />
                    </div>
                    <div className="bg-[var(--surface-2)] p-3 rounded border border-[var(--border-subtle)] hover:bg-[var(--surface-3)] hover:border-[var(--border-soft)] transition-all group">
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-[10px] uppercase tracking-widest text-[var(--text-muted)]">Master</label>
                        <span className="text-[10px] font-mono text-[var(--text-dim)]">{Math.round(globalIntensity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={globalIntensity}
                        onChange={(e) => setIntensity(parseFloat(e.target.value))}
                        className="w-full"
                      />
                    </div>
                  </section>

                  <section>
                    <div className="mb-4">
                      <span className="text-[8px] font-mono text-[var(--text-dim)] tracking-[0.25em] uppercase">Basic Adjustments</span>
                      <div className="h-px bg-[var(--border-subtle)] mt-1.5" />
                    </div>
                    <div className="space-y-4">
                      <div className="bg-[var(--surface-2)] p-3 rounded border border-[var(--border-subtle)] hover:bg-[var(--surface-3)] hover:border-[var(--border-soft)] transition-all group">
                        <div className="flex items-center justify-between mb-2">
                          <label className="text-[10px] uppercase tracking-widest text-[var(--text-muted)]">Highlight Rolloff</label>
                          <span className="text-[10px] font-mono text-[var(--text-dim)]">{Math.round(highlightRolloff * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.01"
                          value={highlightRolloff}
                          onChange={(e) => {
                            setCanvasGlow(true);
                            setHighlightRolloff(parseFloat(e.target.value));
                            setTimeout(() => setCanvasGlow(false), 300);
                          }}
                          className="w-full"
                        />
                      </div>
                      <p className="text-[9px] text-[var(--text-dim)] italic">Preset values applied automatically.</p>
                    </div>
                  </section>
                </motion.div>
              )}

              {activeTab === 'effects' && (
                <motion.div
                  key="effects"
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  className="space-y-1.5"
                >
                  <div className="mb-4">
                    <span className="text-[8px] font-mono text-[var(--text-dim)] tracking-[0.25em] uppercase">Analog Lab</span>
                    <div className="h-px bg-[var(--border-subtle)] mt-1.5" />
                  </div>
                  
                  {EFFECTS.map((eff) => (
                    <div 
                      key={eff.id}
                      className={`p-3 rounded border transition-all ${
                        enabledEffects[eff.id].enabled 
                          ? 'bg-[var(--surface-3)] border-[var(--border-medium)] shadow-[0_-1px_0_0_rgba(200,169,110,0.25)]' 
                          : 'bg-[var(--surface-2)] border-[var(--border-subtle)]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <h3 className={`text-[10px] font-bold uppercase tracking-wider ${enabledEffects[eff.id].enabled ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}>
                            {eff.name}
                          </h3>
                          <div className="relative group/tooltip">
                            <Info className="w-3 h-3 text-[var(--text-dim)] cursor-help hover:text-white transition-colors" />
                            <div className="absolute bottom-full right-0 mb-2 w-48 p-2 bg-[var(--surface-4)] text-white text-[9px] leading-relaxed rounded shadow-2xl opacity-0 invisible group-hover/tooltip:opacity-100 group-hover/tooltip:visible transition-all z-50 pointer-events-none border border-[var(--border-soft)]">
                              {eff.tooltip}
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={() => toggleEffect(eff.id)}
                          className={`w-[34px] h-[18px] rounded-full relative transition-all ${
                            enabledEffects[eff.id].enabled ? 'bg-[var(--accent)]/80 shadow-[0_0_8px_var(--glow-accent)]' : 'bg-[var(--surface-5)] border border-[var(--border-soft)]'
                          }`}
                        >
                          <motion.div 
                            animate={{ x: enabledEffects[eff.id].enabled ? 16 : 2 }}
                            className={`absolute top-1 w-2.5 h-2.5 rounded-full transition-colors ${
                              enabledEffects[eff.id].enabled ? 'bg-white' : 'bg-gray-500'
                            }`} 
                          />
                        </button>
                      </div>

                      <AnimatePresence>
                        {enabledEffects[eff.id].enabled && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="overflow-hidden"
                          >
                            <div className="pt-2 space-y-3">
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="text-[9px] uppercase tracking-widest text-[var(--text-dim)]">Intensity</label>
                                  <span className="text-[9px] font-mono text-[var(--text-dim)]">{Math.round(enabledEffects[eff.id].intensity * 100)}%</span>
                                </div>
                                <input
                                  type="range"
                                  min="0"
                                  max="1"
                                  step="0.01"
                                  value={enabledEffects[eff.id].intensity}
                                  onChange={(e) => setEffectIntensity(eff.id, parseFloat(e.target.value))}
                                  className="w-full"
                                />
                              </div>

                              {/* @ts-ignore */}
                              {eff.params && eff.params.map(p => (
                                <div key={p.id}>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className="text-[9px] uppercase tracking-widest text-[var(--text-dim)]">{p.name}</label>
                                    <span className="text-[9px] font-mono text-[var(--text-dim)]">{Math.round(enabledEffects[eff.id][p.id])}</span>
                                  </div>
                                  <input
                                    type="range"
                                    min={p.min}
                                    max={p.max}
                                    step="1"
                                    value={enabledEffects[eff.id][p.id]}
                                    onChange={(e) => setEffectParam(eff.id, p.id, parseFloat(e.target.value))}
                                    className="w-full"
                                  />
                                </div>
                              ))}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  ))}
                </motion.div>
              )}

              {activeTab === 'color' && (
                <motion.div
                  key="color"
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  className="space-y-6"
                >
                  <div className="mb-4">
                    <span className="text-[8px] font-mono text-[var(--text-dim)] tracking-[0.25em] uppercase">Color Grading</span>
                    <div className="h-px bg-[var(--border-subtle)] mt-1.5" />
                  </div>
                  
                  <p className="text-[9px] text-[var(--text-dim)] italic">Advanced color tools coming in v2.0</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </aside>
      </main>

      {/* Global Noise Overlay handled in CSS */}
    </div>
  );
}
