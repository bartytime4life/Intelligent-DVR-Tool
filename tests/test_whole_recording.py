"""Whole recordings in parts: planning, cutting, resuming and the service routes. Generated pictures only;
these are software checks and say nothing about accuracy on real footage."""
from fractions import Fraction
import http.client
import importlib.util
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
import time
import unittest

from edge import whole_recording as whole
from edge.failures import Failure

AVAILABLE = all(importlib.util.find_spec(x) for x in ('cv2', 'numpy', 'onnx', 'av'))
SMALL = {'part_frames': 400, 'part_file_frames': 600}


def rows(count, every, leading=0):
    """Packets in file order: a keyframe every `every` pictures. With `leading`, that many pictures
    after each later keyframe are shown before it (an open group), so the keyframe is no clean cut."""
    out = []
    for group in range(0, count, every):
        size = min(every, count - group)
        shown = list(range(group, group + size))
        if leading and group:
            shown = [group + leading] + [group + i for i in range(leading)] + shown[leading + 1:]
        out += [(pts, i == 0, 100, 1) for i, pts in enumerate(shown)]
    return out


class PlanTest(unittest.TestCase):
    def test_a_finished_part_still_owed_its_movement_counts_as_left_out(self):
        """A run cancelled or interrupted while measuring leaves a finished part with no movement answer at all."""
        done = lambda **more: {'state': 'completed', **more}
        manifest = {'movement': {'budget_seconds': 60, 'used_seconds': 5}, 'parts': [
            done(movement={'state': 'completed'}), done(), done(movement={'state': 'skipped', 'reason': 'budget'}),
            done(movement={'state': 'skipped', 'reason': 'no-people'}), {'state': 'planned'}]}
        self.assertEqual(whole.movement_counts(manifest), {'movement_measured': 1, 'movement_left_out': 2})
        # A part where nobody could be followed is not owed anything: asking again would change nothing.
        brief = {'movement': {}, 'parts': [done(movement={'state': 'skipped', 'reason': 'too-brief'})]}
        self.assertEqual(whole.movement_counts({**brief, 'movement': {'budget_seconds': 60}}), {'movement_measured': 0, 'movement_left_out': 0})
        # A run that never asked for movement owes none.
        self.assertEqual(whole.movement_counts({'parts': [done(), done()]}), {'movement_measured': 0, 'movement_left_out': 0})

    def test_a_person_seen_once_is_too_brief_to_follow_not_absent(self):
        box = lambda label, track: {'label': label, 'track': track, 'box': [0, 0, .1, .1]}
        trace = lambda *frames: {'frames': [{'detections': list(f)} for f in frames]}
        self.assertEqual(whole.nothing_to_measure(trace([box('person', 1)], [])), 'too-brief')
        self.assertEqual(whole.nothing_to_measure(trace([box('car', 1)], [box('car', 1)])), 'no-people')
        self.assertIsNone(whole.nothing_to_measure(trace([box('person', 1)], [box('person', 1)])))

    def test_cut_points_are_keyframes_that_nothing_is_shown_across(self):
        self.assertEqual(whole.cut_points(rows(90, 30)), [0, 30, 60])
        # Pictures that follow a keyframe in the file but are shown before it would be lost by a cut there.
        self.assertEqual(whole.cut_points(rows(90, 30, leading=2)), [0])
        # Reordered pictures inside a group do not matter.
        reordered = [(0, True, 1, 1), (3, False, 1, 1), (1, False, 1, 1), (2, False, 1, 1), (4, True, 1, 1), (5, False, 1, 1)]
        self.assertEqual(whole.cut_points(reordered), [0, 4])

    def test_replay_before_a_part_covers_the_longest_rule_within_bounds(self):
        self.assertEqual(whole.lead_wanted([]), 2)
        self.assertEqual(whole.lead_wanted([{'dwell': 5, 'max_gap': 3}, {'dwell': 1}]), 9)
        self.assertEqual(whole.lead_wanted([{'dwell': 600}]), 30)


