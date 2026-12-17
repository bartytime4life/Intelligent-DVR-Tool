"""Optional adapter for a pre-existing trusted Chaplin environment."""
import argparse,configparser,hashlib,json,os,sys,tempfile
from pathlib import Path

def convert(source,dest):
    import cv2,math
    cap=cv2.VideoCapture(str(source))
    try:
        fps=cap.get(cv2.CAP_PROP_FPS)
        width,height=[int(cap.get(x)) for x in (cv2.CAP_PROP_FRAME_WIDTH,cv2.CAP_PROP_FRAME_HEIGHT)]
        count=round(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        if not (5<=fps<=120 and 1<=count<=1441 and 1<=count/fps<=12.01 and
                64<=width<=3840 and 64<=height<=3840 and width%2==height%2==0):
            raise ValueError('Choose a constant-rate, even-sized 1–12 second video.')
        out=cv2.VideoWriter(str(dest),cv2.VideoWriter_fourcc(*'mp4v'),25,(width,height))
        if not out.isOpened(): raise RuntimeError('MP4 writer unavailable')
        try:
            n=0
            for i in range(count):
                ok,frame=cap.read()
                if not ok or frame.shape[:2]!=(height,width): raise ValueError('Incomplete decode')
                while n*fps < (i+1)*25-1e-6:
                    out.write(frame)
                    n+=1
            if cap.read()[0]: raise ValueError('Unexpected frame count')
        finally: out.release()
    finally: cap.release()
    if n<25 or n>301: raise ValueError('Invalid output length')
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
                'model':'LRS3_V_WER19.1','verified':False}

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
