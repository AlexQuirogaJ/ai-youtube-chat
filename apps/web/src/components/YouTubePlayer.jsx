import { useEffect, useImperativeHandle, useRef } from 'react';

let apiRequest;

function loadPlayerApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT.Player);
  if (!apiRequest) {
    apiRequest = new Promise(resolve => {
      const script = document.createElement('script');
      window.onYouTubeIframeAPIReady = () => resolve(window.YT.Player);
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        script.remove();
        apiRequest = undefined;
        resolve(null);
      };
      document.head.append(script);
    });
  }
  return apiRequest;
}

export default function YouTubePlayer({ ref, videoId, title, seek, onTime }) {
  const host = useRef(null);
  const readyPlayer = useRef(null);

  useImperativeHandle(ref, () => ({
    seekTo(seconds) {
      if (!readyPlayer.current) return;
      readyPlayer.current.seekTo(seconds, true);
      onTime(seek, seconds);
    },
  }), [seek, onTime]);

  useEffect(() => {
    const params = new URLSearchParams({
      autoplay: seek ? '1' : '0',
      start: String(Math.floor(seek?.seconds ?? 0)),
      enablejsapi: '1',
      origin: window.location.origin,
    });
    const iframe = document.createElement('iframe');
    iframe.title = title;
    iframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?${params}`;
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
    iframe.allowFullscreen = true;
    host.current.append(iframe);

    let active = true;
    let player;
    let timer;
    loadPlayerApi().then(Player => {
      if (!active || !Player) return;
      player = new Player(iframe, {
        events: {
          onReady: ({ target }) => {
            if (!active) return;
            readyPlayer.current = target;
            const readTime = () => {
              const seconds = target.getCurrentTime();
              if (Number.isFinite(seconds) && seconds >= 0) onTime(seek, seconds);
            };
            readTime();
            timer = window.setInterval(readTime, 500);
          },
          onError: () => {
            if (!active) return;
            readyPlayer.current = null;
            window.clearInterval(timer);
            onTime(seek, null);
          },
        },
      });
    });

    return () => {
      active = false;
      readyPlayer.current = null;
      window.clearInterval(timer);
      player?.destroy();
      iframe.remove();
    };
  }, [videoId, title, seek, onTime]);

  return <div className="player" ref={host} />;
}
