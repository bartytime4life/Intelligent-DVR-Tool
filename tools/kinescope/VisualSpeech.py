"""Optional adapter for a pre-existing trusted Chaplin environment."""
import argparse,configparser,hashlib,json,os,sys,tempfile
from pathlib import Path

class TimingError(ValueError):
    """The input does not establish a continuous constant-rate timeline."""


def check_time(index, elapsed, previous, fps):
    if elapsed is None or not 5 <= fps <= 120:
        raise TimingError('Missing source timing or unsupported rate')
    # Allow millisecond container rounding, never a dropped or duplicate frame.
    if previous is not None and (elapsed <= previous or abs(elapsed-previous-1/fps) > .002):
        raise TimingError('Gap, duplicate or varying presentation timestamps')
    if abs(elapsed-index/fps) > .002:
        raise TimingError('Source timestamps drift from the declared frame rate')


def convert(source, dest):
    import av
    import cv2
    from fractions import Fraction

    with av.open(str(source)) as container:
        if len(container.streams.video) != 1:
            raise TimingError('Expected a single video timeline')
        stream = container.streams.video[0]
        fps = stream.average_rate
        if not fps or not 5 <= fps <= 120:
            raise TimingError('Expected a known video rate from 5 to 120 fps')
        width, height = stream.width, stream.height
        if not (64 <= width <= 3840 and 64 <= height <= 3840 and width%2 == height%2 == 0):
            raise ValueError('Choose an even-sized video between 64 and 3840 pixels per side')
        out = cv2.VideoWriter(str(dest), cv2.VideoWriter_fourcc(*'mp4v'), 25, (width,height))
        if not out.isOpened():
            raise RuntimeError('MP4 writer unavailable')
        n = count = 0
        first = previous = last = None
        try:
            for frame in container.decode(stream):
                if frame.pts is None or not frame.time_base or frame.is_corrupt:
                    raise TimingError('Missing presentation timestamp or corrupt frame')
                if (frame.width, frame.height) != (width, height):
                    raise ValueError('Video dimensions changed')
                pts = frame.pts * frame.time_base
                if first is None:
                    first = pts
                    if abs(first) > .002:
                        raise TimingError('Expected a zero-based video timeline')
                elapsed = pts - first
                check_time(count, elapsed, previous, fps)
                if (count+1)/fps > 12.01:
                    raise TimingError('Clip exceeds 12 seconds')
                # Hold the prior frame until the next presentation timestamp.
                while last is not None and Fraction(n,25) < elapsed:
                    out.write(last)
                    n += 1
                last = frame.to_ndarray(format='bgr24')
                previous = elapsed
                count += 1
            if count/fps < 1 or (stream.frames and stream.frames != count):
                raise TimingError('Short or incomplete clip')
            end = count/fps
            if stream.duration is not None:
                declared = stream.duration * stream.time_base
            elif container.duration is not None:
                declared = Fraction(container.duration, av.time_base)
            else:
                raise TimingError('Cannot verify the end of the source timeline')
            if abs(declared-end) > .002:
                raise TimingError('Decoded duration differs from the source timeline')
            while Fraction(n,25) < end:
                out.write(last)
                n += 1
        finally:
            out.release()
    if not 25 <= n <= 301:
        raise TimingError('Invalid output length')
    return n

def infer(path,root,device):
    cfg=Path('configs/LRS3_V_WER19.1.ini')
    previous=Path.cwd()
    os.chdir(root)
    try:
        spec=configparser.ConfigParser()
        spec.read(cfg)
        if spec['input']['modality']!='video' or any(spec[k]['v_fps']!='25' for k in ('input','model')):
            raise ValueError('Expected video-only 25 Hz configuration')
        for key in ('model_path','model_conf','rnnlm','rnnlm_conf'):
            if not Path(spec['model'][key]).is_file(): raise FileNotFoundError(key)
        sys.path.insert(0,str(root))
        import torch
        from pipelines.pipeline import InferencePipeline
        with torch.inference_mode():
            model=InferencePipeline(str(cfg),device=torch.device(device),detector='mediapipe',face_track=True)
            return model(str(path))
    finally: os.chdir(previous)

def run(video,root,device='cpu'):
    video=video.resolve(strict=True)
    if video.suffix.lower() not in {'.webm','.mp4','.mov','.avi','.mkv'} or not 0<video.stat().st_size<=100*1024**2:
        raise ValueError('Expected local video up to 100 MiB')
    with tempfile.TemporaryDirectory(prefix='kinescope-') as directory:
        base=Path(directory).resolve()
        source=base/('source'+video.suffix.lower())
        with video.open('rb') as f: data=f.read(100*1024**2+1)
        if len(data)>100*1024**2: raise ValueError('Source grew')
        digest=hashlib.sha256(data).hexdigest()
        source.write_bytes(data)
        silent=base/'silent.mp4'
        n=convert(source,silent)
        text=infer(silent,root.resolve(strict=True),device)
        if not isinstance(text,str) or not text.strip() or len(text)>600: raise ValueError('No usable candidate')
        return {'schema':'kinescope.vsr.v1','sha256':digest,'frames':n,'text':text,
                'model':'LRS3_V_WER19.1','verified':False,'timing':'continuous-pts-v1'}

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('clip',type=Path)
    parser.add_argument('--chaplin',required=True,type=Path)
    parser.add_argument('--device',choices=['cpu','cuda:0'],default='cpu')
    parser.add_argument('--consent',required=True,action='store_true',help='Confirm permission for visual speech review')
    args=parser.parse_args()
    result=run(args.clip,args.chaplin,args.device)
    dest=args.clip.with_suffix('.vsr.json')
    with dest.open('x',encoding='utf8') as f: json.dump(result,f,ensure_ascii=False,indent=2)
    print('Unverified visual speech suggestion saved to',dest)
