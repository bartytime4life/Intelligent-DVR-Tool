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
                        with self.assertRaises(lab.adapter.TimingError):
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
        x=lab.summary([lab.score('a b c','a b c'),lab.score('a',''),lab.score('','anything'),{'result':'ERROR'}])
        self.assertEqual((x['wer'],x['false'],x['missed']),(25,1,1))
    def test_empty(self):
        self.assertIsNone(lab.summary([{'result':'ERROR'}])['wer'])
    def test_p95(self):
        self.assertEqual(lab.summary([dict(lab.score('',''),ms=i) for i in range(1,21)])['p95_ms'],19)
    def test_invalid_plan(self):
        with tempfile.TemporaryDirectory() as d:
            for rows in [[['S01','a'],['N01','word']],[['S01','a'],['S01','b'],['N01','']],[['../bad','a'],['N01','']]]:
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
if __name__=='__main__':unittest.main(verbosity=2)
