"""Offline bridge configuration round trip without a viewer or video dependencies."""
import os
import time
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from edge.dvr_setup import CameraSetup
from edge.local_feeds import Feeds, load_sources


class BridgeSetupTest(unittest.TestCase):
    def test_live_paths_survive_private_storage_without_opening_a_camera(self):
        spawn = Mock(side_effect=AssertionError('Unexpected camera activation'))
        feeds = Feeds({}, process_factory=spawn)
        self.addCleanup(feeds.close)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'feeds.json'
            setup = CameraSetup(feeds, path)
            for suffix in ('', '/0', '/15', '/28dc44c3-079e-4c94-8ec9-60363451eb41'):
                item = dict(name='Lobby' + suffix, host='10.1.2.3', port=8554,
                            path='/live/ab112233-4455-6677-8899-aabbccddeeff' + suffix,
                            username='viewer', password='fixture')
                result = setup.add(item)
                self.assertTrue(all(set(row) == {'id', 'name'} for row in result['sources']))
                key = result['created']['id']
                self.assertEqual(load_sources(path)[key], dict(item, id=key))
            self.assertEqual(len(load_sources(path)), 4)
            spawn.assert_not_called()

    @unittest.skipUnless(os.getenv('DVR_TEST_SOCKETS') == '1', 'Requires loopback and OpenCV')
    def test_numbered_path_reaches_synthetic_server_and_decodes(self):
        self.check_stream('0')

    @unittest.skipUnless(os.getenv('DVR_TEST_SOCKETS') == '1', 'Requires loopback and OpenCV')
    def test_guid_path_reaches_synthetic_server_and_decodes(self):
        self.check_stream('28dc44c3-079e-4c94-8ec9-60363451eb41')

    def check_stream(self, stream):
        from local_feeds_fixture import SyntheticRtsp, sources
        server = SyntheticRtsp()
        self.addCleanup(server.close)
        config = sources(server.server_address[1])
        path = '/live/ab112233-4455-6677-8899-aabbccddeeff/' + stream
        config['video']['path'] = path
        feeds = Feeds(config)
        self.addCleanup(feeds.close)
        session = feeds.connect({'source': 'video'})['id']
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline and feeds.status(session)['state'] == 'connecting':
            time.sleep(.1)
        self.assertEqual(feeds.status(session)['state'], 'live', feeds.status(session))
        self.assertEqual(server.last_describe_path, path[1:])
        self.assertTrue(feeds.frame(session).startswith(b'\xff\xd8'))
        feeds.disconnect(session)
