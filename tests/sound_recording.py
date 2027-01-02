"""Generated recordings with a known sound track. Tones and noise only; no footage and no voices. Software checks."""
from fractions import Fraction

RATE = 16000
SPEECH, ALARM = 440, 3000  # Tones that the stand-in models of tests/test_sound.py take for speech and an alarm.


def samples(seconds, tones=(), silent=(), noise=.002):
    """Quiet noise, with (start, end, hertz, loudness) tones added and (start, end) stretches of true zeros."""
    import numpy as np
    sound = np.random.default_rng(7).normal(0, noise, int(seconds * RATE)).astype(np.float32)
    for start, end, hertz, loudness in tones:
        a, b = int(start * RATE), int(end * RATE)
        sound[a:b] += loudness * np.sin(2 * np.pi * hertz * np.arange(b - a) / RATE)
    for start, end in silent:
        sound[int(start * RATE):int(end * RATE)] = 0
    return sound


def write(path, seconds, sound=None, *, codec='libopus', late=0., lost=None, rate=6):
    """A drawn yard in VP9. `late` starts the sound after the picture. `lost` leaves (start, end) of it out of the file."""
    import av
    import numpy as np
    from long_recording import SIZE, draw, encoder
    name, options = encoder(30, True)
    with av.open(str(path), 'w') as output:
        video = output.add_stream(name, rate=rate, options=options)
        video.width, video.height, video.pix_fmt = *SIZE, 'yuv420p'
        audio = None
        if sound is not None:
            audio = output.add_stream(codec, rate=48000 if codec == 'libopus' else RATE, layout='mono')
        # Picture and sound are written side by side, as a recorder does. Browsers refuse a file where one follows the other.
        step, at = RATE // 10, 0
        def hear(until):
            nonlocal at
            while audio is not None and at < len(sound) and at + late * RATE < until * RATE:
                if not (lost and lost[0] * RATE <= at < lost[1] * RATE):
                    frame = av.AudioFrame.from_ndarray((sound[at:at + step] * 32767).clip(-32768, 32767).astype(np.int16)[None], format='s16', layout='mono')
                    frame.sample_rate, frame.pts, frame.time_base = RATE, at + int(late * RATE), Fraction(1, RATE)
                    output.mux(audio.encode(frame))
                at += step
        for i in range(int(seconds * rate)):
            frame = av.VideoFrame.from_ndarray(draw(i / rate, np), format='bgr24')
            frame.pts, frame.time_base = i, Fraction(1, rate)
            output.mux(video.encode(frame))
            hear((i + 1) / rate)
        output.mux(video.encode())
        if audio is not None:
            hear(float('inf'))
            output.mux(audio.encode())
    return path
