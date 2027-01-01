"""Local, bounded recording coverage checks, separate from model inference."""
import math

SCHEMA = 'intelligent-dvr.media-coverage.v1'
SOURCE_CLOCK = 'source-pts-v1'
NOMINAL_CLOCK = 'nominal-unverified-v1'
MAX_SAFE_INTEGER = 2**53 - 1
MESSAGES = {
    'MEDIA_DEPENDENCY': 'Recording validation requires the optional PyAV dependency. Run the current installer or install the edge requirements, then retry.',
    'MEDIA_UNSUPPORTED': 'Recording validation requires one supported local video track within the recording limits. No result was published.',
    'MEDIA_CORRUPT': 'The recording failed strict decoding or contains corrupt media. Keep the original file and obtain a complete recording before retrying. No result was published.',
    'MEDIA_INCOMPLETE': 'Analysis stopped before the independently decoded recording ended. No completed result was published; keep the source and retry or inspect the recording.',
    'MEDIA_INVENTORY_MISMATCH': 'Decoded recording coverage does not match its reported frame count or duration. Keep the source and inspect or obtain a complete recording. No result was published.',
}


class CoverageError(ValueError):
    def __init__(self, code):
        self.code = self.failure = code  # failure: the worker's fixed failure-file code.
        super().__init__(MESSAGES[code])


HEADER_BYTES = 1024  # Enough for five transport-stream packets, with or without 4-byte arrival times.


def transport_stream(header):
    """MPEG transport streams have no magic number, only a 0x47 byte every 188 (or 192) bytes."""
    return any(len(header) > first + 4 * size and all(header[first + n * size] == 0x47 for n in range(5))
               for first, size in ((0, 188), (4, 192)))


def container_format(header):
    if header[:4] == b'RIFF' and header[8:12] == b'AVI ':
        return 'avi'
    if header[:4] == b'\x1aE\xdf\xa3':
        return 'matroska'
    if header[4:8] == b'ftyp':
        return 'mov'
    if transport_stream(header):
        return 'mpegts'
    raise CoverageError('MEDIA_UNSUPPORTED')


def open_strict(av, data, fmt=None):
    """Open one already-open local file; refuse other protocols, references and damaged packets."""
    fmt = fmt or container_format(data.read(HEADER_BYTES)); data.seek(0)
    return av.open(data, format=fmt, options={'protocol_whitelist': 'file',
        'enable_drefs': '0', 'use_absolute_path': '0',
        'err_detect': 'crccheck+bitstream+buffer+explode'})


def display_size(frame):
    """Size after the rotation stored in the file, which players and the analyzer both apply."""
    size = (frame.width, frame.height)
    return size[::-1] if round(getattr(frame, 'rotation', 0) / 90) % 2 else size


def unchecked(source_hash, frames, termination):
    return {'schema': SCHEMA, 'source_sha256': source_hash, 'status': 'not-checked',
            'termination': termination, 'analysis_frames': frames, 'validated_frames': 0,
            'declared_frames': None, 'declared_duration_seconds': None,
            'decoded_duration_seconds': None, 'duration_tolerance_seconds': None,
            'anchor': 'none', 'validator_version': None}


