"""Optional loopback-only question router. No files are received."""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from http.client import HTTPConnection
from pathlib import Path
import json,webbrowser,shutil,threading

PAGE=Path(__file__).with_name('Kinescope-2.html')
MODEL='qwen3:8b'
CHOICES=['lips','body','quality','overlap','dvr','summary','frame','repeat','unknown']
LOCK=threading.Lock()

def call(path, payload=None):
    client=HTTPConnection('127.0.0.1',11434,timeout=24)
    try:
        client.request('GET' if payload is None else 'POST',path,
                       None if payload is None else json.dumps(payload),{'Content-Type':'application/json'})
        resp=client.getresponse()
        if resp.status!=200: raise ValueError()
        return json.loads(resp.read(262145))
    finally:
        client.close()

def route(q):
    if not isinstance(q,str) or not 1<=len(q.strip())<=240: raise ValueError()
    if MODEL not in [m.get('name') for m in call('/api/tags')['models']]: raise ValueError()
    schema={'type':'object','properties':{'intent':{'type':'string','enum':CHOICES}},'required':['intent'],'additionalProperties':False}
    res=call('/api/chat',{'model':MODEL,'stream':False,'think':False,'format':schema,
        'options':{'temperature':0,'num_predict':48,'num_ctx':2048},
        'messages':[{'role':'system','content':'Classify a question. lips=mouth or words, body=hands or head tilt, quality=coverage, overlap=simultaneous movements, dvr=recording detections, summary=overview, frame=playhead, repeat=same question, unknown=anything else including identity, intent or emotions. Return only the intent object.'},{'role':'user','content':q}]})
    obj=json.loads(res['message']['content'])
    if not res.get('done') or set(obj)!={'intent'} or obj['intent'] not in CHOICES: raise ValueError()
    return obj

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def setup(self):
        super().setup()
        self.connection.settimeout(8)
    def reply(self,status,obj):
        raw=json.dumps(obj).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)
    def local(self):
        return self.headers.get('Host')=='127.0.0.1:'+str(self.server.server_port)
    def do_GET(self):
        if not self.local() or self.path!='/': return self.reply(404,{})
        self.send_response(200)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Content-Length',str(PAGE.stat().st_size))
        self.end_headers()
        with PAGE.open('rb') as f: shutil.copyfileobj(f,self.wfile)
    def do_POST(self):
        if not (self.local() and self.path=='/intent' and self.headers.get('Origin')=='http://'+self.headers['Host']
                and self.headers.get('Content-Type')=='application/json' and self.headers.get('X-Kinescope')=='v2'):
            return self.reply(403,{})
        try:
            n=int(self.headers.get('Content-Length','0'))
            if n<1 or n>2048: return self.reply(413,{})
            obj=json.loads(self.rfile.read(n))
            if set(obj)!={'question'}: return self.reply(400,{})
            if not LOCK.acquire(False): return self.reply(429,{})
            try: result=route(obj['question'])
            finally: LOCK.release()
        except Exception: return self.reply(503,{})
        self.reply(200,result)

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        url='http://127.0.0.1:'+str(server.server_port)+'/'
        print('Kinescope •',url,'• Keep open during review. Ctrl+C to stop.',flush=True)
        threading.Timer(.35,webbrowser.open,args=[url]).start()
        try: server.serve_forever()
        except KeyboardInterrupt: pass
