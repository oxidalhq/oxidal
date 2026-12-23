# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

"""The packs-only service unit. See docs/device-service.md."""
import json
from pathlib import Path
import unittest

OS = Path(__file__).parents[1]


class PacksServiceTests(unittest.TestCase):
    def test_unit_is_packs_only_and_restricted(self):
        unit = (OS / 'config/oxidal-packs.service').read_text().splitlines()
        for line in ('ExecStart=/opt/oxidal/bin/oxidal-device-service --packs-only',
                     'Group=oxidal-control', 'RuntimeDirectoryMode=0750', 'Conflicts=oxidal-device.service',
                     'ProtectHome=yes', 'PrivateTmp=yes', 'ProtectKernelModules=yes',
                     'ProtectKernelTunables=yes', 'RestrictNamespaces=yes'):
            self.assertIn(line, unit)

    def test_pi_image_keeps_the_full_service(self):
        services = json.loads((OS / 'manifests/base.json').read_text())['appliance']['enabled_services']
        self.assertIn('oxidal-device.service', services)
        self.assertNotIn('oxidal-packs.service', services)
        self.assertNotIn('oxidal-packs', (OS / 'scripts/provision.py').read_text())


if __name__ == '__main__':
    unittest.main()
