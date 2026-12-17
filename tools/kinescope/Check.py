"""Offline smoke tests. No network, camera, weights or GPU required."""
from pathlib import Path
import importlib.util,unittest,json
from unittest.mock import patch
def sibling(name):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(name+'.py'))
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
app=sibling('Start')
vsr=sibling('VisualSpeech')
class Check(unittest.TestCase):
    def test_page(self):
        self.assertTrue(app.PAGE.is_file())
        self.assertGreater(app.PAGE.stat().st_size,40000000)
    def test_router(self):
        for kind in app.CHOICES:
            with patch.object(app,'call',side_effect=[{'models':[{'name':'qwen3:8b'}]},{'message':{'content':json.dumps({'intent':kind})},'done':True}]):
                self.assertEqual(app.route('What happened?'),{'intent':kind})
    def test_no_model(self):
        with patch.object(app,'call',return_value={'models':[]}) as call:
            with self.assertRaises(ValueError):app.route('hello')
            self.assertEqual(call.call_count,1)
    def test_invalid_answer(self):
        for bad in [{'intent':'other'},{'intent':'quality','extra':'invention'}]:
            with patch.object(app,'call',side_effect=[{'models':[{'name':'qwen3:8b'}]},{'message':{'content':json.dumps(bad)},'done':True}]):
                with self.assertRaises(ValueError):app.route('hello')
    def test_question_limit(self):
        for q in [None,'',' ','x'*241]:
            with self.assertRaises(ValueError):app.route(q)
    def test_clip_type(self):
        with self.assertRaises(ValueError):vsr.run(Path(__file__),Path('.'))
if __name__=='__main__':unittest.main(verbosity=2)
