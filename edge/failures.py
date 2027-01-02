"""Fixed worker failure codes. A child writes at most one allowlisted {"code"} file;
parents accept nothing else. Codes never carry paths, URLs, credentials, addresses
or native messages, so they are safe for status responses and the diagnostic log."""
import contextlib
import json
from pathlib import Path
import signal
import sys

from .fileops import replace
from .media_coverage import MESSAGES as COVERAGE

# Analyzer child (edge.analysis_worker) and parent-observed analysis exits.
ANALYSIS = {**COVERAGE,
    'VIDEO_OPEN_FAILED': 'The analyzer could not open the recording. Check that it plays locally, or export it again as H.264 or H.265 in an MP4 or .ts file. No result was published.',
    'FRAME_RATE_INVALID': 'The recording has no valid frame rate, so rule timing cannot be computed. Re-encode a constant-frame-rate copy and retry.',
    'STRIDE_EXCEEDS_GAP': 'At this recording frame rate the sampling interval exceeds a rule max_gap. Adjust the rules or use a higher-frame-rate recording.',
    'MODEL_LOAD_FAILED': 'The selected runtime could not load the configured model. Check the model file and its configured profile.',
    'MODEL_OUTPUT_INVALID': 'The model output does not match its configured profile and labels. Check the model, profile and labels file.',
    'INFERENCE_FAILED': 'Inference failed on a frame. Check the model and profile; no result was published.',
    'FRAME_TOO_LARGE': 'The recording exceeds the 4K frame bound. Analyze a lower-resolution copy.',
    'NO_FRAMES': 'No frames could be decoded from the recording. The installed decoder may not support its format; on Linux it cannot read AV1. Export it again as H.264 or H.265. No result was published.',
    'DETECTION_LIMIT': 'The recording produced more than 100,000 detections. Split it or raise the rule thresholds.',
    'RESULT_LIMIT': 'The review result would exceed 32 MiB. Split the recording into shorter parts.',
    'INPUT_CHANGED': 'An input changed during analysis. Restore the configured files and retry.',
    'DEPENDENCY_MISSING': 'Required analysis dependencies are missing or incompatible. Rerun the installer.',
    'MEMORY_LIMIT': 'Analysis reached its memory limit. Try a shorter or lower-resolution recording.',
    'CPU_LIMIT': 'Analysis reached its CPU-time limit. Try a shorter recording.',
    'FILE_SIZE_LIMIT': 'Analysis reached its output file-size limit. Split the recording.',
    'WORKER_KILLED': 'The operating system stopped the analyzer, possibly for low memory. Check free memory and retry a shorter recording.',
    'WORKER_CRASHED': 'The analyzer stopped in native code, possibly at its memory limit. Check the recording and model, then retry.',
}
# Viewing-copy child (edge.playback_copy). The original recording and its results are never touched.
PLAYBACK = {
    'COPY_SOURCE': 'The original recording could not be read in full, so no copy was made. Check the saved original, then retry.',
    'COPY_TIMING': 'This recording has missing or repeated frame times, so a copy could not keep them. Export it again from the DVR as MP4.',
    'COPY_SIZE': 'The playable copy would exceed 512 MiB. Export a shorter part of the recording and analyze that.',
    'COPY_ENCODER': 'The installed video package cannot make a playable copy. Rerun the installer, then retry.',
    'DEPENDENCY_MISSING': 'Required video dependencies are missing or incompatible. Rerun the installer.',
    'MEMORY_LIMIT': 'Making the copy reached its memory limit. Use a lower-resolution recording.',
    'CPU_LIMIT': 'Making the copy reached its CPU-time limit. Use a shorter recording.',
    'FILE_SIZE_LIMIT': 'The playable copy would exceed 512 MiB. Export a shorter part of the recording and analyze that.',
    'WORKER_KILLED': 'The operating system stopped the copy, possibly for low memory. Check free memory and retry.',
    'WORKER_CRASHED': 'The copy stopped in native video code. Export the recording again from the DVR as MP4, then retry.',
}
# Movement child (edge.movement). It reads the analyzed recording and its results and changes neither.
MOVEMENT = {
    'MOVEMENT_MODEL': 'The pose model that comes with the app is missing or cannot be read here. Rerun the installer, then retry.',
    'MOVEMENT_SOURCE': 'The recording no longer matches its analyzed frames. Analyze it again, then retry.',
    'MOVEMENT_TRACKS': 'These results were made before tracking was added. Analyze the recording again, then retry.',
    'MOVEMENT_PEOPLE': 'No person was followed for more than one sample, so there is no movement to measure.',
    'DEPENDENCY_MISSING': 'Required video dependencies are missing or incompatible. Rerun the installer.',
    'MEMORY_LIMIT': 'Measuring movement reached its memory limit. Use a lower-resolution recording.',
    'CPU_LIMIT': 'Measuring movement reached its CPU-time limit. Analyze a shorter part of the recording.',
    'FILE_SIZE_LIMIT': 'The movement record would be too large. Analyze a shorter part of the recording.',
    'WORKER_KILLED': 'The operating system stopped the measurement, possibly for low memory. Check free memory and retry.',
    'WORKER_CRASHED': 'The measurement stopped in native code. Analyze the recording again, then retry.',
}
# Sound child (edge.sound). It reads the sound track of an analyzed recording and changes nothing.
SOUND = {
    'SOUND_SOURCE': 'The sound of this recording could not be read. Export it again from the DVR as MP4, then retry.',
    'DEPENDENCY_MISSING': 'Required video dependencies are missing or incompatible. Rerun the installer.',
    'MEMORY_LIMIT': 'Listening reached its memory limit. Use a shorter part of the recording.',
    'CPU_LIMIT': 'Listening reached its CPU-time limit. Use a shorter part of the recording.',
    'FILE_SIZE_LIMIT': 'The sound record would be too large. Use a shorter part of the recording.',
    'WORKER_KILLED': 'The operating system stopped the listening step, possibly for low memory. Check free memory and retry.',
    'WORKER_CRASHED': 'The listening step stopped in native code. Export the recording again from the DVR as MP4, then retry.',
}
# Printed-clock child (edge.printed_clock). It reads the date and time printed on the pictures and changes nothing.
CLOCK = {
    'CLOCK_SOURCE': 'The pictures of this recording could not be read. Export it again from the DVR as MP4, then retry.',
    'CLOCK_MODELS': 'The text reader is not installed on this computer. The guide below shows the one step that installs it.',
    'CLOCK_MODELS_UNUSABLE': 'The text reader on this computer could not be used. Delete its folder and install it again, as the guide below shows.',
    'DEPENDENCY_MISSING': 'Required video dependencies are missing or incompatible. Rerun the installer.',
    'MEMORY_LIMIT': 'Reading the clock reached its memory limit. Use a shorter or lower-resolution recording.',
    'CPU_LIMIT': 'Reading the clock reached its CPU-time limit. Use a shorter part of the recording.',
    'FILE_SIZE_LIMIT': 'The clock record would be too large. Use a shorter part of the recording.',
    'WORKER_KILLED': 'The operating system stopped the clock reader, possibly for low memory. Check free memory and retry.',
    'WORKER_CRASHED': 'The clock reader stopped in native code. Export the recording again from the DVR as MP4, then retry.',
}
# Whole-recording children (edge.whole_recording): plan the parts, then copy one part. The original is never changed.
WHOLE = {
    'WHOLE_SOURCE': 'The recording could not be read in full, so it could not be divided into parts. Export it again from the DVR as MP4, then retry.',
    'WHOLE_TIMING': 'This recording has missing or repeated frame times, so its parts could not be placed in time. Export it again from the DVR as MP4.',
    'WHOLE_SIZE': 'This recording is over the 8 GiB limit for one run. Export a shorter part from the DVR.',
    'DEPENDENCY_MISSING': 'Required video dependencies are missing or incompatible. Rerun the installer.',
    'MEMORY_LIMIT': 'Reading the recording reached its memory limit. Export a shorter part from the DVR.',
    'CPU_LIMIT': 'Reading the recording reached its CPU-time limit. Export a shorter part from the DVR.',
    'FILE_SIZE_LIMIT': 'One part of the recording would exceed 512 MiB. Export it at a lower quality, then retry.',
    'WORKER_KILLED': 'The operating system stopped the work, possibly for low memory. Check free memory and retry.',
    'WORKER_CRASHED': 'Reading the recording stopped in native video code. Export it again from the DVR as MP4, then retry.',
}
# Segment capture and RTSP/public preview children.
_RTSP = ('STREAM_OPEN_FAILED', 'STREAM_INTERRUPTED', 'UPSTREAM_UNREACHABLE', 'REDIRECT_REFUSED',
         'RTSP_RESPONSE_INVALID', 'RTSP_UNAUTHORIZED', 'RTSP_NOT_FOUND', 'RTSP_STATUS_4XX', 'RTSP_STATUS_5XX',
         'DIMENSIONS_UNSUPPORTED', 'DEPENDENCY_MISSING', 'MEMORY_LIMIT')
