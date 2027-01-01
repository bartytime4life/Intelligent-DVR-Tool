"""Generated recordings, one per row of docs/recording-formats.md. Plain shapes; no camera footage."""
from fractions import Fraction

QUIET = {'x265-params': 'log-level=none'}
ROWS = {
    'h264.mp4': dict(codec='libx264'),
    'h264.mov': dict(codec='libx264'),
    'h264.mkv': dict(codec='libx264'),
    'h264.avi': dict(codec='libx264', options={'bf': '0'}, clock=10),
    'mjpeg.avi': dict(codec='mjpeg', pixels='yuvj420p', clock=10),
    'mpeg4.avi': dict(codec='mpeg4', clock=10),
    'vp9.webm': dict(codec='libvpx-vp9'),
    'h265.mp4': dict(codec='libx265', options=QUIET),
    'h265.mkv': dict(codec='libx265', options=QUIET),
    'h265-10bit.mkv': dict(codec='libx265', options=QUIET, pixels='yuv420p10le'),
    'h264.ts': dict(codec='libx264', container='mpegts'),
    'h265.ts': dict(codec='libx265', options=QUIET, container='mpegts'),
    'h265-audio.ts': dict(codec='libx265', options=QUIET, container='mpegts', audio=True),
    'mpeg2.ts': dict(codec='mpeg2video', container='mpegts', clock=25, rate=25),
    'variable.mp4': dict(codec='libx264', variable=True),
    'variable-h265.mkv': dict(codec='libx265', options=QUIET, variable=True),
    'raw.h264': dict(codec='libx264', container='h264'),
    'av1.mp4': dict(codec='libsvtav1'),
}


def picture(i, size=(320, 240)):
    import numpy as np
    image = np.full((size[1], size[0], 3), 40, np.uint8)
    image[:, size[0] // 2:] = 170
    left = 10 + 4 * (i % 60)
    image[20:60, left:left + 40] = (0, 0, 230)
    return image


def write(path, codec, *, container=None, options=None, pixels='yuv420p', clock=90000, rate=10,
          frames=30, variable=False, audio=False, size=(320, 240)):
    import av
    import numpy as np
    base, step = Fraction(1, clock), clock // rate
    with av.open(str(path), 'w', format=container) as output:
        stream = output.add_stream(codec, rate=rate, options=options or {})
        stream.width, stream.height, stream.pix_fmt = *size, pixels
        stream.codec_context.time_base = base
        sound = output.add_stream('aac', rate=16000) if audio else None
        at = 0
        for i in range(frames):
            frame = av.VideoFrame.from_ndarray(picture(i, size), format='bgr24').reformat(format=pixels)
            frame.pts, frame.time_base = at, base
            frame.duration = (step * 2 // 3 if i % 3 else step * 5 // 3) if variable else step
            at += frame.duration
            output.mux(stream.encode(frame))
        if sound:
            for k in range(frames * 16000 // rate // 1024):
                quiet = av.AudioFrame.from_ndarray(np.zeros((1, 1024), np.float32), format='fltp', layout='mono')
                quiet.rate, quiet.pts, quiet.time_base = 16000, k * 1024, Fraction(1, 16000)
                output.mux(sound.encode(quiet))
            output.mux(sound.encode())
        output.mux(stream.encode())
    return path


def rotated(source, path, turns=1):
    """Store a clockwise quarter-turn in an MP4 track header, as phones do; the pictures stay sideways."""
    data = bytearray(source.read_bytes())
    at = data.index(b'tkhd') + 4 + 40  # Version 0: the 3x3 matrix follows 40 bytes of fields.
    one, minus = (65536).to_bytes(4, 'big'), (-65536).to_bytes(4, 'big', signed=True)
    zero = bytes(4)
    matrix = {1: [zero, one, zero, minus, zero, zero], 2: [minus, zero, zero, zero, minus, zero],
              3: [zero, minus, zero, one, zero, zero]}[turns]
    data[at:at + 24] = b''.join(matrix)
    path.write_bytes(data)
    return path


def arrival_times(source, path):
    """The 192-byte packets of .m2ts/.mts files: a 4-byte arrival time before each packet."""
    data = source.read_bytes()
    path.write_bytes(b''.join(bytes(4) + data[i:i + 188] for i in range(0, len(data), 188)))
    return path
