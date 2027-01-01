"""Kinescope offline visual speech measurement. Only --check-clips and --run read your clips."""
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
SCHEMA='kinescope.lab.v2'
DEMO=[['S01','Please open the blue folder'],['S02','The next train arrives at noon'],['S03','Bring me a paper map'],['S04','Can we meet on Friday'],
    ['S05','The yellow light is blinking'],['S06','Put the small box over there'],['S07','I left my keys at home'],['S08','We need three more chairs'],
    ['N01',''],['N02',''],['N03',''],['N04','']]
class Rejected(Exception):
    """The clip does not suit the test. This is a result, not a software failure."""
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
def summary(rows,groups=True):
    rows=[r for r in rows if r.get('kind')!='Refusal check']
    done=[r for r in rows if 'errors' in r]
    speech=[r for r in done if r['words']]
    quiet=[r for r in done if not r['words']]
    n=sum(r['words'] for r in speech);wrong=sum(r['errors'] for r in speech)
    # Scoring only the clips that worked can hide failure, so refused and failed speech also counts as missed.
    lost=sum(r.get('expected',0) for r in rows if 'errors' not in r)
    elapsed=sorted(r['ms'] for r in done if 'ms' in r)
    rejected=[r for r in rows if r['result']=='REJECTED']
    result=dict(planned=len(rows),completed=len(done),missed=len(rows)-len(done),rejected=len(rejected),
        rejected_speech=sum(r.get('kind')=='Speech' for r in rejected),rejected_silence=sum(r.get('kind')=='Silence' for r in rejected),
        reasons=dict(Counter(r['failure'] for r in rejected)),
        speech=len(speech),exact=sum(r['result']=='EXACT' for r in speech),
        controls=len(quiet),false=sum(r['result']=='FALSE WORDS' for r in quiet),
        extra_words=sum(r['inserted'] for r in quiet),errors=wrong,
        wer=round(wrong*100/n,2) if n else None,
        wer_with_missing=round((wrong+lost)*100/(n+lost),2) if n+lost else None,
        p95_ms=elapsed[math.ceil(.95*len(elapsed))-1] if elapsed else None,
        total_words=n,peak_mib=max((r['peak_mib'] for r in done if 'peak_mib' in r),default=None))
    if groups:
        keep=('planned','completed','rejected','speech','controls','false','errors','total_words','wer')
        for key in ('condition','speaker'):
            names=list(dict.fromkeys(r[key] for r in rows if r.get(key)))
            result['by_'+key]={name:{k:v for k,v in summary([r for r in rows if r.get(key)==name],False).items() if k in keep} for name in names}
    return result
