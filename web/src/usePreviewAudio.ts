import { useEffect, useRef, type RefObject } from 'react';
import type { Project } from './types';
import { isActive } from './utils';
import { toOut } from './segments';

/**
 * Aperçu audio dans le navigateur : musique synchronisée sur la vidéo,
 * volume d'origine, passages coupés et bips (approximation du rendu final).
 */
export function usePreviewAudio(
  videoRef: RefObject<HTMLVideoElement | null>,
  musicSrc: string | null,
  project: Project,
  currentTime: number,
  duration: number,
  /** change quand l'élément <video> est remplacé */
  videoKey: string | null,
) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const beepRef = useRef<{ ctx: AudioContext; gain: GainNode } | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;

  // Élément <audio> de la musique
  useEffect(() => {
    if (!musicSrc) return;
    const audio = new Audio(musicSrc);
    audio.preload = 'auto';
    audioRef.current = audio;
    return () => {
      audio.pause();
      audioRef.current = null;
    };
  }, [musicSrc]);

  // Synchronisation lecture / pause / déplacement
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const sync = () => {
      const audio = audioRef.current;
      if (!audio) return;
      const { offset, end, speed, loop, delay, until } = projectRef.current.music;
      const edit = projectRef.current.edit;
      if (!audio.duration) return;
      // temps dans la vidéo finale -> position dans l'extrait de musique
      const tOut = Math.max(0, toOut(edit, video.currentTime));
      // en dehors de sa place sur la timeline : musique coupée
      if (tOut < delay || (until != null && tOut >= until)) {
        audio.pause();
        return;
      }
      const segEnd = Math.min(end ?? audio.duration, audio.duration);
      const segLen = Math.max(0.05, segEnd - offset);
      let pos = (tOut - delay) * speed;
      if (pos >= segLen) {
        if (!loop) {
          audio.pause();
          return;
        }
        pos %= segLen;
      }
      const target = offset + pos;
      audio.playbackRate = speed;
      if (Math.abs(audio.currentTime - target) > 0.25) audio.currentTime = target;
      if (!video.paused && audio.paused) audio.play().catch(() => {});
    };
    const pause = () => audioRef.current?.pause();
    const ensureBeep = () => {
      if (beepRef.current) return;
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 1000;
      gain.gain.value = 0;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      beepRef.current = { ctx, gain };
    };
    const onPlay = () => {
      ensureBeep();
      sync();
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', pause);
    video.addEventListener('seeked', sync);
    video.addEventListener('timeupdate', sync);
    return () => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', pause);
      video.removeEventListener('seeked', sync);
      video.removeEventListener('timeupdate', sync);
    };
  }, [videoRef, musicSrc, videoKey]);

  // Volumes à chaque instant
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const bleeping = project.bleeps.filter((b) => isActive(b, currentTime));
    video.volume = Math.min(1, project.originalVolume);
    video.muted = bleeping.length > 0;

    const audio = audioRef.current;
    if (audio) {
      const { volume, fadeOut, until } = project.music;
      const stop = until ?? duration;
      const fade = fadeOut > 0 ? Math.min(1, Math.max(0, (stop - currentTime) / fadeOut)) : 1;
      audio.volume = Math.min(1, volume * fade);
    }

    const beep = beepRef.current;
    if (beep) {
      const on = !video.paused && bleeping.some((b) => b.mode === 'beep');
      beep.gain.gain.setTargetAtTime(on ? project.beepVolume : 0, beep.ctx.currentTime, 0.01);
    }
  }, [videoRef, project, currentTime, duration]);

  useEffect(() => () => void beepRef.current?.ctx.close(), []);
}
