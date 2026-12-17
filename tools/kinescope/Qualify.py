"""Kinescope offline visual speech measurement. Only explicit --run processes clips."""
import argparse,configparser,hashlib,importlib.util,json,math,os,re,sys,tempfile,time
from collections import Counter
from pathlib import Path
from datetime import datetime,timezone
BASE=Path(__file__).resolve().parent
CFG='configs/LRS3_V_WER19.1.ini'
def module(name):
    spec=importlib.util.spec_from_file_location(name,BASE/(name+'.py'))
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    return mod
adapter=module('VisualSpeech')
def words(s):
    if type(s)!=str or len(s)>600 or not s.replace('’',"'").isascii():raise ValueError('Invalid output')
    return re.findall(r"[a-z0-9]+",s.lower().replace('’','').replace("'",""))
def edit(a,b):
    # Tuple order: total errors, replacements, omissions, insertions.
    row=[(i,0,0,i) for i in range(len(b)+1)]
    for i,x in enumerate(a,1):
        old=row;row=[(i,0,i,0)]
        for j,y in enumerate(b,1):
            if x==y: row.append(old[j-1]);continue
            choices=[]
            for prev,k in ((old[j-1],1),(old[j],2),(row[-1],3)):
                v=list(prev);v[0]+=1;v[k]+=1;choices.append(tuple(v))
            row.append(min(choices,key=lambda v:v[0]))
    return row[-1]
def score(ref,hyp):
    a,b=words(ref),words(hyp)
    if hyp.strip() and not b: raise ValueError('Unusable output')
    n,s,d,i=edit(a,b)
    return dict(words=len(a),sub=s,deleted=d,inserted=i,errors=n,
                result=('EXACT' if not n else 'BLANK' if not b else 'DIFFERENT') if a else ('FALSE WORDS' if b else 'QUIET'))
def summary(rows):
    done=[r for r in rows if 'errors' in r]
    speech=[r for r in done if r['words']]
    quiet=[r for r in done if not r['words']]
    n=sum(r['words'] for r in speech)
    elapsed=sorted(r['ms'] for r in done if 'ms' in r)
    return dict(planned=len(rows),completed=len(done),missed=len(rows)-len(done),
        speech=len(speech),exact=sum(r['result']=='EXACT' for r in speech),
        controls=len(quiet),false=sum(r['result']=='FALSE WORDS' for r in quiet),
        extra_words=sum(r['inserted'] for r in quiet),
        wer=round(sum(r['errors'] for r in speech)*100/n,2) if n else None,
        p95_ms=elapsed[math.ceil(.95*len(elapsed))-1] if elapsed else None,
        total_words=n,peak_mib=max((r['peak_mib'] for r in done if 'peak_mib' in r),default=None))
