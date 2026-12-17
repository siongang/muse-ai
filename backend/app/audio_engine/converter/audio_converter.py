"""
Audio Format Converter using FFmpeg.

Converts audio files to standard WAV format (16-bit PCM, 44100Hz, stereo)
for consistent playback in the audio engine.
"""
import json
import logging
import subprocess
from pathlib import Path
from typing import Optional, Dict, Any

logger = logging.getLogger(__name__)

_MAX_EBML_HEADER_BYTES = 4096
_WEBM_PROBE_TIMEOUT_SECONDS = 10


def _read_ebml_element(header: bytes, offset: int, limit: int) -> tuple[bytes, int, int]:
    if offset >= limit or header[offset] == 0:
        raise ValueError("Invalid EBML element ID")
    id_width = 9 - header[offset].bit_length()
    size_offset = offset + id_width
    if id_width > 4 or size_offset >= limit or header[size_offset] == 0:
        raise ValueError("Invalid EBML element size")
    size_width = 9 - header[size_offset].bit_length()
    data_offset = size_offset + size_width
    if data_offset > limit:
        raise ValueError("Incomplete EBML element size")
    size_mask = (1 << (7 * size_width)) - 1
    size = int.from_bytes(header[size_offset:data_offset], "big") & size_mask
    end = data_offset + size
    if size == size_mask or end > limit:
        raise ValueError("Incomplete EBML element")
    return header[offset:size_offset], data_offset, end


def _validate_webm_audio(input_path: Path) -> None:
    # FFprobe identifies both Matroska and WebM by the same demuxer name.
    # Read the EBML document type to distinguish them.
    with input_path.open("rb") as source:
        header = source.read(_MAX_EBML_HEADER_BYTES)
    try:
        header_id, offset, header_end = _read_ebml_element(header, 0, len(header))
        if header_id != b"\x1a\x45\xdf\xa3":
            raise ValueError("Missing EBML header")
        document_types = []
        while offset < header_end:
            element_id, start, offset = _read_ebml_element(header, offset, header_end)
            if element_id == b"\x42\x82":
                document_types.append(header[start:offset])
        if document_types != [b"webm"]:
            raise ValueError("Invalid WebM document type")
    except ValueError as exc:
        raise ValueError("Expected a valid WebM audio file") from exc

    try:
        result = subprocess.run(
            [
                "ffprobe", "-v", "error",
                "-protocol_whitelist", "file",
                "-probesize", "1048576", "-analyzeduration", "1000000", "-max_streams", "32",
                "-show_entries", "format=format_name:stream=codec_type", "-of", "json",
                str(input_path),
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            check=True,
            timeout=_WEBM_PROBE_TIMEOUT_SECONDS,
        )
        info = json.loads(result.stdout)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError) as exc:
        raise ValueError("Could not read WebM audio streams") from exc

    formats = info.get("format", {}).get("format_name", "").split(",")
    if "webm" not in formats:
        raise ValueError("Expected a valid WebM audio file")
    streams = info.get("streams", [])
    if not streams or any(stream.get("codec_type") != "audio" for stream in streams):
        raise ValueError("WebM uploads must contain only audio streams")


