// Browser-safe entry (`@reelsmith/encode/framing`): bar detection and the blur-fill layout, so a
// preview frames a barred clip exactly as the render does. Pure: no ffmpeg, no file I/O.
export { detectBand, type Band, type GrayFrame } from './domain/bar-detect.js';
export { barSampleSize } from './domain/bar-sample.js';
export { FILL_BACKDROP } from './domain/fill-chain.js';
export { FILL_ZOOM, fillLayout, type FillLayout } from './domain/fill-frame.js';
