// Stills for the render animation, drawn from a <video> on our own origin (so the canvas is clean).

export function snapshot(video: HTMLVideoElement, maxSide = 720): string | undefined {
  if (video.readyState < 2 || video.videoWidth === 0) return undefined;
  const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

function seek(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      video.removeEventListener('seeked', done);
      resolve();
    };
    video.addEventListener('seeked', done);
    video.currentTime = seconds;
  });
}

function loaded(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 1) return Promise.resolve();
  return new Promise((resolve, reject) => {
    video.addEventListener(
      'loadedmetadata',
      () => {
        resolve();
      },
      { once: true },
    );
    video.addEventListener(
      'error',
      () => {
        reject(new Error('thumbnail video failed'));
      },
      { once: true },
    );
  });
}

/** `count` evenly spaced thumbnails, each handed over as soon as it is drawn. */
export async function grabThumbnails(req: {
  src: string;
  count: number;
  onThumb: (index: number, dataUrl: string) => void;
  signal: AbortSignal;
}): Promise<void> {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.src = req.src;
  await loaded(video);
  for (let i = 0; i < req.count && !req.signal.aborted; i++) {
    await seek(video, ((i + 0.5) / req.count) * video.duration);
    const still = snapshot(video, 160);
    if (still !== undefined) req.onThumb(i, still);
  }
  video.removeAttribute('src');
  video.load();
}
