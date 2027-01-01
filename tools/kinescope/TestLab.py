import importlib.util,unittest,tempfile,json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('lab',Path(__file__).with_name('Qualify.py'))
lab=importlib.util.module_from_spec(spec);spec.loader.exec_module(lab)
class Tests(unittest.TestCase):
    def test_missing_duplicate_and_discontinuous_time(self):
        check=lab.adapter.check_time
        for t in [None,0,-.04,.08,1.04]:
            with self.assertRaises(lab.adapter.TimingError):
                check(1,t,0,25)
        with self.assertRaises(lab.adapter.TimingError):
            check(50,2.01,1.97,25)

    def test_rounding_for_fractional_rate(self):
        from fractions import Fraction
        previous=None
        for index in range(300):
            t=Fraction(round(index*1001/30),1000)
            lab.adapter.check_time(index,t,previous,Fraction(30000,1001))
            previous=t

    @unittest.skipUnless(all(importlib.util.find_spec(k) for k in ('av','cv2','numpy')),
                         'Requires the optional video runtime')
    def test_real_timeline_before_inference(self):
        import av,numpy as np
        from fractions import Fraction
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            for gap in (False,True):
                path=root/('gap.mp4' if gap else 'steady.mp4')
                with av.open(str(path),'w') as output:
                    stream=output.add_stream('mpeg4',rate=25)
                    stream.width,stream.height,stream.pix_fmt=160,120,'yuv420p'
                    for i in range(50):
                        if gap and 10<=i<35:continue
                        image=av.VideoFrame.from_ndarray(np.full((120,160,3),i,dtype=np.uint8),format='rgb24')
                        image.pts=i
                        image.time_base=Fraction(1,25)
                        for packet in stream.encode(image):output.mux(packet)
                    for packet in stream.encode():output.mux(packet)
                with patch.object(lab.adapter,'infer',return_value='sample') as infer:
                    if gap:
                        with self.assertRaises(lab.adapter.TimingError):
                            lab.adapter.run(path,root)
                        infer.assert_not_called()
                        engine=unittest.mock.Mock()
                        row={'sha256':lab.digest(path)}
                        with self.assertRaisesRegex(lab.Rejected,'Timing'):
                            lab.trial(row,path,'',engine,root)
                        engine.assert_not_called()
                        self.assertNotIn('errors',row)
                    else:
                        candidate=lab.adapter.run(path,root)
                        self.assertEqual(candidate['frames'],50)
                        self.assertEqual(candidate['timing'],'continuous-pts-v1')
                        infer.assert_called_once()

    def test_edits(self):
        self.assertEqual(lab.edit('a b c'.split(),'a x c'.split()),(1,1,0,0))
        self.assertEqual(lab.edit(['a'],['b','a']),(1,0,0,1))
    def test_normalization(self):
        self.assertEqual(lab.score("It's BLUE!",'its blue')['result'],'EXACT')
    def test_blank(self):
        self.assertEqual(lab.score('blue light','')['deleted'],2)
    def test_quiet(self):
        self.assertEqual(lab.score('','')['result'],'QUIET')
    def test_false(self):
        self.assertEqual(lab.score('','a big dog')['inserted'],3)
    def test_no_false_success(self):
        for bad in [None, ['a'],'!!!','x'*601]:
            with self.assertRaises(ValueError):lab.score('',bad)
    def test_over_100(self):
        self.assertEqual(lab.summary([lab.score('a','a b c')])['wer'],200)
    def test_weighted(self):
        x=lab.summary([lab.score('a b c','a b c'),lab.score('a',''),lab.score('','anything'),{'result':'ERROR','expected':4}])
        self.assertEqual((x['wer'],x['wer_with_missing'],x['false'],x['missed'],x['rejected']),(25,62.5,1,1,0))
    def test_empty(self):
        self.assertIsNone(lab.summary([{'result':'ERROR'}])['wer'])
    def test_p95(self):
        self.assertEqual(lab.summary([dict(lab.score('',''),ms=i) for i in range(1,21)])['p95_ms'],19)
    def test_invalid_plan(self):
        with tempfile.TemporaryDirectory() as d:
            for rows in [[['S01','a'],['N01','word']],[['S01','a'],['S01','b'],['N01','']],[['../bad','a'],['N01','']],{'schema':'other','clips':[]},
                {'schema':'kinescope.plan.v2','clips':[{'id':'S01','says':'a'},{'id':'N01'},{'id':'R01','made_from':'S09'}]},
                {'schema':'kinescope.plan.v2','clips':[{'id':'S01','says':'a','speaker':'Jo <b>'},{'id':'N01'}]}]:
                (Path(d)/'plan.json').write_text(json.dumps(rows))
                with self.assertRaises(ValueError):lab.plan(Path(d))
    def test_duplicate_bytes(self):
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d)/'Trials';folder.mkdir()
            (folder/'plan.json').write_text('[["S01","blue"],["N01",""]]')
            for k in ('S01','N01'):(folder/(k+'.mp4')).write_bytes(b'test')
            args=SimpleNamespace(run=True,trials=folder,chaplin=folder,device='cpu',demo=False)
            with patch.object(lab,'Engine') as e:
                self.assertEqual(lab.run(args),2);e.assert_not_called()
            result=json.loads((args.output_dir/'receipt.json').read_text())
            self.assertEqual([r['result'] for r in result['rows']],['DUPLICATE']*2)
            self.assertEqual(result['mode'],'BLOCKED')
    def test_ambiguous_file(self):
        with tempfile.TemporaryDirectory() as d:
            for suffix in ['webm','mp4']:(Path(d)/('N01.'+suffix)).write_bytes(b'x')
            self.assertIsNone(lab.choose(Path(d),'N01'))
    def test_simulated(self):
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/'Trials';f.mkdir();(f/'plan.json').write_bytes((lab.BASE/'Trials/plan.json').read_bytes())
            args=SimpleNamespace(run=False,trials=f,chaplin=f,device='cpu',demo=True)
            self.assertEqual(lab.run(args),0)
            report=json.loads((args.output_dir/'receipt.json').read_text())
            self.assertEqual((report['mode'],report['device'],report['release']),('SIMULATED','none','HOLD'))
            self.assertEqual(report['summary']['total_words'],43)
            self.assertNotIn('blue folder',json.dumps(report))
    def test_older_plan_still_reads(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d)/'plan.json').write_text('[["S01","blue light"],["N01",""]]')
            self.assertEqual(lab.plan(Path(d)),[{'id':'S01','says':'blue light'},{'id':'N01','says':''}])
    def test_supplied_plan_matches_the_guide(self):
        rows=lab.plan(lab.BASE/'Trials');page=lab.BASE.parent.parent/'docs/lip-reading-test.md'
        if not page.is_file():self.skipTest('The guide is not in a copied folder')
        guide=page.read_text('utf8')
        for row in rows:
            if 'made_from' not in row:self.assertIn('| '+row['id']+' |',guide)
            if row['says']:self.assertIn('| '+row['id']+' | '+row['says']+' |',guide)
        self.assertEqual(len([r for r in rows if r['says']]),28)
    def test_face_step_messages_are_refusals(self):
        def fail(error):
            def engine(path):raise error
            return engine
        for text in ('Cannot detect any frames in the video','too much bias in height','cannot crop a patch from x.'):
            with self.assertRaises(lab.Rejected):lab.read_lips(fail(AssertionError(text)),'x')
        with self.assertRaises(RuntimeError):lab.read_lips(fail(RuntimeError('out of memory')),'x')