@unittest.skipUnless(AVAILABLE, 'needs the optional edge requirements')
class RecordingTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import long_recording
        from local_analysis_fixture import build
        cls.temp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.root = build(Path(cls.temp.name) / 'fixture', people=1)
        cls.video = long_recording.write(cls.root / 'recordings' / 'yard.mp4', 4)  # 1,440 pictures, keyframe every 30.
        # Movement reads every picture of every part, so the tests that measure it use a shorter recording: 540 pictures, two parts.
        long_recording.write(cls.root / 'recordings' / 'brief.mp4', 1.5)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def setUp(self):
        self.services = []
        self.state = Path(tempfile.mkdtemp(dir=self.temp.name))

    def tearDown(self):
        for service in self.services:
            service.close()

    def service(self, limits=SMALL, **kwargs):
        from edge.local_service import Jobs, load_catalog
        jobs = Jobs(self.root / 'recordings', load_catalog(self.root / 'config.json'), whole_dir=self.state, **kwargs)
        jobs.whole.limits.update(limits)
        self.services.append(jobs)
        return jobs

    def request(self, jobs, name='yard.mp4'):
        listed = {row['name']: row['id'] for row in jobs.available()['whole']['recordings']}
        return {'recording': listed[name], 'model': 'two-figures', 'rules': 'presence'}

    def finish(self, jobs, seconds=120):
        deadline = time.monotonic() + seconds
        while jobs.whole.running and time.monotonic() < deadline:
            time.sleep(.05)
        self.assertFalse(jobs.whole.running)
        return jobs.whole.snapshot()

    def test_plan_divides_the_recording_at_keyframes_with_a_replay_before_each_later_part(self):
        record = whole.plan(self.video, lead_seconds=4, limits={**whole.LIMITS, **SMALL})
        parent, parts = record['parent'], record['parts']
        self.assertEqual((parent['frames_read'], parent['duration_seconds'], parent['complete']), (1440, 240.0, True))
        self.assertEqual([(p['first_frame'], p['end_frame'], p['lead_frame']) for p in parts],
                         [(0, 390, 0), (390, 780, 360), (780, 1170, 750), (1170, 1440, 1140)])
        self.assertTrue(all(p['state'] == 'planned' and p['end_frame'] - p['lead_frame'] <= 600 for p in parts))
        self.assertEqual([round(p['lead_seconds'], 6) for p in parts], [0, 5, 5, 5])  # The keyframe at or before four seconds earlier.
        self.assertEqual(parts[-1]['end_seconds'], 240.0)
        self.assertEqual(len(parent['sha256']), 64)

    def test_plan_states_what_it_cannot_cut_and_where_the_overall_limit_stops_it(self):
        # No keyframe within one part: that stretch is named, not silently dropped or forced.
        tight = whole.plan(self.video, lead_seconds=2, limits={**whole.LIMITS, 'part_frames': 20, 'part_file_frames': 40, 'parts': 80})
        self.assertEqual({p['state'] for p in tight['parts']}, {'skipped'})
        self.assertEqual({p['reason'] for p in tight['parts']}, {'NO_CUT_POINT'})
        self.assertIn('NO_CUT_POINT', whole.REASONS)
        # Two parts allowed: the plan stops there, and says the end of the recording was not reached.
        short = whole.plan(self.video, lead_seconds=2, limits={**whole.LIMITS, **SMALL, 'parts': 2})
        self.assertEqual(len(short['parts']), 2)
        self.assertFalse(short['parent']['complete'])
        self.assertIsNone(short['parent']['duration_seconds'])
        self.assertEqual(short['parent']['planned_until_seconds'], short['parts'][-1]['end_seconds'])
        with self.assertRaises(Failure) as refused:
            whole.plan(self.video, lead_seconds=2, limits={**whole.LIMITS, 'recording_bytes': 1000})
        self.assertEqual(refused.exception.failure, 'WHOLE_SIZE')

    def test_a_cut_part_keeps_every_picture_at_its_own_time_and_leaves_the_original_alone(self):
        import av
        before = self.video.read_bytes()
        part = whole.plan(self.video, lead_seconds=4, limits={**whole.LIMITS, **SMALL})['parts'][1]
        output = self.state / 'part.mp4'
        record = whole.cut(self.video, output, lead_pts=part['lead_pts'], end_pts=part['end_pts'], frames=420)
        self.assertEqual((record['frames'], record['timing'], record['pictures']), (420, 'same-relative-pts', 'copied-not-re-encoded'))
        self.assertEqual(self.video.read_bytes(), before)
        with av.open(str(output)) as container:
            stream = container.streams.video[0]
            shown = [frame.pts * stream.time_base for frame in container.decode(stream)]
        self.assertEqual(len(shown), 420)  # Every picture decodes, including the reordered ones at both ends.
        self.assertEqual([t - shown[0] for t in shown], [Fraction(i, 6) for i in range(420)])
        with self.assertRaises(Failure) as changed:  # A plan that no longer fits the file is refused.
            whole.cut(self.video, self.state / 'other.mp4', lead_pts=part['lead_pts'], end_pts=part['end_pts'], frames=419)
        self.assertEqual(changed.exception.failure, 'WHOLE_SOURCE')

    def test_a_whole_run_matches_one_ordinary_analysis_of_the_same_recording(self):
        """The recording is short enough for one ordinary job, so the joined parts can be compared with it."""
        jobs = self.service()
        jobs.whole.start(self.request(jobs))
        state = self.finish(jobs)
        self.assertEqual((state['state'], state['parts'], state['parts_completed'], state['parts_reused']), ('completed', 4, 4, 0))
        self.assertIsNone(jobs.owner)  # The analysis slot is free again.
        manifest = jobs.whole.manifest(state['saved'])
        self.assertEqual(manifest['schema'], whole.SCHEMA)
        self.assertEqual([p['state'] for p in manifest['parts']], ['completed'] * 4)
        self.assertEqual(list(self.state.glob('run-*/work*')), [])  # No part of the video is kept.
        reviews = []
        for i in range(4):
            with jobs.whole.open_part(state['saved'], i) as stream:
                reviews.append(json.loads(stream.read()))
        self.assertEqual([r['receipt']['source_sha256'] for r in reviews], [p['part_sha256'] for p in manifest['parts']])
        self.assertTrue(all(r['receipt']['state'] == 'completed' and r['receipt']['decision_clock'] == 'source-pts-v1' for r in reviews))
        # One pass over the same file, through the ordinary job.
        jobs.available()
        job = jobs.start({'recording': self.request(jobs)['recording'], 'model': 'two-figures', 'rules': 'presence'})
        jobs.thread.join(timeout=120)
        single = json.loads(jobs.artifact(job['id'], 'result')[0].read_text())
        self.assertEqual(single['receipt']['source_sha256'], manifest['parent']['sha256'])
        # Every sample a part owns has the same boxes as the single pass at that frame.
        by_index = {f['frame_index']: f for f in single['trace']['frames']}
        compared = 0
        for part, review in zip(manifest['parts'], reviews):
            for frame in review['trace']['frames']:
                index = part['lead_frame'] + frame['frame_index']
                if index < part['first_frame'] or index not in by_index:
                    continue
                compared += 1
                self.assertEqual([d['box'] for d in frame['detections']], [d['box'] for d in by_index[index]['detections']])
                self.assertAlmostEqual(part['offset_seconds'] + frame['source_seconds'], by_index[index]['source_seconds'], places=9)
        self.assertGreater(compared, 250)
        # The rule is met once at the start. Later parts meet it again only inside their replay, which they do not own.
        owned = [part['offset_seconds'] + e['seconds'] for part, review in zip(manifest['parts'], reviews)
                 for e in review['receipt']['events'] if part['lead_frame'] + e['frame_index'] >= part['first_frame']]
        self.assertEqual([round(t, 6) for t in owned], [e['seconds'] for e in single['receipt']['events']])

    def test_a_cancelled_run_continues_without_analyzing_finished_parts_again_even_after_a_restart(self):
        jobs = self.service()
        jobs.whole.start(self.request(jobs))
        deadline = time.monotonic() + 60
        while (jobs.whole.snapshot()['parts_completed'] < 1) and time.monotonic() < deadline:
            time.sleep(.02)
        state = jobs.whole.cancel()
        self.assertEqual(state['state'], 'cancelled')
        self.assertIsNone(jobs.owner)
        done = state['parts_completed']
        self.assertTrue(1 <= done < 4)
        key = state['saved']
        first = {p.name: p.stat().st_mtime_ns for p in (self.state / f'run-{key}').glob('part-*.json')}
        self.assertEqual(len(first), done)
        saved = jobs.whole.saved()
        self.assertEqual((saved[0]['id'], saved[0]['parts_completed'], saved[0]['finished']), (key, done, False))
        jobs.close(); self.services.remove(jobs)

        # A new service process finds the run, starts nothing by itself, and continues only when asked.
        (self.state / f'run-{key}' / 'work').mkdir()  # As left by a crash in the middle of a part.
        (self.state / f'run-{key}' / 'work' / 'part.mp4').write_bytes(b'partial')
        again = self.service()
        self.assertIsNone(again.whole.snapshot())
        self.assertFalse((self.state / f'run-{key}' / 'work').exists())
        self.assertEqual(again.whole.saved()[0]['parts_completed'], done)
        started = []
        real = again.start
        again.start = lambda *a, **k: (started.append(k['source'].name), real(*a, **k))[1]
        again.whole.start(self.request(again))
        state = self.finish(again)
        self.assertEqual((state['state'], state['saved'], state['parts_completed'], state['parts_reused']), ('completed', key, 4, done))
        self.assertEqual(len(started), 4 - done)  # Only the missing parts were analyzed.
        after = {p.name: p.stat().st_mtime_ns for p in (self.state / f'run-{key}').glob('part-*.json')}
        self.assertEqual({name: after[name] for name in first}, first)  # Finished results were not rewritten.
        self.assertTrue(again.whole.saved()[0]['finished'])

    def test_movement_is_measured_part_by_part_and_added_later_without_analyzing_again(self):
        """The whole picture in one run: parts first, then movement of the tracked people in each part."""
        jobs = self.service()
        jobs.whole.start(self.request(jobs, 'brief.mp4'))  # An ordinary run first, with no movement.
        state = self.finish(jobs)
        key = state['saved']
        self.assertEqual((state['movement'], state['movement_measured'], jobs.whole.manifest(key)['schema']), (False, 0, whole.SCHEMA))
        first = {p.name: p.stat().st_mtime_ns for p in (self.state / f'run-{key}').glob('part-*.json')}
        started, real = [], jobs.start
        jobs.start = lambda *a, **k: (started.append(1), real(*a, **k))[1]
        jobs.whole.start({**self.request(jobs, 'brief.mp4'), 'movement': True})
        state = self.finish(jobs, 300)
        self.assertEqual((state['state'], state['saved'], state['parts_completed'], state['movement'], state['movement_left_out']), ('completed', key, 2, True, 0))
        self.assertEqual(started, [])  # Nothing was analyzed again.
        self.assertEqual({p.name: p.stat().st_mtime_ns for p in (self.state / f'run-{key}').glob('part-*.json')}, first)
        manifest = jobs.whole.manifest(key)
        self.assertEqual(manifest['schema'], whole.SCHEMA_MOVEMENT)
        self.assertEqual([p['movement']['state'] for p in manifest['parts']], ['completed'] * 2)
        self.assertEqual(state['movement_measured'], 2)
        self.assertLessEqual(manifest['movement']['used_seconds'], manifest['movement']['budget_seconds'])
        for part in manifest['parts']:
            with jobs.whole.open_movement(key, part['index']) as stream:
                record = json.loads(stream.read())
            self.assertEqual((record['schema'], record['source_sha256']), ('intelligent-dvr.movement.v1', part['part_sha256']))
            self.assertEqual(len(record['tracks']), part['movement']['tracks'])
        self.assertEqual(list(self.state.glob('run-*/work*')), [])  # No part of the video is kept.
        self.assertEqual(jobs.whole.saved()[0]['movement_measured'], 2)

    def test_movement_stops_at_its_budget_and_says_which_parts_were_left_out(self):
        jobs = self.service(limits={**SMALL, 'movement_seconds': 0})
        jobs.whole.start({**self.request(jobs, 'brief.mp4'), 'movement': True})
        state = self.finish(jobs)
        manifest = jobs.whole.manifest(state['saved'])
        self.assertEqual([p['state'] for p in manifest['parts']], ['completed'] * 2)  # The analysis stands.
        self.assertEqual([p['movement'] for p in manifest['parts']], [{'state': 'skipped', 'reason': 'budget'}] * 2)
        self.assertEqual((state['movement_measured'], state['movement_left_out']), (0, 2))
        from edge.local_service import JobError
        with self.assertRaises(JobError):
            jobs.whole.open_movement(state['saved'], 0)
        # Asked again with room in the budget, only the movement is done.
        jobs.whole.limits['movement_seconds'] = 3600
        jobs.whole.start({**self.request(jobs, 'brief.mp4'), 'movement': True})
        state = self.finish(jobs, 300)
        self.assertEqual((state['movement_measured'], state['movement_left_out'], state['parts_reused']), (2, 0, 2))

    def test_movement_that_fails_leaves_the_analysis_of_that_part_standing(self):
        jobs = self.service()
        real = jobs.whole.process_factory
        def broken(command, **kwargs):
            if 'edge.movement' in command:
                command = [command[0], '-c', 'import sys; sys.exit(3)']
            return real(command, **kwargs)
        jobs.whole.process_factory = broken
        jobs.whole.start({**self.request(jobs), 'movement': True})
        state = self.finish(jobs)
        manifest = jobs.whole.manifest(state['saved'])
        self.assertEqual((state['state'], state['parts_completed'], state['parts_failed'], state['movement_left_out']), ('completed', 4, 0, 4))
        self.assertTrue(all(p['movement']['state'] == 'failed' and p['movement']['error']['message'] for p in manifest['parts']))
        with jobs.whole.open_part(state['saved'], 2) as stream:
            self.assertEqual(json.loads(stream.read())['receipt']['state'], 'completed')

    def test_a_part_that_fails_is_kept_as_not_measured_and_tried_again_on_continue(self):
        jobs = self.service()
        real, calls = jobs.start, []
        def flaky(request, **kwargs):
            from edge.local_service import JobError
            calls.append(1)
            if len(calls) == 2:
                raise JobError('STORE_UNAVAILABLE', 'No space for this part.', 503)
            return real(request, **kwargs)
        jobs.start = flaky
        jobs.whole.start(self.request(jobs))
        state = self.finish(jobs)
        self.assertEqual((state['state'], state['parts_completed'], state['parts_failed']), ('completed', 3, 1))
        manifest = jobs.whole.manifest(state['saved'])
        self.assertEqual([p['state'] for p in manifest['parts']], ['completed', 'failed', 'completed', 'completed'])
        self.assertEqual(manifest['parts'][1]['error'], {'code': 'STORE_UNAVAILABLE', 'message': 'No space for this part.'})
        from edge.local_service import JobError
        with self.assertRaises(JobError):
            jobs.whole.open_part(state['saved'], 1)
        jobs.whole.start(self.request(jobs))
        state = self.finish(jobs)
        self.assertEqual((state['parts_completed'], state['parts_failed'], state['parts_reused']), (4, 0, 3))

    def test_a_different_model_or_changed_file_never_reuses_saved_parts(self):
        from edge.local_service import JobError
        jobs = self.service()
        jobs.whole.start(self.request(jobs))
        first = self.finish(jobs)['saved']
        # The same pictures under another name are the same recording: its parts are reused.
        copy = self.root / 'recordings' / 'yard-copy.mp4'
        shutil.copyfile(self.video, copy)
        self.addCleanup(lambda: copy.unlink(missing_ok=True))
        jobs.whole.start(self.request(jobs, 'yard-copy.mp4'))
        state = self.finish(jobs)
        self.assertEqual((state['saved'], state['parts_reused']), (first, 4))
        # Other rules give another run.
        (self.root / 'other-rules.json').write_text('[{"name":"left half","label":"person","rect":[0,0,0.5,1],"dwell":2}]')
        jobs.catalog['rules']['other'] = __import__('edge.local_service', fromlist=['rules_item']).rules_item(
            {'id': 'other', 'name': 'Left half', 'path': self.root / 'other-rules.json'})
        jobs.whole.start({**self.request(jobs), 'rules': 'other'})
        state = self.finish(jobs)
        self.assertNotEqual(state['saved'], first)
        self.assertEqual(state['parts_reused'], 0)
        self.assertEqual(len(jobs.whole.saved()), 2)
        # A stale choice (the file changed since it was listed) is refused before anything runs.
        request = self.request(jobs, 'yard-copy.mp4')
        copy.write_bytes(copy.read_bytes() + b'\0')
        with self.assertRaises(JobError) as refused:
            jobs.whole.start(request)
        self.assertEqual(refused.exception.code, 'SELECTION')
        self.assertFalse(jobs.whole.running)
        # Removing a saved run deletes its results and nothing else.
        jobs.whole.forget(first)
        self.assertEqual([row['id'] for row in jobs.whole.saved()], [state['saved']])
        self.assertTrue(self.video.exists())

    def test_nothing_else_is_analyzed_while_a_run_holds_the_slot_and_a_second_run_is_refused(self):
        from edge.local_service import JobError
        jobs = self.service()
        request = self.request(jobs)
        jobs.whole.start(request)
        with self.assertRaises(JobError) as second:
            jobs.whole.start(request)
        self.assertEqual(second.exception.code, 'BUSY')
        with self.assertRaises(JobError) as ordinary:
            jobs.start({'recording': request['recording'], 'model': 'two-figures', 'rules': 'presence'})
        self.assertEqual(ordinary.exception.code, 'BUSY')
        with self.assertRaises(JobError):
            jobs.whole.forget('0' * 32)
        jobs.whole.cancel()
        self.assertFalse(jobs.whole.running)

    @unittest.skipUnless(os.getenv('DVR_TEST_SOCKETS') == '1', 'Set DVR_TEST_SOCKETS=1 on a host allowing loopback')
    def test_callers_holding_the_jobs_lock_never_wait_on_a_whole_run(self):
        # A starting run takes its own lock and then the jobs lock. Anything that holds the jobs lock and then
        # asked for the whole-run lock could wait on it forever, so those callers must not ask for it.
        from edge.local_service import JobError
        jobs = self.service()
        real = jobs.whole.available
        def watched():
            self.assertFalse(jobs.lock._is_owned(), 'the whole-run lock was asked for while the jobs lock was held')
            return real()
        jobs.whole.available = watched
        with self.assertRaises(JobError) as refused:
            jobs.face_job('not-a-listed-recording', {'mode': 'enroll'})  # Refreshes the choices under the jobs lock.
        self.assertEqual(refused.exception.code, 'SELECTION')
        with self.assertRaises(JobError) as refused:
            jobs.receive_recording(None, 0, 'video/mp4', '0' * 64)  # Reaches the catalog check before reading anything.
        self.assertEqual(refused.exception.code, 'IMPORT_DISABLED')
        jobs.allow_import = True
        try:
            jobs.receive_recording(None, 0, 'video/mp4', '0' * 64)
        except JobError:
            pass  # An empty upload is refused; the catalog was read under the lock before that.
        self.assertIn('whole', jobs.available())  # The ordinary listing still reports whole runs.

    def test_routes_need_the_session_token_and_serve_the_manifest_parts_and_small_original(self):
        from edge.local_service import LocalServer
        jobs = self.service()
        (self.root / 'index.html').write_text('local app')
        server = LocalServer(0, jobs, self.root)
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        def call(path, method='GET', body=None, token=True):
            conn = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=10)
            headers = {'X-DVR-Token': jobs.token, 'Content-Type': 'application/json'} if token else {}
            conn.request(method, path, body=None if body is None else json.dumps(body), headers=headers)
            response = conn.getresponse(); status, data = response.status, response.read(); conn.close()
            return status, data
        try:
            status, raw = call('/api/analysis/session', token=False)
            session = json.loads(raw)['whole']
            self.assertEqual((status, session['run'], session['saved']), (200, None, []))
            self.assertEqual(session['limits']['parts'], 80)
            self.assertEqual(session['limits']['recording_bytes'], 8 * 1024**3)
            recording = next(r['id'] for r in session['recordings'] if r['name'] == 'yard.mp4')
            body = {'recording': recording, 'model': 'two-figures', 'rules': 'presence'}
            self.assertEqual(call('/api/analysis/whole', 'POST', body, token=False)[0], 403)
            self.assertEqual(call('/api/analysis/whole', 'POST', {**body, 'extra': 'x'})[0], 400)
            self.assertEqual(call('/api/analysis/whole', 'POST', body)[0], 202)
            self.finish(jobs)
            status, raw = call('/api/analysis/whole')
            state = json.loads(raw)
            key = state['run']['saved']
            self.assertEqual((status, state['run']['state'], state['saved'][0]['id']), (200, 'completed', key))
            self.assertEqual(call(f'/api/analysis/whole/runs/{key}/manifest', token=False)[0], 403)
            manifest = json.loads(call(f'/api/analysis/whole/runs/{key}/manifest')[1])
            self.assertEqual(manifest['parent']['name'], 'yard.mp4')
            status, part = call(f'/api/analysis/whole/runs/{key}/parts/3')
            self.assertEqual((status, json.loads(part)['receipt']['source_sha256']), (200, manifest['parts'][3]['part_sha256']))
            self.assertEqual(call(f'/api/analysis/whole/runs/{key}/parts/4')[0], 404)
            self.assertEqual(call(f'/api/analysis/whole/runs/{"0" * 32}/manifest')[0], 404)
            status, video = call(f'/api/analysis/whole/runs/{key}/source')
            self.assertEqual((status, video), (200, self.video.read_bytes()))
            self.assertEqual(call('/api/analysis/whole/cancel', 'POST', {})[0], 200)
            self.assertEqual(call(f'/api/analysis/whole/runs/{key}/forget', 'POST', {})[0], 200)
            self.assertEqual(call(f'/api/analysis/whole/runs/{key}/source')[0], 404)
        finally:
            server.shutdown(); server.server_close(); thread.join()


if __name__ == '__main__':
    unittest.main()