def digest(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for block in iter(lambda:f.read(1048576),b''):h.update(block)
    return h.hexdigest()
def plan(folder):
    """Rows of id, words, speaker and condition. The older plan, a list of [id, words], still works."""
    data=json.loads((folder/'plan.json').read_text('utf8'))
    if type(data)==dict:
        if data.get('schema')!='kinescope.plan.v2' or type(data.get('clips'))!=list:raise ValueError('Unknown plan')
        data=data['clips']
    elif type(data)==list:data=[dict(id=x[0],says=x[1]) if isinstance(x,list) and len(x)==2 else None for x in data]
    else:raise ValueError('Unknown plan')
    if not 2<=len(data)<=200:raise ValueError('Need 2–200 rows')
    rows=[];ids=set();types=set()
    for x in data:
        if not isinstance(x,dict):raise ValueError('Bad row')
        k,says=x.get('id'),x.get('says','')
        if not isinstance(k,str) or not re.fullmatch('[SNR][0-9]{2,3}',k) or k in ids:raise ValueError('Bad ID')
        if k[0]=='R':
            if x.get('made_from') not in ids or x['made_from'][0]=='R' or set(x)-{'id','made_from'}:raise ValueError('Bad refusal check')
            rows.append(dict(id=k,says='',made_from=x['made_from']));ids.add(k);continue
        if not isinstance(says,str) or (k[0]=='N' and says!='') or (k[0]=='S' and (not words(says) or not says.isascii())):raise ValueError('Bad reference')
        for field in ('speaker','condition'):
            if field in x and (not isinstance(x[field],str) or not re.fullmatch('[a-z0-9][a-z0-9 -]{0,29}',x[field])):raise ValueError('Bad '+field)
        if set(x)-{'id','says','speaker','condition','do'}:raise ValueError('Unknown field')
        ids.add(k);types.add(k[0]);rows.append({f:x[f] for f in ('id','speaker','condition') if f in x}|{'says':says})
    if types!={'S','N'}:raise ValueError('Include speech and silence')
    return rows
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
def prepare(src,out):
    """Convert a clip the way the test needs it, or say why it cannot be used."""
    import av
    try:return adapter.convert(src,out)
    except adapter.TimingError as e:raise Rejected('Timing • '+str(e)) from e
    except av.FFmpegError as e:raise Rejected('The file could not be read as video') from e
    except ValueError as e:raise Rejected('Unsuitable picture size') from e
def read_lips(engine,path):
    try:return engine(path)
    except Exception as e:
        # These are the face step's own messages for a clip it cannot use.
        if 'Cannot detect any frames' in str(e):raise Rejected('No face found') from e
        if 'too much bias' in str(e) or 'cannot crop' in str(e):raise Rejected('The mouth could not be followed') from e
        raise
def trial(row,f,ref,engine,work):
    import cv2
    with tempfile.TemporaryDirectory(dir=work) as tmp:
        p=Path(tmp);src=p/('clip'+f.suffix.lower());out=p/'silent.mp4'
        with f.open('rb') as fp:data=fp.read(100*1024**2+1)
        if len(data)>100*1024**2 or hashlib.sha256(data).hexdigest()!=row['sha256']:raise ValueError('Changed input')
        src.write_bytes(data)
        start=time.perf_counter();n=prepare(src,out)
        cap=cv2.VideoCapture(str(out))
        try:
            if not cap.isOpened() or abs(cap.get(cv2.CAP_PROP_FPS)-25)>.001:raise ValueError('Bad conversion')
            for _ in range(n):
                if not cap.read()[0]:raise ValueError('Incomplete conversion')
            if cap.read()[0]:raise ValueError('Extra frames')
        finally:cap.release()
        row.update(frames=n,timing='continuous-pts-v1',prep_ms=round((time.perf_counter()-start)*1000,2))
        if engine is None:row['result']='READY';return
        text,info=read_lips(engine,out)
        row.update(score(ref,text),**info)
        # Lets a repeat tell whether the same words came back, without keeping the words.
        row['answer_sha256']=hashlib.sha256((row['sha256']+'\n'+' '.join(words(text))).encode()).hexdigest()
        if 'ms' in info:row['rtf']=round(info['ms']/(40*n),3)
def break_timing(src,out):
    """Copy a clip and leave out its middle third, as a paused or damaged recording would."""
    import av
    with av.open(str(src)) as source,av.open(str(out),'w') as output:
        video=source.streams.video[0];rate=video.average_rate
        # The same limits the test itself sets, checked before any picture is copied.
        if not rate or not 5<=rate<=120 or not (64<=video.width<=3840 and 64<=video.height<=3840):raise ValueError('Unsuitable source')
        # Count first, then copy one frame at a time, so a long or large clip never sits in memory.
        total=0
        for _ in source.decode(video):
            total+=1
            if total/rate>12.01:raise ValueError('Source exceeds 12 seconds')
        if total<3:raise ValueError('Source too short')
        source.seek(0)
        stream=output.add_stream('mpeg4',rate=rate)
        stream.height,stream.width=video.height,video.width;stream.pix_fmt='yuv420p'
        for i,f in enumerate(source.decode(video)):
            if total//3<=i<2*total//3:continue
            frame=f.reformat(format='yuv420p');frame.pts=i;frame.time_base=1/rate
            output.mux(stream.encode(frame))
        output.mux(stream.encode())
def refusal(row,source,work):
    """A clip with broken timing must be refused before the model sees it."""
    with tempfile.TemporaryDirectory(dir=work) as tmp:
        broken=Path(tmp)/'broken.mp4'
        try:break_timing(source,broken)
        except Exception:row.update(result='NOT CHECKED',failure='The clip it is made from could not be used');return
        try:prepare(broken,Path(tmp)/'silent.mp4')
        except Rejected as e:
            if isinstance(e.__cause__,adapter.TimingError):row['result']='REFUSED AS EXPECTED';return
        row.update(result='NOT REFUSED',failure='A clip with broken timing was accepted')
def compare(report,old):
    """Did a repeat of the same test give the same answers?"""
    if type(old)!=dict or old.get('schema')!=SCHEMA or type(old.get('rows'))!=list:raise ValueError('Choose a receipt.json from this version of the test')
    pick=lambda r,keys:{x['id']:[x.get(k) for k in keys] for x in r['rows']}
    different=[name for name,same in [('plan',report['plan_sha256']==old.get('plan_sha256')),
        ('mode',report['mode']==old.get('mode')),('model files',report.get('asset_sha256')==old.get('asset_sha256')),
        ('device',(report['device'],report.get('torch'),report.get('gpu'))==(old.get('device'),old.get('torch'),old.get('gpu'))),
        ('test software',report['tool_sha256']==old.get('tool_sha256'))] if not same]
    now,then=pick(report,['sha256']),pick(old,['sha256'])
    if now!=then:different.append('recordings')
    keys=['result','sub','deleted','inserted','failure','answer_sha256'];now,then=pick(report,keys),pick(old,keys)
    changed=sorted(k for k in now.keys()|then.keys() if now.get(k)!=then.get(k))
    return dict(earlier_utc=old.get('utc'),inputs_that_differ=different,clips_with_other_results=changed,repeated=not different and not changed)
def save(out,report):
    report['summary']=summary(report['rows'])
    raw=json.dumps(report,indent=2,allow_nan=False)
    for name,data in [('receipt.json',raw),('Review.html',(BASE/'Report.template').read_text('utf8').replace('/*RECEIPT*/',raw.replace('<',r'\u003c')))]:
        temp=out/(name+'.tmp');temp.write_text(data,'utf8');temp.replace(out/name)
def run(args):
    demo=args.demo;generated=getattr(args,'generated',False);check=getattr(args,'check_clips',False)
    mode='SIMULATED' if demo else 'GENERATED CHECK' if generated else 'CLIP CHECK' if check else 'MEASURED RUN' if args.run else 'PREFLIGHT'
    against=getattr(args,'against',None)
    earlier=json.loads(against.read_text('utf8')) if against else None
    if earlier is not None:compare(dict(earlier),earlier) # Refuse an unusable receipt before the work starts.
    # Absolute, because loading the model changes the working folder.
    out=Path(tempfile.mkdtemp(prefix='Review-',dir=(getattr(args,'reports',None) or args.trials.resolve().parent).resolve()))
    args.output_dir=out
    if not generated:return execute(args,args.trials.resolve(),out,mode,earlier)
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)/'Trials';module('Generated').create(folder)
        return execute(args,folder,out,mode,earlier)