class AudioConverter:
    """
    Audio format converter using FFmpeg.
    
    Converts audio files to standardized WAV format:
    - 16-bit PCM
    - 44100 Hz sample rate
    - Stereo (2 channels)
    """
    
    TARGET_SAMPLE_RATE = 44100
    TARGET_CHANNELS = 2
    TARGET_FORMAT = "wav"
    TARGET_BIT_DEPTH = 16
    
    @classmethod
    def convert_to_wav(
        cls,
        input_path: Path,
        output_path: Path,
    ) -> Dict[str, Any]:
        """
        Convert audio file to standard WAV format.
        
        Args:
            input_path: Path to input audio file
            output_path: Path where converted WAV will be saved
            
        Returns:
            Dict with conversion metadata (duration, sample_rate, channels, file_size)
            
        Raises:
            FileNotFoundError: If input file doesn't exist
            subprocess.CalledProcessError: If ffmpeg conversion fails
            RuntimeError: If ffmpeg is not installed
        """
        if not input_path.exists():
            raise FileNotFoundError(f"Input file not found: {input_path}")
        
        # Ensure output directory exists
        output_path.parent.mkdir(parents=True, exist_ok=True)
        
        try:
            is_webm = input_path.suffix.lower() == ".webm"
            if is_webm:
                _validate_webm_audio(input_path)

            # Convert to WAV with specific parameters
            # -i: input file
            # -ar: sample rate
            # -ac: audio channels
            # -acodec: audio codec
            # -sample_fmt: sample format (16-bit signed integer)
            # -y: overwrite output file
            cmd = [
                "ffmpeg",
                *(["-nostdin", "-protocol_whitelist", "file", "-xerror"] if is_webm else []),
                "-i", str(input_path),
                *(["-map", "0:a:0"] if is_webm else []),
                "-ar", str(cls.TARGET_SAMPLE_RATE),
                "-ac", str(cls.TARGET_CHANNELS),
                "-acodec", "pcm_s16le",  # 16-bit PCM
                "-y",  # Overwrite output
                str(output_path)
            ]
            
            logger.info(f"Converting audio: {input_path.name} -> {output_path.name}")
            
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                check=True
            )
            
            logger.info(f"Conversion successful: {output_path}")
            
            # Get metadata from converted file
            metadata = cls.get_audio_metadata(output_path)
            
            return metadata
            
        except FileNotFoundError:
            logger.error("FFmpeg not found. Please install ffmpeg.")
            raise RuntimeError(
                "FFmpeg is not installed. Install it using: "
                "sudo apt-get install ffmpeg (Linux) or brew install ffmpeg (Mac)"
            )
        except subprocess.CalledProcessError as e:
            logger.error(f"FFmpeg conversion failed: {e.stderr}")
            raise RuntimeError(f"Audio conversion failed: {e.stderr}")
    
    @classmethod
    def get_audio_metadata(cls, audio_path: Path) -> Dict[str, Any]:
        """
        Extract metadata from audio file using ffprobe.
        
        Args:
            audio_path: Path to audio file
            
        Returns:
            Dict with duration, sample_rate, channels, file_size
        """
        if not audio_path.exists():
            raise FileNotFoundError(f"Audio file not found: {audio_path}")
        
        try:
            # Use ffprobe to get audio metadata
            cmd = [
                "ffprobe",
                "-v", "error",
                "-show_entries", "format=duration:stream=sample_rate,channels",
                "-of", "default=noprint_wrappers=1",
                str(audio_path)
            ]
            
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                check=True
            )
            
            # Parse output
            metadata = {}
            for line in result.stdout.strip().split("\n"):
                if "=" in line:
                    key, value = line.split("=", 1)
                    if key == "duration":
                        metadata["duration"] = float(value)
                    elif key == "sample_rate":
                        metadata["sample_rate"] = int(value)
                    elif key == "channels":
                        metadata["channels"] = int(value)
            
            # Add file size
            metadata["file_size"] = audio_path.stat().st_size
            
            return metadata
            
        except FileNotFoundError:
            logger.error("FFprobe not found. Please install ffmpeg.")
            raise RuntimeError("FFprobe is not installed (part of ffmpeg package)")
        except subprocess.CalledProcessError as e:
            logger.error(f"FFprobe failed: {e.stderr}")
            # Return basic metadata
            return {
                "duration": None,
                "sample_rate": cls.TARGET_SAMPLE_RATE,
                "channels": cls.TARGET_CHANNELS,
                "file_size": audio_path.stat().st_size if audio_path.exists() else 0
            }
    
    @classmethod
    def is_conversion_needed(cls, file_extension: str) -> bool:
        """
        Check if a file needs conversion based on its extension.
        
        Args:
            file_extension: File extension (e.g., '.mp3', '.wav')
            
        Returns:
            True if conversion is needed, False if already WAV
        """
        # Always convert to ensure consistent format (sample rate, channels, bit depth)
        # Even WAV files might have different specs
        return True