def verify(source, source_hash, observed_frames, progress=None, *, sampled_pts=None, timeline=None):
    """Check an alleged EOF using strict decode plus available inventory anchors.

    Decode at most observed_frames + 1 frames: an additional frame already proves
    the analyzer stopped early. A clean native EOF alone never certifies coverage.
    Native calls run within the service worker's existing time/memory limits.
    Optionally supply a dict from sampled frame indices to None. Populate it
    only after the whole stream has monotonic PTS, usable extent and a matching
    source hash. An optional empty timeline dict receives the same bounded
    decode's raw PTS and presentation intervals. Never infer a frame end
    from the next *sample*, which may be dozens of decoded frames later.
    """
    from .evaluation import local_file, digest
    source = local_file(source)
    if not 16 <= source.stat().st_size <= 512 * 1024**2 or type(observed_frames) is not int or not 1 <= observed_frames <= 100000:
        raise CoverageError('MEDIA_UNSUPPORTED')
    if sampled_pts is not None and (not isinstance(sampled_pts, dict) or len(sampled_pts) > 10000
            or any(type(i) is not int or not 0 <= i < observed_frames or v is not None for i, v in sampled_pts.items())):
        raise ValueError('Invalid sampled timestamp request')
    if timeline is not None and (not isinstance(timeline, dict) or timeline):
        raise ValueError('Expected an empty timeline')
    ticks = []
    time_base = None
    try:
        import av
    except ImportError:
        raise CoverageError('MEDIA_DEPENDENCY') from None
    with source.open('rb') as data:
        fmt = container_format(data.read(HEADER_BYTES))
        try:
            with open_strict(av, data, fmt) as container:
                if len(container.streams.video) != 1 or len(container.streams) > 16:
                    raise CoverageError('MEDIA_UNSUPPORTED')
                video = container.streams.video[0]
                codec = video.codec_context
                if codec is None or not 0 < codec.width * codec.height <= 3840 * 2160:
                    raise CoverageError('MEDIA_UNSUPPORTED')
                size = (codec.width, codec.height)
                codec.thread_count = 1
                codec.options = {**codec.options, 'err_detect': 'crccheck+bitstream+buffer+explode'}
                declared_frames = video.frames if video.frames > 0 else None
                duration = None
                container_duration = False
                streamed = fmt == 'mpegts'
                if streamed:
                    pass  # No inventory: FFmpeg only estimates this length from the last timestamps.
                elif video.duration is not None and video.time_base is not None:
                    duration = float(video.duration * video.time_base)
                elif len(container.streams) == 1 and container.duration is not None:
                    # Container duration can include longer audio; never use it for mixed tracks.
                    duration = float(container.duration / av.time_base)
                    container_duration = True
                if duration is not None and (not math.isfinite(duration) or duration <= 0):
                    duration = None
                first = last_end = shown = None
                packet_ticks = longest_packet = 0
                count = 0
                timing_valid = True
                previous = None
                tick = .001
                for packet in container.demux(video):
                    if packet.is_corrupt:
                        raise CoverageError('MEDIA_CORRUPT')
                    if packet.size and packet.duration:
                        packet_ticks += packet.duration
                        longest_packet = max(longest_packet, packet.duration)
                    for frame in packet.decode():
                        count += 1
                        if count > observed_frames:
                            raise CoverageError('MEDIA_INCOMPLETE')
                        if frame.is_corrupt or (frame.width, frame.height) != size:
                            raise CoverageError('MEDIA_CORRUPT')
                        if shown is None:
                            shown = display_size(frame)
                        elif shown != display_size(frame):
                            raise CoverageError('MEDIA_CORRUPT')
                        if (type(frame.pts) is not int or abs(frame.pts) > MAX_SAFE_INTEGER or
                                frame.time_base is None or frame.time_base <= 0 or
                                (time_base is not None and frame.time_base != time_base)):
                            timing_valid = False
                        else:
                            time_base = frame.time_base
                            seconds = float(frame.pts * frame.time_base)
                            if not math.isfinite(seconds) or (previous is not None and seconds <= previous):
                                timing_valid = False
                            if first is None:
                                first = seconds
                            if timing_valid:
                                ticks.append(frame.pts)
                            previous = seconds
                            tick = max(tick, float(frame.time_base))
                            last_end = frame.pts + frame.duration if frame.duration and frame.duration > 0 else None
                        if progress is not None:
                            progress(count)
                if count != observed_frames:
                    raise CoverageError('MEDIA_INVENTORY_MISMATCH')
                if declared_frames is not None and declared_frames != count:
                    raise CoverageError('MEDIA_INVENTORY_MISMATCH')
                # Container duration can describe an extent from timeline zero,
                # rather than the span from the first frame. Do not guess a
                # normalization for nonzero/unknown origins (e.g. valid WebM).
                if container_duration and (not timing_valid or first is None or abs(first) > tick / 2 + .000001):
                    duration = None
                # Transport streams give start times only. The last picture is taken to last
                # as long as the one before it; completeness stays unverified either way.
                if streamed and timing_valid and last_end is None and len(ticks) > 1:
                    last_end = 2 * ticks[-1] - ticks[-2]
                # Subtract ticks before conversion to avoid cancellation at large origins.
                decoded_duration = (float((last_end - ticks[0]) * time_base)
                                    if timing_valid and ticks and last_end is not None else None)
                duration_checked = duration is not None and decoded_duration is not None
                tolerance = tick / 2 + .000001 if duration_checked else None
                # MP4 stores lengths in decoding order. With reordered pictures of uneven length
                # the last one shown can carry another picture's length, so the two ends may
                # differ by up to one picture although every frame and the total are accounted for.
                if (duration_checked and abs(duration - decoded_duration) > tolerance and declared_frames == count and not container_duration and video.time_base == time_base
                        and packet_ticks == video.duration and ticks[0] == (video.start_time or 0)):
                    tolerance = max(tolerance, float(longest_packet * time_base) + .000001)
                if duration_checked and abs(duration - decoded_duration) > tolerance:
                    raise CoverageError('MEDIA_INVENTORY_MISMATCH')
                anchors = (['frames'] if declared_frames is not None else []) + (['duration'] if duration_checked else [])
                result = {**unchecked(source_hash, observed_frames, 'source-end'),
                          'status': 'inventory-matched' if anchors else 'unverified',
                          'validated_frames': count, 'declared_frames': declared_frames,
                          'declared_duration_seconds': duration,
                          'decoded_duration_seconds': decoded_duration,
                          'duration_tolerance_seconds': tolerance,
                          'anchor': '+'.join(anchors) if anchors else 'none',
                          'validator_version': av.__version__}
        except CoverageError:
            raise
        except (av.error.FFmpegError, ValueError, OverflowError):
            raise CoverageError('MEDIA_CORRUPT') from None
    if digest(source) != source_hash:
        raise CoverageError('MEDIA_INVENTORY_MISMATCH')
    if timing_valid and decoded_duration is not None and math.isfinite(decoded_duration) and decoded_duration > 0:
        times = [float((pts - ticks[0]) * time_base) for pts in ticks] + [decoded_duration]
        if ticks[-1] - ticks[0] <= MAX_SAFE_INTEGER and all(a < b for a, b in zip(times, times[1:])):
            if sampled_pts is not None:
                sampled_pts.update({i: times[i] for i in sampled_pts})
            if timeline is not None:
                timeline.update(source_time_base=[time_base.numerator, time_base.denominator],
                                source_start_pts=ticks[0], width=shown[0], height=shown[1],
                                frames=[dict(source_pts=pts, source_seconds=times[i],
                                             source_end_seconds=times[i+1]) for i, pts in enumerate(ticks)])
    return result