def execute(args,folder,out,mode,earlier):
    demo,generated,check=mode=='SIMULATED',mode=='GENERATED CHECK',mode=='CLIP CHECK'
    data=[dict(id=k,says=s) for k,s in DEMO] if demo else plan(folder)
    rows=[dict(id=x['id'],result='PENDING',kind='Refusal check' if 'made_from' in x else 'Speech' if x['says'] else 'Silence',
        **{f:x[f] for f in ('speaker','condition','made_from') if f in x},**({'expected':len(words(x['says']))} if x['says'] else {})) for x in data]
    report=dict(schema=SCHEMA,mode=mode,release='HOLD',utc=datetime.now(timezone.utc).isoformat(),rows=rows,device=args.device if args.run or mode=='PREFLIGHT' else 'none',
        plan_sha256=hashlib.sha256(json.dumps(data).encode()).hexdigest(),
        tool_sha256={n:digest(BASE/n) for n in ('Qualify.py','VisualSpeech.py','Generated.py')},checks={})
    print('Results:',out,flush=True)
    if demo:
        for x,row in zip(data,rows):
            h={'S02':'The last train arrives at noon','S04':'Can we meet Friday','S07':'','N03':'hello'}.get(x['id'],x['says'])
            row.update(score(x['says'],h))
        save(out,report);return 0
    reads=args.run or generated or check
    files={x['id']:None if 'made_from' in x else choose(folder,x['id']) for x in data}
    for row in rows:
        f=files[row['id']]
        if row['kind']=='Refusal check':
            if not reads:row['result']='MADE DURING THE RUN'
        elif not f:row['result']='CHECK FILE'
        elif reads:row['sha256']=digest(f)
        else:row['result']='PRESENT'
    if reads:
        counts=Counter(r.get('sha256') for r in rows)
        for row in rows:
            if 'sha256' in row and counts[row['sha256']]>1:row['result']='DUPLICATE'
    checks=report['checks']
    for mod in ['cv2','av'] if generated or check else ['cv2','torch','torchvision','torchaudio','mediapipe','av']:
        checks[mod]=importlib.util.find_spec(mod) is not None
    if not generated and not check:
        root=args.chaplin.resolve()
        try:assets(root);checks['Chaplin assets']=True
        except Exception:checks['Chaplin assets']=False
        if args.device=='cuda:0':
            try:
                import torch
                checks['RTX 5080 visible']=bool(torch.cuda.is_available() and re.search(r'\bRTX 5080\b',torch.cuda.get_device_name(0),re.I))
            except Exception:checks['RTX 5080 visible']=False
    save(out,report)
    if not reads:return 0 if all(checks.values()) and all(r['result']!='CHECK FILE' for r in rows) else 2
    # A clip check reports what is there. A scored run needs the whole plan, so clips cannot be dropped after seeing results.
    if not all(checks.values()) or (not check and any(r['result']!='PENDING' for r in rows)):
        report['mode']='BLOCKED';save(out,report);return 2
    previous=Path.cwd()
    try:
        try:engine=None if check else module('Generated').ScriptedEngine(report) if generated else Engine(root,args.device,report)
        except Exception as e:
            report.update(mode='BLOCKED',failure='Engine initialization • '+type(e).__name__);save(out,report);return 2
        for x,row in zip(data,rows):
            if row['result']!='PENDING':continue
            try:
                if 'made_from' in x:
                    source=files[x['made_from']]
                    if source:refusal(row,source,out)
                    else:row['result']='NOT CHECKED'
                else:trial(row,files[x['id']],x['says'],engine,out)
            except Rejected as e:row.update(result='REJECTED',failure=str(e))
            except Exception as e:row['result']='ERROR';row['failure']=type(e).__name__
            print(row['id'],row['result'],row.get('failure',''),flush=True);save(out,report)
    finally:os.chdir(previous)
    if earlier is not None:report['repeat']=compare(report,earlier);save(out,report)
    s=report['summary']
    if check:print(f"{sum(r['result']=='READY' for r in rows)} of {s['planned']} clips can be used.",flush=True)
    else:
        print(f"Word error rate: {'not measured' if s['wer'] is None else str(s['wer'])+'%'} over {s['total_words']} words ({'not measured' if s['wer_with_missing'] is None else str(s['wer_with_missing'])+'%'} if unscored speech counts as missed)")
        print(f"False words in silence: {s['false']} of {s['controls']} silent clips, {s['extra_words']} words")
        print(f"Refused clips: {s['rejected']} of {s['planned']}",flush=True)
        if earlier is not None:print('Repeat gave the same results.' if report['repeat']['repeated'] else 'Repeat differs: '+json.dumps(report['repeat']),flush=True)
    good={'REJECTED','READY','REFUSED AS EXPECTED'}
    complete=all('errors' in r or r['result'] in good for r in rows)
    if check:complete=all(r['result'] in {'READY','REFUSED AS EXPECTED'} for r in rows)
    return 0 if complete and (earlier is None or report['repeat']['repeated']) else 2
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    opt=parser.add_mutually_exclusive_group()
    opt.add_argument('--demo',action='store_true',help='Fictional scores, no video')
    opt.add_argument('--generated',action='store_true',help='Whole test on drawn clips with a scripted stand-in for the model')
    opt.add_argument('--check-clips',action='store_true',help='Check that your recordings can be used. Needs no speech model')
    opt.add_argument('--run',action='store_true',help='Score your recordings with the prepared speech model')
    parser.add_argument('--trials',type=Path,default=BASE/'Trials')
    parser.add_argument('--chaplin',type=Path,default=BASE/'chaplin')
    parser.add_argument('--consent',action='store_true',help='Every person in the clips agreed to this test')
    parser.add_argument('--reports',type=Path,help='Folder for results. Default: beside the trials folder')
    parser.add_argument('--against',type=Path,help='An earlier receipt.json that this run should repeat')
    parser.add_argument('--device',choices=['cuda:0','cpu'],default='cuda:0')
    parser.add_argument('--open',action='store_true',help='Open the finished local report')
    a=parser.parse_args()
    if (a.run or a.check_clips) and not a.consent:parser.error('Real clips require --consent')
    status=run(a)
    if a.open:
        import webbrowser
        webbrowser.open((a.output_dir/'Review.html').as_uri())
    sys.exit(status)
