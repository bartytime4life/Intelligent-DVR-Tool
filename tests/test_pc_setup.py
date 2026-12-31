from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from edge import pc_setup as pc

SPEC = importlib.util.spec_from_file_location('pc_builder', Path(__file__).resolve().parents[1] / 'scripts/build-pc-kit.py')
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)


class PcSetupTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
    def tearDown(self):
        self.temp.cleanup()
    def write(self, name, data=b'test'):
        p = self.root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        return p
    def kit(self):
        for name in ('edge/pc_setup.py', pc.REQUIREMENTS, 'dist/client/index.html', 'dist/client/assets/app.js'):
            self.write(name)
        entries = {p.relative_to(self.root).as_posix(): pc.digest(p) for p in self.root.rglob('*') if p.is_file()}
        self.write('pc-kit.json', json.dumps({'schema': 'intelligent-dvr.pc-kit.v1',
                    'source_commit': 'a' * 40, 'files': entries}).encode())
    def test_integrity_and_missing_manifest_fail_closed(self):
        self.kit()
        self.assertEqual(pc.verify_kit(self.root), 'a' * 40)
        self.write('dist/client/assets/app.js', b'changed')
        with self.assertRaises(pc.SetupError): pc.verify_kit(self.root)
        (self.root / 'pc-kit.json').unlink()
        with self.assertRaises(pc.SetupError): pc.verify_kit(self.root)

    def test_companion_without_model_launches_only_copy_library_on_both_platforms(self):
        feeds = self.write('local-feeds.json', b'{"sources":[]}')
        for platform in ('linux', 'win32'):
            with self.subTest(platform=platform), patch.dict(os.environ, {}, clear=True), \
                    patch.object(pc, 'ROOT', self.root), patch.object(pc, 'host_check'), \
                    patch.object(pc.sys, 'platform', platform), patch.object(pc, 'verify_kit'), \
                    patch.object(pc, 'built_interface'), patch.object(pc, 'validate_environment', return_value=Path('/python')), \
                    patch('os.execv', side_effect=SystemExit(0)) as execute, patch('subprocess.call', return_value=0) as call:
                options = ['--companion', '--feeds-config', str(feeds), '--no-browser']
                if platform == 'linux':
                    with self.assertRaises(SystemExit): pc.main(options)
                    args = execute.call_args.args[1]
                else:
                    self.assertEqual(pc.main(options), 0)
                    args = call.call_args.args[0]
                self.assertEqual(args[args.index('--backup-state-dir') + 1], str(self.root / '.backup-library'))
                self.assertNotIn('--config', args); self.assertNotIn('--recordings', args)
                self.assertNotIn('--allow-recording-import', args)
                self.assertFalse((self.root / '.backup-library').exists())

    def test_companion_uses_prepared_model_but_preserves_existing_library_location(self):
        self.write('local-analysis/catalog.json', b'{}')
        self.assertEqual(pc.companion_settings(self.root, self.root / 'local-analysis/catalog.json'), self.root / 'local-analysis/.backup-library')
        (self.root / '.backup-library').mkdir()
        self.assertEqual(pc.companion_settings(self.root, self.root / 'local-analysis/catalog.json'), self.root / '.backup-library')
        feeds = self.write('local-feeds.json', b'{"sources":[]}')
        with patch.dict(os.environ, {}, clear=True), patch.object(pc, 'ROOT', self.root), patch.object(pc, 'host_check'), \
                patch.object(pc.sys, 'platform', 'linux'), patch.object(pc, 'verify_kit'), patch.object(pc, 'built_interface'), \
                patch.object(pc, 'validate_environment', return_value=Path('/python')), patch('os.execv', side_effect=SystemExit(0)) as execute:
            with self.assertRaises(SystemExit): pc.main(['--companion', '--feeds-config', str(feeds), '--no-browser'])
        args = execute.call_args.args[1]
        self.assertEqual(args[args.index('--backup-state-dir') + 1], str(self.root / '.backup-library'))
        self.assertEqual(args[args.index('--config') + 1], str(self.root / 'local-analysis/catalog.json'))

    def test_companion_readiness_never_creates_settings_and_reports_no_analysis(self):
        self.kit(); pc.create_settings(self.root)
        state = self.root / '.backup-library'
        with patch.object(pc, 'host_check'), patch.object(pc, 'validate_environment', return_value=sys.executable), patch.object(pc, 'command', return_value='{}'):
            result = pc.check(root=self.root, bind=False, backup_state_dir=state)
        check = next(row for row in result['checks'] if row['check'] == 'backup_library')
        self.assertEqual(check['status'], 'pass')
        self.assertEqual(check['detail'], {'settings_present':False, 'analysis_configured':False, 'work_started':False})
        self.assertFalse(state.exists())
        self.assertNotIn(str(state), json.dumps(result))

    def test_companion_readiness_handles_invalid_settings_with_a_remedy(self):
        from io import StringIO
        with patch.object(pc, 'host_check'), patch.object(pc, 'check', return_value={'ready':False, 'checks':[{'check':'backup_library', 'status':'fail'}]}), redirect_stdout(StringIO()) as output:
            self.assertEqual(pc.main(['--companion', '--check']), 1)
        self.assertIn('owner-writable', output.getvalue())

    def test_companion_rejects_install_training_and_facility_mode_without_starting(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(pc, 'ROOT', self.root), patch.object(pc, 'host_check'), patch.object(pc, 'install') as install, patch('os.execv') as execute, redirect_stderr(StringIO()):
            for option in ('--install', '--facility'):
                self.assertEqual(pc.main(['--companion', option]), 1)
            install.assert_not_called(); execute.assert_not_called()
    def test_manifest_path_escape_and_invalid_structure_refused(self):
        self.kit()
        path = self.root / 'pc-kit.json'
        original = json.loads(path.read_text())
        for name in ('../outside', '/absolute', 'C:/private', r'..\private'):
            data = json.loads(json.dumps(original))
            data['files'][name] = 'a' * 64
            path.write_text(json.dumps(data))
            with self.subTest(name=name), self.assertRaises(pc.SetupError): pc.verify_kit(self.root)
        path.write_text('[]')
        with self.assertRaises(pc.SetupError): pc.verify_kit(self.root)
    def test_source_checkout_identification_and_build_presence(self):
        self.write('package-lock.json')
        self.write('src/main.jsx')
        self.assertEqual(pc.verify_kit(self.root), 'source checkout')
        with self.assertRaises(pc.SetupError): pc.built_interface(self.root)
        self.write('dist/client/index.html')
        self.write('dist/client/assets/app.js')
        self.assertEqual(pc.built_interface(self.root), 'present')
    def test_settings_are_empty_private_and_never_overwritten(self):
        pc.create_settings(self.root)
        path = self.root / 'local-feeds.json'
        self.assertEqual(json.loads(path.read_text()), {'sources': []})
        if os.name != 'nt': self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        path.write_text('owner credentials')
        pc.create_settings(self.root)
        self.assertEqual(path.read_text(), 'owner credentials')
    def test_existing_environment_wrong_python_is_preserved(self):
        python = self.write('.venv/Scripts/python.exe' if sys.platform == 'win32' else '.venv/bin/python')
        with patch.object(pc, 'command', return_value=json.dumps([[3,11],2**63-1,str(self.root/'.venv')])):
            with self.assertRaises(pc.SetupError): pc.validate_environment(self.root)
        self.assertTrue(python.exists())
    def test_readiness_does_not_contact_configured_devices_and_redacts_config(self):
        self.kit()
        path = self.write('local-feeds.json', json.dumps({'sources':[{
            'id':'dock','name':'Private dock','host':'192.168.1.20','path':'/private-channel',
            'username':'viewer','password':'fixture-secret'}]}).encode())
        with patch.object(pc, 'host_check'), patch.object(pc, 'validate_environment', return_value=sys.executable), \
                patch.object(pc, 'command', return_value='{"synthetic_codec":"passed"}'), \
                patch('socket.socket', side_effect=AssertionError('No device network allowed')):
            result = pc.check(root=self.root, bind=False)
        self.assertTrue(result['ready'])
        report = json.dumps(result)
        for secret in ('fixture-secret', '192.168.1.20', 'private-channel', str(path), 'Private dock'):
            self.assertNotIn(secret, report)
        self.assertEqual(result['physical_devices'], 'not_tested')
    def test_bad_config_missing_runtime_and_recovery(self):
        self.kit()
        self.write('local-feeds.json', b'{"sources":[{"password":"secret"}]}')
        with patch.object(pc, 'host_check'):
            failed = pc.check(root=self.root, bind=False)
        self.assertFalse(failed['ready'])
        self.assertNotIn('secret', json.dumps(failed))
        self.write('local-feeds.json', b'{"sources":[]}')
        with patch.object(pc, 'host_check'), patch.object(pc, 'validate_environment', return_value=sys.executable), \
                patch.object(pc, 'command', return_value='{}'):
            recovered = pc.check(root=self.root, bind=False)
        self.assertTrue(recovered['ready'])
    def test_analysis_requires_both_inputs_and_correct_model_hash(self):
        self.kit()
        pc.create_settings(self.root)
        with patch.object(pc, 'host_check'), patch.object(pc, 'validate_environment', return_value=sys.executable), \
                patch.object(pc, 'command', return_value='{}'):
            result = pc.check(recordings=self.root, root=self.root, bind=False)
            self.assertFalse(result['ready'])
            model = self.write('model.onnx')
            with patch('edge.local_service.load_catalog', return_value={'models':{'model':{'path':model,'sha256':'0'*64}},'rules':{}}):
                result = pc.check(recordings=self.root, config=self.root/'catalog.json', root=self.root, bind=False)
                self.assertFalse(result['ready'])
    def test_failed_install_retains_settings_for_retry(self):
        self.kit()
        self.write('.venv/marker')
        self.write('local-feeds.json', b'owner settings')
        with patch.object(pc, 'host_check'), patch.object(pc, 'validate_environment', return_value=Path('python')), \
                patch.object(pc, 'command', side_effect=pc.SetupError('Retry installation')):
            with self.assertRaises(pc.SetupError): pc.install(self.root)
        self.assertEqual((self.root/'local-feeds.json').read_bytes(), b'owner settings')

    def test_check_uses_the_pc_port_then_environment_then_explicit_override(self):
        cases = [({}, [], 4298), ({'DVR_PORT': '4299'}, [], 4299),
                 ({'DVR_PORT': '4299'}, ['--port', '4310'], 4310)]
        for env, args, port in cases:
            with self.subTest(port=port), patch.dict(os.environ, env, clear=True), patch.object(pc, 'host_check'), \
                    patch.object(pc, 'check', return_value={'checks': [], 'ready': True}) as checked, \
                    redirect_stdout(StringIO()) as output:
                self.assertEqual(pc.main(['--check', *args]), 0)
                self.assertEqual(checked.call_args.args[0], port)
                self.assertIn(f'http://127.0.0.1:{port}/', output.getvalue())

    def test_local_geo_legacy_opt_in_selects_source_preview(self):
        with patch.dict(os.environ, {'DVR_GEO_LOCAL':'1'}, clear=True), patch.object(pc, 'host_check'), \
                patch.object(pc, 'facility_command', return_value=['npm','run','preview']) as selected, \
                patch('subprocess.call', return_value=0) as launched:
            self.assertEqual(pc.main(['--no-browser','--port','4175']), 0)
            selected.assert_called_once_with(4175, False)
            launched.assert_called_once()
            self.assertEqual(pc.main(['--feeds']), 1)
            self.assertEqual(launched.call_count, 1)

    def test_facility_preview_uses_bounded_loopback_and_refuses_prebuilt_kit(self):
        self.kit()
        with self.assertRaises(pc.SetupError): pc.facility_command(4173, root=self.root)
        self.write('node_modules/vite/bin/vite.js')
        with patch.object(pc, 'verify_kit', return_value='source checkout'), \
                patch('shutil.which', side_effect=lambda name: '/tools/' + name), \
                patch.object(pc, 'command', return_value='22'):
            args = pc.facility_command(4175, False, self.root)
            self.assertEqual(args[-5:], ['--host','127.0.0.1','--port','4175','--strictPort'])
            self.assertNotIn('--open', args)

    def test_launcher_forwards_opt_in_and_port_without_starting_work(self):
        feeds = self.write('feeds.json', b'{"sources":[]}')
        state = self.root/'private state'
        with patch.dict(os.environ, {}, clear=True), patch.object(pc, 'host_check'), \
                patch.object(pc.sys, 'platform', 'linux'), patch.object(pc, 'verify_kit'), \
                patch.object(pc, 'built_interface'), patch.object(pc, 'validate_environment', return_value=Path('/python')), \
                patch.object(pc, 'persistence_check', return_value={}), \
                patch('os.execv', side_effect=SystemExit(0)) as execute:
            with self.assertRaises(SystemExit):
                pc.main(['--analysis','--recordings',str(self.root),'--config',str(self.root/'catalog.json'),
                         '--feeds-config',str(feeds),'--state-dir',str(state),'--port','4199','--no-browser','--allow-recording-import',
                         '--recorder-config',str(self.root/'recorder.json')])
        args = execute.call_args.args[1]
        self.assertEqual(args[args.index('--state-dir')+1], str(state))
        self.assertEqual(args[args.index('--port')+1], '4199')
        self.assertNotIn('--open-browser', args)
        self.assertIn('--allow-recording-import', args)
        self.assertEqual(args[args.index('--recorder-config')+1], str(self.root/'recorder.json'))
        self.assertFalse(state.exists())

    def test_prepared_analysis_paths_are_selected_only_on_explicit_analysis(self):
        self.write('local-analysis/catalog.json', b'{}')
        feeds=self.write('local-feeds.json', b'{"sources":[]}')
        with patch.dict(os.environ, {}, clear=True), patch.object(pc, 'ROOT', self.root), patch.object(pc, 'host_check'), \
                patch.object(pc.sys, 'platform', 'linux'), patch.object(pc, 'verify_kit'), patch.object(pc, 'built_interface'), \
                patch.object(pc, 'validate_environment', return_value=Path('/python')), \
                patch('os.execv', side_effect=SystemExit(0)) as execute:
            with self.assertRaises(SystemExit): pc.main(['--analysis','--allow-recording-import','--no-browser'])
            args=execute.call_args.args[1]
            self.assertEqual(args[args.index('--recordings')+1],str(self.root/'local-analysis/recordings'))
            self.assertEqual(args[args.index('--config')+1],str(self.root/'local-analysis/catalog.json'))
            with self.assertRaises(SystemExit): pc.main(['--no-browser'])
            self.assertNotIn('--config',execute.call_args.args[1])

    def test_train_launch_uses_prepared_files_and_explicit_permissions(self):
        catalog = self.write('local-analysis/catalog.json', b'{}')
        feeds = self.write('local-feeds.json', b'{"sources":[]}')
        for platform in ('linux', 'win32'):
            with self.subTest(platform=platform), patch.dict(os.environ, {}, clear=True), \
                    patch.object(pc, 'ROOT', self.root), patch.object(pc, 'host_check'), \
                    patch.object(pc.sys, 'platform', platform), patch.object(pc, 'verify_kit'), \
                    patch.object(pc, 'built_interface'), patch.object(pc, 'validate_environment', return_value=Path('/python')), \
                    patch('os.execv', side_effect=SystemExit(0)) as execute, patch('subprocess.call', return_value=0) as invoke:
                options = ['--train', '--feeds-config', str(feeds), '--port', '4197']
                if platform == 'linux':
                    with self.assertRaises(SystemExit): pc.main(options)
                    args = execute.call_args.args[1]
                else:
                    self.assertEqual(pc.main(options), 0)
                    args = invoke.call_args.args[0]
                self.assertEqual(args[args.index('--config')+1], str(catalog))
                self.assertEqual(args[args.index('--recordings')+1], str(catalog.parent/'recordings'))
                self.assertEqual(args[args.index('--start-page')+1], 'train')
                self.assertEqual(args[args.index('--port')+1], '4197')
                self.assertTrue({'--open-browser', '--allow-recording-import', '--allow-training'} <= set(args))
                self.assertNotIn('--allow-face-enrollment', args)

    def test_train_refuses_launch_conflicts_and_explains_missing_preparation(self):
        for option in ('--check', '--install', '--native-probe'):
            with self.subTest(option=option), redirect_stderr(StringIO()), self.assertRaises(SystemExit) as error:
                pc.main(['--train', option])
            self.assertEqual(error.exception.code, 2)
        with patch.dict(os.environ, {}, clear=True), patch.object(pc, 'ROOT', self.root), \
                patch.object(pc, 'host_check'), patch.object(pc, 'validate_environment') as launch:
            for options, remedy in [(['--train'], '--prepare-analysis'), (['--train', '--facility'], 'Omit --facility')]:
                diagnostic = StringIO()
                with redirect_stderr(diagnostic):
                    self.assertEqual(pc.main(options), 1)
                self.assertIn(remedy, diagnostic.getvalue())
            with patch.dict(os.environ, {'DVR_GEO_LOCAL': '1'}), redirect_stderr(StringIO()):
                self.assertEqual(pc.main(['--train']), 1)
            launch.assert_not_called()

    def test_start_page_opens_only_fixed_local_train_fragment(self):
        from edge import local_service
        import threading
        self.write('dist/client/index.html')
        with patch.object(local_service, 'ROOT', self.root), patch.object(local_service, 'LocalServer') as factory, \
                patch.object(local_service, 'load_sources'), patch.object(local_service, 'Feeds'), \
                patch.object(local_service, 'shared_config', return_value=False):
            server = factory.return_value.__enter__.return_value
            server.origin = 'http://127.0.0.1:4197'
            for extra, suffix in [([], '/'), (['--start-page', 'train'], '/#train')]:
                opened = threading.Event()
                with patch('webbrowser.open', side_effect=lambda url: opened.set()) as browser, redirect_stdout(StringIO()):
                    local_service.main(['--feeds-config', str(self.root/'feeds.json'), '--open-browser', *extra])
                    self.assertTrue(opened.wait(2))
                browser.assert_called_once_with(server.origin + suffix)
            with redirect_stderr(StringIO()), self.assertRaises(SystemExit):
                local_service.main(['--start-page', 'https://example.invalid'])
    def test_live_gpu_preference_forwards_on_linux_and_windows_without_starting_ai(self):
        feeds = self.write('local-feeds.json', b'{"sources":[]}')
        for platform in ('linux', 'win32'):
            with self.subTest(platform=platform), patch.dict(os.environ, {}, clear=True), \
                    patch.object(pc.sys, 'platform', platform), patch.object(pc, 'host_check'), \
                    patch.object(pc, 'verify_kit'), patch.object(pc, 'built_interface'), \
                    patch.object(pc, 'validate_environment', return_value=Path('/python')), \
                    patch('os.execv', side_effect=SystemExit(0)) as execute, \
                    patch('subprocess.call', return_value=0) as call:
                args = ['--analysis', '--recordings', str(self.root), '--config', str(self.root/'catalog.json'),
                        '--feeds-config', str(feeds), '--no-browser', '--live-backend', 'cuda-preferred']
                if platform == 'linux':
                    with self.assertRaises(SystemExit): pc.main(args)
                    forwarded = execute.call_args.args[1]
                else:
                    self.assertEqual(pc.main(args), 0)
                    forwarded = call.call_args.args[0]
                self.assertEqual(forwarded[forwarded.index('--live-backend') + 1], 'cuda-preferred')

    def test_cpu_overrides_forward_for_both_workloads(self):
        feeds = self.write('local-feeds.json', b'{"sources":[]}')
        with patch.dict(os.environ, {}, clear=True), patch.object(pc, 'host_check'), \
                patch.object(pc.sys, 'platform', 'linux'), patch.object(pc, 'verify_kit'), \
                patch.object(pc, 'built_interface'), patch.object(pc, 'validate_environment', return_value=Path('/python')), \
                patch('os.execv', side_effect=SystemExit(0)) as execute:
            with self.assertRaises(SystemExit):
                pc.main(['--analysis','--recordings',str(self.root),'--config',str(self.root/'catalog.json'),
                         '--feeds-config',str(feeds),'--no-browser','--live-backend','opencv-cpu','--analysis-backend','opencv-cpu'])
            args=execute.call_args.args[1]
            self.assertEqual(args[args.index('--live-backend')+1],'opencv-cpu')
            self.assertEqual(args[args.index('--analysis-backend')+1],'opencv-cpu')

    def test_live_gpu_option_is_rejected_for_install_check_or_missing_analysis(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(pc, 'host_check'):
            for extra in ([], ['--install'], ['--check'], ['--facility']):
                self.assertEqual(pc.main(['--live-backend', 'cuda-preferred'] + extra), 1)
            self.assertEqual(pc.main(['--allow-recording-import']),1)

    def test_temporary_override_bypasses_state_without_deleting_it(self):
        feeds = self.write('feeds.json', b'{"sources":[]}')
        state = self.write('state/owner-data', b'keep')
        with patch.dict(os.environ, {'DVR_STATE_DIR':str(state.parent)}, clear=True), patch.object(pc, 'host_check'), \
                patch.object(pc.sys, 'platform', 'linux'), patch.object(pc, 'verify_kit'), \
                patch.object(pc, 'built_interface'), patch.object(pc, 'validate_environment', return_value=Path('/python')), \
                patch.object(pc, 'persistence_check', side_effect=AssertionError('Disabled store must not be opened')), \
                patch('os.execv', side_effect=SystemExit(0)) as execute:
            with self.assertRaises(SystemExit):
                pc.main(['--temporary','--feeds-config',str(feeds),'--no-browser'])
        self.assertNotIn('--state-dir', execute.call_args.args[1])
        self.assertEqual(state.read_bytes(), b'keep')

    def test_opt_in_requires_linux_analysis_and_service_mode(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(pc, 'host_check'), \
                patch.object(pc.sys, 'platform', 'linux'), patch('os.execv') as execute:
            for args in (['--state-dir',str(self.root/'state')],
                         ['--install','--state-dir',str(self.root/'state')],
                         ['--facility','--state-dir',str(self.root/'state'),'--recordings',str(self.root),'--config','catalog.json']):
                self.assertEqual(pc.main(args), 1)
            execute.assert_not_called()
        with patch.dict(os.environ, {'DVR_STATE_DIR':str(self.root/'state')}, clear=True), \
                patch.object(pc, 'host_check'), patch.object(pc.sys, 'platform', 'win32'), patch('subprocess.call') as execute:
            self.assertEqual(pc.main([]), 1)
            execute.assert_not_called()

    def test_install_ignores_inherited_state_and_preserves_it(self):
        state = self.write('state/owner-data', b'keep')
        with patch.dict(os.environ, {'DVR_STATE_DIR':str(state.parent)}, clear=True), patch.object(pc, 'host_check'), \
                patch.object(pc, 'install') as install, patch.object(pc, 'persistence_check') as inspect:
            self.assertEqual(pc.main(['--install']), 0)
            install.assert_called_once()
            inspect.assert_not_called()
        self.assertEqual(state.read_bytes(), b'keep')

    @unittest.skipUnless(sys.platform == 'linux', 'Linux persistence permissions')
    def test_readiness_checks_state_without_creating_it_or_disclosing_path(self):
        self.kit(); pc.create_settings(self.root)
        state = self.root/'private state'
        with patch.object(pc, 'host_check'), patch.object(pc, 'validate_environment', return_value=sys.executable), \
                patch.object(pc, 'command', return_value='{}'), patch('edge.local_service.load_catalog', return_value={'models':{},'rules':{}}):
            report = pc.check(root=self.root, recordings=self.root, config=self.root/'catalog.json', state_dir=state, bind=False)
        self.assertTrue(report['ready'])
        self.assertFalse(state.exists())
        self.assertNotIn(str(state), json.dumps(report))
        self.assertEqual(next(c for c in report['checks'] if c['check']=='analysis_persistence')['detail']['recovery'], 'no retained job')

    def test_every_pinned_wheel_has_published_hashes_and_the_probe_parser_reads_them(self):
        text = (Path(__file__).resolve().parents[1] / pc.REQUIREMENTS).read_text(encoding='utf-8')
        pins = pc.pins(text)
        self.assertEqual(set(pins), {'opencv-python-headless', 'numpy', 'onnx', 'ml_dtypes', 'protobuf', 'typing_extensions', 'av'})
        blocks = [b for b in text.replace('\\\n', ' ').splitlines() if b and not b.startswith('#')]
        self.assertEqual(len(blocks), len(pins))
        # Binary or platform wheels need one hash each for Linux x86-64 and Windows amd64.
        for block in blocks:
            self.assertGreaterEqual(block.count('--hash=sha256:'), 1 if block.startswith('typing_extensions') else 2, block[:40])
        for malformed in ('numpy==2.5.4\n', 'numpy>=2 --hash=sha256:' + 'a' * 64, 'numpy==2.5.4 --hash=sha256:' + 'a' * 63,
                          'numpy==1 --hash=sha256:' + 'a' * 64 + '\nnumpy==2 --hash=sha256:' + 'b' * 64):
            with self.subTest(malformed=malformed[:30]), self.assertRaises(pc.SetupError): pc.pins(malformed)
    @unittest.skipUnless(os.name == 'posix', 'POSIX permission bits')
    def test_readiness_warns_when_the_credentials_file_is_readable_by_others(self):
        self.kit(); pc.create_settings(self.root); path = self.root / 'local-feeds.json'
        with patch.object(pc, 'host_check'), patch.object(pc, 'validate_environment', return_value=sys.executable), \
                patch.object(pc, 'command', return_value='{}'):
            report = pc.check(root=self.root, bind=False)
            self.assertNotIn('dvr_config_permissions', [c['check'] for c in report['checks']])
            os.chmod(path, 0o644); report = pc.check(root=self.root, bind=False)
        self.assertTrue(report['ready'])  # A warning, not a failed readiness check.
        self.assertIn({'check': 'dvr_config_permissions', 'status': 'warn'}, report['checks'])
        self.assertIn('chmod 600', pc.REMEDIES['dvr_config_permissions'])
    def test_subprocess_failure_and_timeout_are_actionable(self):
        for failure in (OSError('private path'), subprocess.TimeoutExpired('private command', 1)):
            with patch('subprocess.run', side_effect=failure), self.assertRaisesRegex(pc.SetupError, '^Retry setup$'):
                pc.command(['ignored'], 'Retry setup')
    def test_kit_install_uses_pins_and_preserves_settings_without_node(self):
        self.kit()
        self.write('.venv/marker')
        self.write('local-feeds.json', b'owner settings')
        calls = []
        with patch.object(pc.sys, 'platform', 'linux'), patch.object(pc, 'host_check'), patch.object(pc, 'validate_environment', return_value=Path('python')), \
                patch.object(pc, 'command', side_effect=lambda args,*a,**k: calls.append(args)), \
                patch('shutil.which', side_effect=AssertionError('Kit must not need Node')):
            pc.install(self.root)
        self.assertIn(pc.REQUIREMENTS, calls[0])
        self.assertIn('--only-binary=:all:', calls[0]); self.assertIn('--require-hashes', calls[0])
        self.assertEqual((self.root/'local-feeds.json').read_bytes(), b'owner settings')
        self.assertFalse(any('local_service' in str(c) for c in calls))
    def package_inputs(self):
        for name in builder.FIXED:
            self.write(name, (builder.ROOT / name).read_bytes())
        for name in ('edge/pc_setup.py', 'dist/client/index.html', 'dist/client/assets/app.js',
                     'dist/client/assets/main.css', 'dist/client/assets/font.woff2',
                     'dist/client/licenses/inter-LICENSE.txt', 'dist/client/ollama-lab/offline.html',
                     'docs/pc-testing.md'):
            self.write(name)

    def test_packaging_rejects_changed_settings_and_private_build_output(self):
        self.package_inputs()
        archive = self.root / 'test.zip'
        for name in builder.PUBLIC_EXAMPLES:
            with self.subTest(name=name):
                original = (self.root / name).read_bytes()
                self.write(name, b'{"sources":[{"name":"private-fixture"}]}')
                with self.assertRaisesRegex(ValueError, 'changed settings') as caught:
                    builder.build(archive, 'a'*40, self.root)
                self.assertNotIn('private-fixture', str(caught.exception))
                self.assertFalse(archive.exists())
                self.write(name, original)
        for name in ('local-feeds.json', 'assets/private.mp4', 'licenses/.env', 'people/name.json',
                     'assets/session.js.map', 'exports/report.html', 'assets/subfolder/secret.js'):
            with self.subTest(name=name):
                file = self.write('dist/client/' + name)
                with self.assertRaisesRegex(ValueError, 'Unexpected client file') as caught:
                    builder.build(archive, 'a'*40, self.root)
                self.assertNotIn(name, str(caught.exception))
                self.assertFalse(archive.exists())
                file.unlink()

    def test_package_allowlist_excludes_private_data_and_is_reproducible(self):
        self.package_inputs()
        for name in ('local-feeds.json', '.env', 'edge/models/private.onnx', 'recordings/private.mp4',
                     'edge/private.json', 'edge/labels/private.json',
                     'edge/_vendor/trackeval/metrics/private.py'):
            self.write(name, b'private')
        first = builder.build(self.root/'first.zip', 'b'*40, self.root)
        second = builder.build(self.root/'second.zip', 'b'*40, self.root)
        self.assertEqual(first['sha256'], second['sha256'])
        with zipfile.ZipFile(self.root/'first.zip') as archive:
            names = archive.namelist()
            self.assertIn('Intelligent-DVR-PC/START-HERE.md', names)
            manifest = json.loads(archive.read('Intelligent-DVR-PC/pc-kit.json'))
            self.assertIn('Intelligent-DVR-PC/docs/oem-field-acceptance.md', names)
            self.assertIn('Intelligent-DVR-PC/Start-Training-Windows.cmd', names)
            self.assertEqual(archive.getinfo('Intelligent-DVR-PC/Start-Training-Linux.sh').external_attr >> 16, 0o100755)
            self.assertFalse(any('private' in name or name.endswith('/local-feeds.json') for name in names))
        with self.assertRaises(FileExistsError): builder.build(self.root/'first.zip', 'b'*40, self.root)

    def test_extracted_tracking_package_matches_pins_and_rejects_damage(self):
        self.package_inputs()
        prefix = 'edge/_vendor/trackeval/'
        source = builder.ROOT / prefix
        pins = json.loads((source / 'upstream.json').read_text(encoding='utf-8'))
        expected = {prefix + name: digest for name, digest in pins['adapted_sha256'].items()}
        expected[prefix + 'LICENSE'] = pins['upstream_sha256']['LICENSE']
        for entry in ('edge/_vendor/__init__.py', prefix + 'README.md', prefix + 'upstream.json'):
            expected[entry] = pc.digest(builder.ROOT / entry)
        self.assertEqual(len(expected), 13)
        builder.build(self.root / 'tracking.zip', 'b' * 40, self.root)
        with zipfile.ZipFile(self.root / 'tracking.zip') as archive:
            archive.extractall(self.root / 'extracted')
        extracted = self.root / 'extracted/Intelligent-DVR-PC'
        files = json.loads((extracted / 'pc-kit.json').read_text())['files']
        self.assertEqual({k: v for k, v in files.items() if k.startswith('edge/_vendor/')}, expected)
        self.assertEqual(pc.verify_kit(extracted), 'b' * 40)
        target = extracted / prefix / 'metrics/hota.py'
        original = target.read_bytes()
        target.unlink()
        with self.assertRaises(pc.SetupError):
            pc.verify_kit(extracted)
        target.write_bytes(original + b'\n# modified\n')
        with self.assertRaises(pc.SetupError):
            pc.verify_kit(extracted)
        target.write_bytes(original)
        self.assertEqual(pc.verify_kit(extracted), 'b' * 40)
        (self.root / prefix / 'LICENSE').unlink()
        with self.assertRaisesRegex(ValueError, 'missing package input'):
            builder.build(self.root / 'incomplete.zip', 'b' * 40, self.root)
        self.assertFalse((self.root / 'incomplete.zip').exists())

    def test_extracted_kit_validates_pinned_model_without_source_checkout(self):
        source = Path(__file__).resolve().parents[1]
        for name in builder.FIXED:
            self.write(name, (source / name).read_bytes())
        for name in ('edge/__init__.py', 'edge/model_profiles.py', 'edge/labels/coco80.json'):
            self.write(name, (source / name).read_bytes())
        for name in ('dist/client/index.html', 'dist/client/assets/app.js', 'docs/pc-testing.md'):
            self.write(name)
        builder.build(self.root/'pinned.zip', 'c'*40, self.root)
        with zipfile.ZipFile(self.root/'pinned.zip') as archive:
            archive.extractall(self.root/'extracted')
        extracted = self.root/'extracted/Intelligent-DVR-PC'
        candidate = 'edge/candidates/opencv-zoo-yolox-s-2022nov.json'
        self.assertTrue((extracted/candidate).is_file(), 'Pinned runtime metadata must be packaged')
        self.assertEqual((extracted/candidate).read_bytes(), (source/candidate).read_bytes())
        manifest = json.loads((extracted/'pc-kit.json').read_text())
        self.assertEqual(manifest['files'][candidate], pc.digest(extracted/candidate))
        self.assertFalse(manifest['weights_included'])
        # A fresh isolated interpreter cannot borrow missing assets from this checkout.
        code = '''import json, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from edge.model_profiles import ASSETS, YOLOX_PROFILE, validate_binding
assert ASSETS == Path(sys.argv[1]) / 'edge'
labels = json.loads((ASSETS / 'labels/coco80.json').read_text())
candidate = json.loads((ASSETS / 'candidates' / (YOLOX_PROFILE + '.json')).read_text())
validate_binding(YOLOX_PROFILE, candidate['model_sha256'], labels)
for digest, names in [('0' * 64, labels), (candidate['model_sha256'], list(reversed(labels)))]:
    try:
        validate_binding(YOLOX_PROFILE, digest, names)
    except ValueError:
        continue
    raise AssertionError('Pinned binding was weakened')
'''
        result = subprocess.run([sys.executable, '-I', '-c', code, str(extracted)],
                                cwd=extracted, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)

    @unittest.skipUnless(os.getenv('DVR_TEST_SOCKETS') == '1', 'Requires local socket permission')
    def test_service_restart_after_http_and_active_port_exclusion(self):
        import http.client
        import threading
        from edge.local_service import LocalServer
        server = LocalServer(0, None, self.root)
        port = server.server_port
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with self.assertRaises(OSError): LocalServer(port, None, self.root)
            conn = http.client.HTTPConnection('127.0.0.1', port, timeout=3)
            try:
                conn.request('GET', '/api/feeds/session')
                response = conn.getresponse()
                self.assertEqual(response.status, 503)
                response.read()
            finally:
                conn.close()
        finally:
            server.shutdown(); server.server_close(); thread.join()
        with LocalServer(port, None, self.root):
            pass

    @unittest.skipUnless(os.getenv('DVR_TEST_SOCKETS') == '1', 'Requires local socket permission')
    def test_occupied_port_fails_then_recovers(self):
        self.kit()
        pc.create_settings(self.root)
        with patch.object(pc, 'host_check'), patch.object(pc, 'validate_environment', return_value=sys.executable), \
                patch.object(pc, 'command', return_value='{}'):
            with socket.socket() as sock:
                sock.bind(('127.0.0.1', 0)); sock.listen()
                port = sock.getsockname()[1]
                self.assertFalse(pc.check(port, root=self.root)['ready'])
            self.assertTrue(pc.check(port, root=self.root)['ready'])


if __name__ == '__main__':
    unittest.main()