def validate(value, source_hash, frames, state):
    """Validate declarations without loading native libraries; hashes are not signatures."""
    from .evaluation import require, sha, integer, number
    require(isinstance(value, dict) and set(value) == set(unchecked(source_hash, frames, 'source-end')),
            'Invalid media coverage declaration')
    require(value['schema'] == SCHEMA and sha(value['source_sha256']) == source_hash
            and value['analysis_frames'] == frames, 'Media coverage source/frame mismatch')
    integer(value['analysis_frames'], 'coverage analysis frames', 1, 100000)
    integer(value['validated_frames'], 'coverage validated frames', 0, 100000)
    require(value['status'] in ('not-checked', 'unverified', 'inventory-matched'), 'Unknown media coverage status')
    require(value['termination'] in ('source-end', 'frame-limit', 'event-limit'), 'Unknown analysis termination')
    for key in ('declared_duration_seconds', 'decoded_duration_seconds'):
        if value[key] is not None:
            number(value[key], key, .000000001, 1e12)
    if value['duration_tolerance_seconds'] is not None:
        number(value['duration_tolerance_seconds'], 'duration tolerance', .000000001, 3600)
    if value['declared_frames'] is not None:
        integer(value['declared_frames'], 'declared frame count', 1, 100000)
    if value['status'] == 'not-checked':
        require(state == 'partial' and value == unchecked(source_hash, frames, value['termination'])
                and value['termination'] != 'source-end', 'Invalid unchecked coverage')
        return value
    require(value['termination'] == 'source-end' and value['validated_frames'] == frames and
            isinstance(value['validator_version'], str) and 0 < len(value['validator_version']) <= 40,
            'Invalid decoded coverage')
    require(value['declared_frames'] is None or value['declared_frames'] == frames, 'Coverage frame inventory differs')
    anchors = (['frames'] if value['declared_frames'] is not None else []) + (
        ['duration'] if value['declared_duration_seconds'] is not None and value['decoded_duration_seconds'] is not None else [])
    if 'duration' in anchors:
        require(value['duration_tolerance_seconds'] is not None and
                abs(value['declared_duration_seconds'] - value['decoded_duration_seconds']) <= value['duration_tolerance_seconds'],
                'Coverage duration inventory differs')
    else:
        require(value['duration_tolerance_seconds'] is None, 'Unexpected duration tolerance')
    require(value['anchor'] == ('+'.join(anchors) if anchors else 'none'), 'Invalid coverage inventory anchor')
    require((state == 'completed' and value['status'] == 'inventory-matched' and bool(anchors)) or
            (state == 'partial' and value['status'] == 'unverified' and not anchors), 'Coverage does not justify analysis state')
    return value