CAPTURE = frozenset(_RTSP + ('CAPTURE_DEADLINE', 'ENCODER_UNAVAILABLE', 'SEGMENT_LIMIT', 'SEGMENT_VERIFY_FAILED'))
FEED = frozenset(_RTSP + ('FRAME_LIMIT', 'ADDRESS_REFUSED', 'DNS_FAILED', 'CONNECT_FAILED', 'TLS_VERIFY_FAILED',
    'TLS_FAILED', 'HTTP_TIMEOUT', 'HTTP_STATUS_4XX', 'HTTP_STATUS_5XX', 'HTTP_STATUS_OTHER', 'HTTP_RESPONSE_INVALID',
    'CONTENT_TYPE_REFUSED', 'IMAGE_LIMIT', 'IMAGE_INVALID', 'IMAGE_TIMEOUT', 'MJPEG_INVALID'))
EXITS = frozenset({'CPU_LIMIT', 'FILE_SIZE_LIMIT', 'MEMORY_LIMIT', 'WORKER_KILLED', 'WORKER_CRASHED'})


class Failure(ValueError):
    """A ValueError carrying a fixed code; str() stays the local CLI/test message."""
    def __init__(self, code, message=None):
        super().__init__(message or code)
        self.failure = code


def tag(code, error):
    """Attach a code without changing an exception's type or message."""
    if getattr(error, 'failure', None) is None:
        error.failure = code(error) if callable(code) else code
    return error


