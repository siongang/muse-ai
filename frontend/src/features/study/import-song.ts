import { hasMidiHeader, MAX_MIDI_BYTES, parseMidiSong } from "./midi-song";
import type { Song } from "@/session/song";
import { transcribeAudio, type ImportTranscriptionEvents } from "./transcribe-audio";
import { parseYouTubeVideoId } from "./youtube-link";

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const MIDI_EXTENSIONS = ["mid", "midi"];
const AUDIO_EXTENSIONS = ["wav", "mp3", "flac", "m4a", "ogg", "wma", "aac", "aiff", "webm"];
const DIRECT_LINK = "Paste a direct HTTP or HTTPS link to a MIDI or audio file.";
let nextMidiId = 0;

function extension(filename: string) {
  const dot = filename.lastIndexOf(".");
  return dot === -1 ? "" : filename.slice(dot + 1).toLowerCase();
}

function checkSize(size: number, limit: number) {
  if (size === 0) throw new Error("This file is empty.");
  if (size > limit) throw new Error(`Choose a file up to ${limit / (1024 * 1024)} MB.`);
}

function detectAudio(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 16));
  const matches = (offset: number, signature: string) => (
    signature.length + offset <= bytes.length
    && Array.from(signature).every((value, index) => bytes[index + offset] === value.charCodeAt(0))
  );
  if (matches(0, "\x1a\x45\xdf\xa3")) {
    // Browsers often infer the MIME type from a misleading filename. The upload
    // service validates the complete WebM header and all streams before conversion.
    const header = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 4096));
    if (new TextDecoder("latin1").decode(header).includes("webm")) return "webm";
    return;
  }
  if ((matches(0, "RIFF") || matches(0, "RF64") || matches(0, "RIFX")) && matches(8, "WAVE")) return "wav";
  if (matches(0, "fLaC")) return "flac";
  if (matches(0, "OggS")) return "ogg";
  if (matches(4, "ftyp") || matches(4, "moov") || matches(4, "mdat")) return "m4a";
  if (matches(0, "FORM") && (matches(8, "AIFF") || matches(8, "AIFC"))) return "aiff";
  if (matches(0, "0&\xb2u\x8ef\xcf\x11\xa6\xd9\x00\xaa\x00b\xcel")) return "wma";
  if (matches(0, "ADIF") || (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0)) return "aac";
  if (matches(0, "ID3") || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0)) return "mp3";
}

function cleanFilename(name: string) {
  return Array.from(name, character => (
    character.charCodeAt(0) < 32 || character === "/" || character === "\\" ? "_" : character
  )).join("").trim();
}

function decodeFilename(name: string) {
  try {
    return cleanFilename(decodeURIComponent(name));
  } catch {
    return cleanFilename(name);
  }
}

function dispositionFilename(header: string) {
  const extended = /(?:^|;)\s*filename\*=UTF-8'[^']*'([^;]+)/i.exec(header)?.[1];
  if (extended) return decodeFilename(extended.trim());
  const regular = /(?:^|;)\s*filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(header);
  return cleanFilename(regular?.[1]?.replace(/\\(.)/g, "$1") ?? regular?.[2] ?? "");
}

function pathFilename(url: URL) {
  return decodeFilename(url.pathname.split("/").pop() ?? "");
}

async function readResponse(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The link returned an empty file.");
  let bytesRead = 0;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      checkSize(bytesRead, limit);
      chunks.push(value);
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  checkSize(bytesRead, limit);
  return new Blob(chunks).arrayBuffer();
}