def digest(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for block in iter(lambda:f.read(1048576),b''):h.update(block)
    return h.hexdigest()
def plan(folder):
    data=json.loads((folder/'plan.json').read_text('utf8'))
    if type(data)!=list or not 2<=len(data)<=100:raise ValueError('Need 2–100 rows')
    ids=set();types=set()
    for row in data:
        if not isinstance(row,list) or len(row)!=2:raise ValueError('Bad row')
        k,s=row
        if not isinstance(k,str) or not re.fullmatch('[SN][0-9]{2,3}',k) or k in ids:raise ValueError('Bad ID')
        if not isinstance(s,str) or (k[0]=='N' and s!='') or (k[0]=='S' and (not words(s) or not s.isascii())): raise ValueError('Bad reference')
        ids.add(k);types.add(k[0])
    if len(types)!=2:raise ValueError('Include speech and silence')
    return data
def choose(folder,k):
    files=[p for p in folder.iterdir() if p.stem==k and p.suffix.lower() in {'.webm','.mp4','.mov','.avi','.mkv'}]
    if len(files)!=1:return None
    f=files[0]
    if f.is_symlink() or not f.is_file() or not 0<f.stat().st_size<=100*1024**2:return None
    return f
def assets(root):
    c=configparser.ConfigParser()
    if not (root/'pipelines/pipeline.py').is_file() or not c.read(root/CFG):raise ValueError('Chaplin configuration missing')
    if c['input']['modality']!='video' or any(c[k]['v_fps']!='25' for k in ['input','model']):raise ValueError('Wrong modality or frame rate')
    paths={k:(root/c['model'][k]).resolve() for k in ['model_path','model_conf','rnnlm','rnnlm_conf']}
    if any(not p.is_file() or p.stat().st_size==0 for p in paths.values()):raise ValueError('Missing weights or model configuration')
    return dict(paths,ini=root/CFG,pipeline=root/'pipelines/pipeline.py')
class Engine:
    def __init__(self,root,device,meta):
        paths=assets(root)
        meta['asset_sha256']={k:digest(p) for k,p in paths.items()}
        sys.path.insert(0,str(root));os.chdir(root)
        import torch
        self.torch=torch;self.device=torch.device(device);self.gpu=device=='cuda:0'
        meta['torch']=str(torch.__version__)
        if self.gpu:
            if not torch.cuda.is_available():raise RuntimeError('CUDA unavailable')
            meta['gpu']=torch.cuda.get_device_name(0)
            if not re.search(r'\bRTX 5080\b',meta['gpu'],re.I):raise RuntimeError('Expected RTX 5080')
        from pipelines.pipeline import InferencePipeline
        start=time.perf_counter()
        with torch.inference_mode():
            self.pipe=InferencePipeline(CFG,device=self.device,detector='mediapipe',face_track=True)
        self.encoder=self.pipe.model.model.encoder
        if not any(True for p in self.encoder.parameters()) or any(p.device!=self.device for p in self.encoder.parameters()):
            raise RuntimeError('Encoder device mismatch')
        if self.gpu:torch.cuda.synchronize(0)
        meta['init_ms']=round((time.perf_counter()-start)*1000)
    def __call__(self,path):
        torch=self.torch
        observed=[]
        def tensors(x):
            if torch.is_tensor(x):yield x
            elif isinstance(x,(list,tuple)):
                for part in x:yield from tensors(part)
        def observe(mod,inputs,out):
            observed.append(all(any(t.device==self.device and t.numel()>0 and t.is_floating_point() for t in tensors(z)) for z in (inputs,out)))
        hook=self.encoder.register_forward_hook(observe)
        try:
            if self.gpu:
                torch.cuda.synchronize(0);torch.cuda.reset_peak_memory_stats(0)
            start=time.perf_counter()
            with torch.inference_mode():text=self.pipe(str(path))
            if self.gpu:torch.cuda.synchronize(0)
            info={'ms':round((time.perf_counter()-start)*1000,2)}
            if not observed or not all(observed):raise RuntimeError('No matching encoder activity')
            info['encoder_device']=str(self.device)
            if self.gpu:info['peak_mib']=round(torch.cuda.max_memory_allocated(0)/1048576,1)
            return text,info
        finally:hook.remove()
def trial(row,f,ref,engine,work):
    import cv2
    with tempfile.TemporaryDirectory(dir=work) as tmp:
        p=Path(tmp);src=p/('clip'+f.suffix.lower());out=p/'silent.mp4'
        with f.open('rb') as fp:data=fp.read(100*1024**2+1)
        if len(data)>100*1024**2 or hashlib.sha256(data).hexdigest()!=row['sha256']:raise ValueError('Changed input')
        src.write_bytes(data)
        start=time.perf_counter();n=adapter.convert(src,out)
        cap=cv2.VideoCapture(str(out))
        try:
            if not cap.isOpened() or abs(cap.get(cv2.CAP_PROP_FPS)-25)>.001:raise ValueError('Bad conversion')
            for _ in range(n):
                if not cap.read()[0]:raise ValueError('Incomplete conversion')
            if cap.read()[0]:raise ValueError('Extra frames')
        finally:cap.release()
        row.update(frames=n,timing='continuous-pts-v1',prep_ms=round((time.perf_counter()-start)*1000,2))
        text,info=engine(out)
        row.update(score(ref,text),**info)
        row['rtf']=round(info['ms']/(40*n),3)
def save(out,report):
    report['summary']=summary(report['rows'])
    raw=json.dumps(report,indent=2,allow_nan=False)
    for name,data in [('receipt.json',raw),('Review.html',(BASE/'Report.template').read_text('utf8').replace('/*RECEIPT*/',raw.replace('<',r'\u003c')))]:
        temp=out/(name+'.tmp');temp.write_text(data,'utf8');temp.replace(out/name)
def run(args):
    folder=args.trials.resolve();root=args.chaplin.resolve()
    data=plan(folder);demo=args.demo
    mode='SIMULATED' if demo else 'MEASURED RUN' if args.run else 'PREFLIGHT'
    out=Path(tempfile.mkdtemp(prefix='Review-',dir=folder.parent))
    rows=[dict(id=k,result='PENDING',kind='Speech' if s else 'Silence') for k,s in data]
    report=dict(schema='kinescope.lab.v1',mode=mode,release='HOLD',utc=datetime.now(timezone.utc).isoformat(),rows=rows,device='none' if demo else args.device,
        plan_sha256=hashlib.sha256(json.dumps(data).encode()).hexdigest(),checks={})
    print('Results:',out,flush=True)
    args.output_dir=out
    if demo:
        for (k,s),row in zip(data,rows):
            h={'S02':'The last train arrives at noon','S04':'Can we meet Friday','S07':'','N03':'hello'}.get(k,s)
            row.update(score(s,h))
        save(out,report);return 0
    files=[choose(folder,k) for k,s in data]
    for f,row in zip(files,rows):
        if not f:row['result']='CHECK FILE'
        elif args.run:row['sha256']=digest(f)
        else:row['result']='PRESENT'
    if args.run:
        counts=Counter(r.get('sha256') for r in rows)
        for row in rows:
            if 'sha256' in row and counts[row['sha256']]>1:row['result']='DUPLICATE'
    checks=report['checks']
    for mod in ['cv2','torch','torchvision','torchaudio','mediapipe','av']:
        checks[mod]=importlib.util.find_spec(mod) is not None
    try:assets(root);checks['Chaplin assets']=True
    except Exception:checks['Chaplin assets']=False
    if args.device=='cuda:0':
        try:
            import torch
            checks['RTX 5080 visible']=bool(torch.cuda.is_available() and re.search(r'\bRTX 5080\b',torch.cuda.get_device_name(0),re.I))
        except Exception:checks['RTX 5080 visible']=False
    save(out,report)
    if not args.run:return 0 if all(checks.values()) and all(files) else 2
    if not all(checks.values()) or any(r['result']!='PENDING' for r in rows):
        report['mode']='BLOCKED';save(out,report);return 2
    previous=Path.cwd()
    try:
        try:engine=Engine(root,args.device,report)
        except Exception as e:
            report.update(mode='BLOCKED',failure='Engine initialization • '+type(e).__name__);save(out,report);return 2
        for row,f,(_,ref) in zip(rows,files,data):
            try:trial(row,f,ref,engine,out)
            except adapter.TimingError:row.update(result='ERROR',failure='Source timing rejected')
            except Exception as e:row['result']='ERROR';row['failure']=type(e).__name__
            print(row['id'],row['result'],flush=True);save(out,report)
    finally:os.chdir(previous)
    return 2 if report['summary']['missed'] else 0
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    opt=parser.add_mutually_exclusive_group()
    opt.add_argument('--demo',action='store_true');opt.add_argument('--run',action='store_true')
    parser.add_argument('--trials',type=Path,default=BASE/'Trials')
    parser.add_argument('--chaplin',type=Path,default=BASE/'chaplin')
    parser.add_argument('--consent',action='store_true')
    parser.add_argument('--device',choices=['cuda:0','cpu'],default='cuda:0')
    parser.add_argument('--open',action='store_true',help='Open the finished local report')
    a=parser.parse_args()
    if a.run and not a.consent:parser.error('Real clips require --consent')
    status=run(a)
    if a.open:
        import webbrowser
        webbrowser.open((a.output_dir/'Review.html').as_uri())
    sys.exit(status)