video=unittest.skipUnless(all(importlib.util.find_spec(k) for k in ('av','cv2','numpy')),'Requires the optional video runtime')
@video
class Generated(unittest.TestCase):
    def go(self,d,**options):
        args=SimpleNamespace(**dict(dict(run=False,demo=False,generated=True,check_clips=False,trials=Path(d)/'Trials',chaplin=Path(d),device='cpu',reports=Path(d),against=None),**options))
        status=lab.run(args)
        return status,json.loads((args.output_dir/'receipt.json').read_text('utf8')),args.output_dir
    def test_whole_run_reports_the_planned_mistakes(self):
        with tempfile.TemporaryDirectory() as d:
            status,report,out=self.go(d)
            expected={k:result for k,*_,result in lab.module('Generated').CASES}|{'R01':'REFUSED AS EXPECTED'}
            self.assertEqual({r['id']:r['result'] for r in report['rows']},expected)
            s=report['summary']
            self.assertEqual((status,report['mode'],report['release'],report['device']),(0,'GENERATED CHECK','HOLD','none'))
            # 1 replaced, 1 missing, 1 added and 6 missing in 27 words; 10 more words were in refused clips.
            self.assertEqual((s['errors'],s['total_words'],s['wer'],s['wer_with_missing']),(9,27,33.33,51.35))
            self.assertEqual((s['controls'],s['false'],s['extra_words']),(3,1,2))
            self.assertEqual((s['planned'],s['rejected'],s['reasons']),(10,2,{'No face found':1,'Unsuitable picture size':1}))
            self.assertEqual(s['by_condition']['chewing']['false'],1)
            self.assertEqual(s['by_condition']['covered'],{'planned':2,'completed':1,'rejected':1,'speech':1,'controls':0,'false':0,'errors':6,'total_words':6,'wer':100.0})
            page=(out/'Review.html').read_text('utf8')
            for secret in ('blue folder','hello there'):
                self.assertNotIn(secret,json.dumps(report));self.assertNotIn(secret,page)
            self.assertEqual({p.name for p in out.iterdir()},{'receipt.json','Review.html'}) # No clip is left behind.
    def test_a_repeat_is_compared(self):
        with tempfile.TemporaryDirectory() as d:
            _,first,out=self.go(d);receipt=out/'receipt.json'
            status,again,_=self.go(d,against=receipt)
            self.assertEqual((status,again['repeat']['repeated'],again['repeat']['clips_with_other_results']),(0,True,[]))
            first['rows'][0]['result']='BLANK';first['rows'][1]['sha256']='0'*64;receipt.write_text(json.dumps(first),'utf8')
            status,again,_=self.go(d,against=receipt)
            self.assertEqual(status,2)
            self.assertEqual((again['repeat']['inputs_that_differ'],again['repeat']['clips_with_other_results']),(['recordings'],['S01']))
            receipt.write_text('{"schema":"kinescope.lab.v1"}')
            with self.assertRaises(ValueError):self.go(d,against=receipt)
    def test_all_speech_unscored_is_fully_missed(self):
        rows=[dict(id='S01',kind='Speech',result='REJECTED',failure='No face found',expected=4),dict(id='S02',kind='Speech',result='ERROR',expected=6),
            dict(id='N01',kind='Silence',result='QUIET',words=0,errors=0,inserted=0)]
        s=lab.summary(rows)
        self.assertEqual((s['wer'],s['wer_with_missing'],s['total_words']),(None,100.0,0))
        self.assertIsNone(lab.summary([rows[2]])['wer_with_missing']) # No speech was planned at all.
    def test_other_words_with_the_same_error_counts_are_not_a_repeat(self):
        with tempfile.TemporaryDirectory() as d:
            _,first,out=self.go(d);receipt=out/'receipt.json'
            wrong=next(r for r in first['rows'] if r['result']=='DIFFERENT')
            self.assertRegex(wrong['answer_sha256'],'^[0-9a-f]{64}$')
            # The earlier run said other words for this clip, with the same counts of replaced, missing and added words.
            wrong['answer_sha256']=lab.hashlib.sha256((wrong['sha256']+'\nsome other words').encode()).hexdigest()
            receipt.write_text(json.dumps(first),'utf8')
            status,again,_=self.go(d,against=receipt)
            self.assertEqual((status,again['repeat']['repeated'],again['repeat']['clips_with_other_results']),(2,False,[wrong['id']]))
    def test_a_relative_reports_folder_survives_the_model_changing_folder(self):
        import os
        with tempfile.TemporaryDirectory() as d,tempfile.TemporaryDirectory() as elsewhere:
            class Moves(lab.module('Generated').ScriptedEngine):
                def __init__(self,meta):
                    super().__init__(meta);os.chdir(elsewhere) # As loading the real model does.
            before=Path.cwd();os.chdir(d);os.mkdir('reports')
            # Python 3.10 and 3.11 hand back a relative folder when given one. Newer versions do not, so act as the older ones do.
            real_mkdtemp=lab.tempfile.mkdtemp
            def older(suffix=None,prefix=None,dir=None):
                made=real_mkdtemp(suffix,prefix,dir)
                return made if dir is None or os.path.isabs(dir) else os.path.relpath(made)
            try:
                with patch.object(lab.tempfile,'mkdtemp',older),patch.object(lab,'module',side_effect=lambda name,real=lab.module:SimpleNamespace(create=real(name).create,ScriptedEngine=Moves,CASES=real(name).CASES)):
                    args=SimpleNamespace(run=False,demo=False,generated=True,check_clips=False,trials=Path('Trials'),chaplin=Path('.'),device='cpu',reports=Path('reports'),against=None)
                    status=lab.run(args)
            finally:os.chdir(before)
            self.assertTrue(args.output_dir.is_absolute())
            report=json.loads((args.output_dir/'receipt.json').read_text('utf8'))
            self.assertEqual((status,report['mode'],report['summary']['completed']>0),(0,'GENERATED CHECK',True))
    def test_the_refusal_check_copies_one_frame_at_a_time(self):
        import av
        with tempfile.TemporaryDirectory() as d:
            clips=lab.module('Generated');src=Path(d)/'S01.mp4';clips.write(src,1,seconds=3);out=Path(d)/'broken.mp4'
            held=[];real=av.VideoFrame.to_ndarray
            with patch.object(av.VideoFrame,'to_ndarray',lambda self,*a,**k:held.append(1) or real(self,*a,**k)):lab.break_timing(src,out)
            self.assertEqual(held,[]) # No decoded picture is turned into an array and kept.
            with av.open(str(src)) as a,av.open(str(out)) as b:
                whole=sum(1 for _ in a.decode(video=0));kept=sum(1 for _ in b.decode(video=0))
            self.assertEqual(kept,whole-(2*whole//3-whole//3))
            # A source over the test's own limits is turned away before anything is copied.
            long=Path(d)/'long.mp4';clips.write(long,1,seconds=13)
            with self.assertRaises(ValueError):lab.break_timing(long,Path(d)/'never.mp4')
            row={}
            lab.refusal(row,long,Path(d))
            self.assertEqual(row,{'result':'NOT CHECKED','failure':'The clip it is made from could not be used'})
    def test_clip_check_needs_no_model(self):
        with tempfile.TemporaryDirectory() as d:
            clips=lab.module('Generated');clips.create(Path(d)/'Trials');(Path(d)/'Trials/S02.mp4').write_bytes(b'not a video');(Path(d)/'Trials/N03.mp4').unlink()
            status,report,_=self.go(d,generated=False,check_clips=True)
            results={r['id']:(r['result'],r.get('failure')) for r in report['rows']}
            self.assertEqual((status,report['mode'],results['S01'],results['N03']),(2,'CLIP CHECK',('READY',None),('CHECK FILE',None)))
            self.assertEqual(results['S02'],('REJECTED','The file could not be read as video'))
            self.assertIsNone(report['summary']['wer'])
    def test_an_accepted_broken_clip_fails_the_run(self):
        with tempfile.TemporaryDirectory() as d,patch.object(lab.adapter,'check_time'):
            status,report,_=self.go(d)
            self.assertEqual((status,report['rows'][-1]['result']),(2,'NOT REFUSED'))
if __name__=='__main__':unittest.main(verbosity=2)