async function download(source: string, signal: AbortSignal) {
  let url: URL;
  try {
    url = new URL(source.trim());
  } catch {
    throw new Error(DIRECT_LINK);
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error(DIRECT_LINK);

  const deadline = AbortSignal.timeout(45_000);
  const requestSignal = AbortSignal.any([signal, deadline]);
  let response: Response;
  try {
    response = await fetch(url, { mode: "cors", credentials: "omit", signal: requestSignal });
  } catch {
    signal.throwIfAborted();
    if (deadline.aborted) throw new Error("The file link timed out. Try downloading it and importing the file.");
    throw new Error("The browser could not read this link. Try a host that allows cross-origin downloads, or import the downloaded file.");
  }

  let bytes: ArrayBuffer;
  let name: string;
  let type: string;
  try {
    if (!response.ok) throw new Error(`The file link returned HTTP ${response.status}.`);
    type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (type.startsWith("text/") || (type.startsWith("video/") && type !== "video/webm")
      || type === "application/xhtml+xml") throw new Error(DIRECT_LINK);
    const originalName = pathFilename(url);
    const attachedName = dispositionFilename(response.headers.get("content-disposition") ?? "");
    name = attachedName || pathFilename(response.url ? new URL(response.url) : url) || originalName;
    if (!attachedName && !extension(name) && extension(originalName)) name = originalName;
    if (!attachedName && /^(download|attachment)$/i.test(name)) name = "";
    const midi = MIDI_EXTENSIONS.includes(extension(name)) || /^(audio|application)\/(x-)?midi?$/.test(type);
    const limit = midi ? MAX_MIDI_BYTES : MAX_AUDIO_BYTES;
    const size = response.headers.get("content-length");
    if (size !== null) checkSize(Number(size), limit);
    bytes = await readResponse(response, limit);
    requestSignal.throwIfAborted();
  } catch (error) {
    signal.throwIfAborted();
    if (deadline.aborted) throw new Error("The file link timed out. Try downloading it and importing the file.");
    throw error;
  } finally {
    if (!response.bodyUsed) void response.body?.cancel().catch(() => {});
  }
  return { bytes, name, type };
}

function titleFromFilename(name: string, fallback: string) {
  return name.replace(/\.[^.]+$/, "").trim() || fallback;
}

export async function importSong(
  source: File | string, signal: AbortSignal, progress: (message: string) => void,
  events: ImportTranscriptionEvents = {},
): Promise<Song> {
  signal.throwIfAborted();
  let file: File | undefined;
  let downloadResult: { bytes: ArrayBuffer; name: string; type: string };
  if (typeof source === "string") {
    const videoId = parseYouTubeVideoId(source);
    if (videoId) return transcribeAudio({ videoId }, signal, progress, events);
    progress("Downloading file…");
    downloadResult = await download(source, signal);
  } else {
    file = source;
    checkSize(file.size, MIDI_EXTENSIONS.includes(extension(file.name)) ? MAX_MIDI_BYTES : MAX_AUDIO_BYTES);
    downloadResult = { bytes: await file.arrayBuffer(), name: file.name, type: file.type };
  }

  signal.throwIfAborted();
  const { bytes, name, type } = downloadResult;
  const suffix = extension(name);
  if (hasMidiHeader(bytes) || MIDI_EXTENSIONS.includes(suffix)) {
    progress("Reading MIDI notes…");
    return parseMidiSong(bytes, titleFromFilename(name, "Untitled MIDI"), `local-midi-${++nextMidiId}`);
  }
  const audioType = detectAudio(bytes);
  if (!audioType || (type.startsWith("video/") && !(type === "video/webm" && audioType === "webm"))) {
    throw new Error(typeof source === "string" ? DIRECT_LINK : "Choose a MIDI file or an audio recording such as WAV, MP3, FLAC, M4A or audio-only WebM.");
  }
  const audioName = audioType === "webm" ? `${titleFromFilename(name, "Piano recording")}.webm`
    : AUDIO_EXTENSIONS.includes(suffix) ? name : `${name || "Piano recording"}.${audioType}`;
  if (!file || file.name !== audioName || (audioType === "webm" && type !== "audio/webm")) {
    file = new File([bytes], audioName, { type: audioType === "webm" ? "audio/webm" : type });
  }
  const title = titleFromFilename(audioName, "Piano recording");
  return transcribeAudio({ file, audio: bytes, title }, signal, progress, events);
}