@contextlib.contextmanager
def failing(code):
    try:
        yield
    except Exception as error:
        tag(code, error)
        raise


def code_of(error):
    # Python MemoryError (RLIMIT_AS, Windows job commit) or cv2.error StsNoMem (-4).
    if isinstance(error, MemoryError) or (type(error).__module__ == 'cv2' and getattr(error, 'code', None) == -4):
        return 'MEMORY_LIMIT'
    if isinstance(error, ImportError):
        return 'DEPENDENCY_MISSING'
    code = getattr(error, 'failure', None)
    return code if isinstance(code, str) else None


def record(directory, error, allowed):
    """Child side, best effort: replace failure.json with one allowlisted code."""
    code = code_of(error)
    if code not in allowed:
        return None
    with contextlib.suppress(OSError):
        temporary = Path(directory) / 'failure.tmp'
        temporary.write_text(json.dumps({'code': code}), encoding='utf-8')
        replace(temporary, Path(directory) / 'failure.json')
        return code


def read(directory, allowed):
    """Parent side: exactly {"code": <allowlisted>} in at most 1 KiB, else None."""
    from .evaluation import read_json
    try:
        value = read_json(Path(directory) / 'failure.json', 1024)
    except (OSError, ValueError):
        return None
    if isinstance(value, dict) and set(value) == {'code'} and isinstance(value['code'], str) and value['code'] in allowed:
        return value['code']
    return None


def exit_cause(returncode):
    """Classify a nonzero exit that left no failure file: POSIX signals, Windows NTSTATUS."""
    if returncode is None or returncode >= 0 and sys.platform != 'win32':
        return None
    if returncode < 0:
        number = -returncode
        return {getattr(signal, 'SIGXCPU', 24): 'CPU_LIMIT', getattr(signal, 'SIGXFSZ', 25): 'FILE_SIZE_LIMIT',
                getattr(signal, 'SIGKILL', 9): 'WORKER_KILLED'}.get(number, 'WORKER_CRASHED')
    if returncode >= 0xC0000000:  # STATUS_NO_MEMORY / STATUS_COMMITMENT_LIMIT, else an unhandled native exception
        return 'MEMORY_LIMIT' if returncode in (0xC0000017, 0xC000012D) else 'WORKER_CRASHED'
    return None
