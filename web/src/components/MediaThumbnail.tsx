import { useEffect, useRef, useState } from 'react';

import { formatTime } from '../utils';

export function MediaThumbnail({ src, showDuration = false }: { src: string; showDuration?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setVisible(true);
      observer.disconnect();
    }, { rootMargin: '100px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function capture(video: HTMLVideoElement) {
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error();
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      setImage(canvas.toDataURL('image/webp', 0.82));
    } catch {
      setFailed(true);
    }
  }

  return <div ref={ref} className="media-thumbnail" aria-hidden="true">
    {image ? <img src={image} alt="" /> : <span className="thumbnail-placeholder">▸</span>}
    {showDuration && duration !== null && <span className="thumbnail-duration">{formatTime(duration)}</span>}
    {visible && !image && !failed && <video muted playsInline preload="auto" src={src}
      onError={() => setFailed(true)}
      onLoadedData={(event) => {
        const video = event.currentTarget;
        if (showDuration && Number.isFinite(video.duration)) setDuration(video.duration);
        const target = Math.min(video.duration * 0.1, 1);
        if (video.currentTime === 0 && target > 0.1) video.currentTime = target;
        else if (!video.seeking) capture(video);
      }}
      onSeeked={(event) => capture(event.currentTarget)} />}
  </div>;
}
