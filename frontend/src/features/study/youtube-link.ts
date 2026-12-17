const VIDEO_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const VIDEO_LINK = "Paste a YouTube link to a single video.";

/** Classify YouTube links before the browser attempts to fetch a direct file. */
export function parseYouTubeVideoId(source: string): string | undefined {
  let url: URL;
  try {
    url = new URL(source.trim());
  } catch {
    return;
  }

  const host = url.hostname.replace(/\.$/, "");
  const isShare = host === "youtu.be";
  const isVideoHost = VIDEO_HOSTS.has(host);
  const isEmbedHost = host === "youtube-nocookie.com" || host === "www.youtube-nocookie.com";
  if (!isShare && !isVideoHost && !isEmbedHost) {
    if (host.endsWith(".youtube.com") || host.endsWith(".youtu.be") || host.endsWith(".youtube-nocookie.com")) {
      throw new Error(VIDEO_LINK);
    }
    return;
  }

  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || url.port) {
    throw new Error(VIDEO_LINK);
  }

  const videoParams = url.searchParams.getAll("v");
  let videoId: string | undefined;
  if (isVideoHost && /^\/watch\/?$/.test(url.pathname)) {
    if (videoParams.length === 1) videoId = videoParams[0];
  } else if (videoParams.length === 0) {
    const videoPath = isShare ? /^\/([^/]+)\/?$/
      : isEmbedHost ? /^\/embed\/([^/]+)\/?$/
      : /^\/(?:shorts|live|embed)\/([^/]+)\/?$/;
    videoId = videoPath.exec(url.pathname)?.[1];
  }
  if (videoId?.length !== 11 || !VIDEO_ID.test(videoId)) throw new Error(VIDEO_LINK);
  return videoId;
}
