// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  deviceCertificate,
  deviceNetwork,
  libraryCatalog,
  parseSnapshot,
  publishRig,
} from './api';

afterEach(() => vi.unstubAllGlobals());

it('retries the identical rig publication after a busy Library read', async () => {
  const document = {
    revision: 'a'.repeat(64),
    manifest: {
      format: 'oxidal.preset',
      formatVersion: 1,
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Amp',
      extensions: {},
      requiredExtensions: [],
      resources: [],
      tone3000: { instances: [] },
    },
  };
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json(
        {
          code: 'busy',
          error: 'Preset library operation already in progress',
        },
        { status: 409 },
      ),
    )
    .mockResolvedValueOnce(Response.json(document));
  vi.stubGlobal('fetch', fetcher);
  await expect(
    publishRig({
      manifest_json: JSON.stringify(document.manifest),
      resources: {},
    }),
  ).resolves.toEqual(document);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[0]).toEqual(fetcher.mock.calls[1]);
});

it('shares one read between screens until something is edited', async () => {
  const catalog = { revision: 'one', items: [] };
  const fetcher = vi.fn(async () => Response.json(catalog));
  vi.stubGlobal('fetch', fetcher);
  // Screens that open together ask at the same moment.
  await Promise.all([libraryCatalog(), libraryCatalog(), libraryCatalog()]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  // An answer that has arrived is never used again.
  await libraryCatalog();
  expect(fetcher).toHaveBeenCalledTimes(2);
  // A read that began before an edit does not answer one after it.
  const before = libraryCatalog();
  const edit = libraryCatalog({
    expected_revision: 'one',
    edit: { action: 'reorder', order: [] },
  } as never);
  const after = libraryCatalog();
  await Promise.all([before, edit, after]);
  expect(fetcher).toHaveBeenCalledTimes(5);
});

it('lets every screen see that a shared read failed, then asks again', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ error: 'Busy' }, { status: 500 }))
    .mockImplementation(async () =>
      Response.json({ revision: 'one', items: [] }),
    );
  vi.stubGlobal('fetch', fetcher);
  const both = await Promise.allSettled([libraryCatalog(), libraryCatalog()]);
  expect(both.map((read) => read.status)).toEqual(['rejected', 'rejected']);
  await expect(libraryCatalog()).resolves.toMatchObject({ revision: 'one' });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('does not retry a conflicting rig save', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(
    Response.json(
      {
        code: 'revision_conflict',
        error: 'This preset was saved again from another screen.',
      },
      { status: 409 },
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  await expect(
    publishRig({ manifest_json: '{}', resources: {} }),
  ).rejects.toThrow('This preset was saved again from another screen.');
  expect(fetcher).toHaveBeenCalledOnce();
});

const certificate = {
  schema_version: 1,
  file_name: 'oxidal-ca.crt',
  fingerprint_sha256: Array(32).fill('AB').join(':'),
  https_download: '/api/v1/device/certificate',
  hotspot_download: '/certificate.crt',
  server_names: ['oxidal.local', '10.42.0.1'],
};

describe('runtime contract validation', () => {
  it('rejects incomplete or future protocol state instead of showing a false value', () => {
    expect(() => parseSnapshot({ revision: 1 })).toThrow(
      'Incompatible device state',
    );
    expect(() => parseSnapshot({ protocol: 2 })).toThrow(
      'Incompatible device state',
    );
  });

  it('accepts the generated public-certificate contract from the fixed endpoint', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(certificate));
    vi.stubGlobal('fetch', fetcher);
    await expect(deviceCertificate()).resolves.toEqual(certificate);
    expect(fetcher).toHaveBeenCalledWith('/api/v1/device/certificate.json', {
      cache: 'no-store',
      signal: expect.any(AbortSignal),
    });
  });

  it('accepts public hotspot readback and older helpers without a summary', async () => {
    const old = {
      available: true,
      wireless_enabled: true,
      radio: null,
      policy: null,
      interfaces: [],
      networks: [],
      saved: [],
      pending: null,
      message: '',
    };
    const current = {
      ...old,
      hotspot: { ssid: 'Actual device name', channel: 0 },
      capabilities: { schema_version: 1, saved_connect: true },
      saved: [
        {
          uuid: '11111111-1111-1111-1111-111111111111',
          name: 'oxidal-wifi',
          ssid: 'Actual saved SSID',
          active: false,
          managed: true,
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(old))
        .mockResolvedValueOnce(Response.json(current)),
    );
    await expect(deviceNetwork()).resolves.toEqual(old);
    await expect(deviceNetwork()).resolves.toEqual(current);
  });

  it.each([
    { schema_version: 2, saved_connect: true },
    { schema_version: 1, saved_connect: 'true' },
    {
      schema_version: 1,
      saved_connect: true,
      password: 'must never be present',
    },
  ])(
    'rejects incompatible device-service capabilities: %j',
    async (capabilities) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          Response.json({
            available: true,
            wireless_enabled: true,
            radio: null,
            policy: null,
            interfaces: [],
            networks: [],
            saved: [],
            pending: null,
            message: '',
            capabilities,
          }),
        ),
      );
      await expect(deviceNetwork()).rejects.toThrow(
        'Incompatible network response',
      );
    },
  );

  it.each([
    { ssid: 123 },
    { ssid: 'Studio', password: 'must never be present' },
  ])('rejects incompatible saved network metadata: %j', async (change) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          available: true,
          wireless_enabled: true,
          radio: null,
          policy: null,
          interfaces: [],
          networks: [],
          pending: null,
          message: '',
          saved: [
            {
              uuid: '11111111-1111-1111-1111-111111111111',
              name: 'oxidal-wifi',
              active: false,
              managed: true,
              ...change,
            },
          ],
        }),
      ),
    );
    await expect(deviceNetwork()).rejects.toThrow(
      'Incompatible network response',
    );
  });

  it.each([
    { ssid: 'Device', channel: -1 },
    { ssid: 'Device', channel: 'Automatic' },
    { ssid: 'Device', channel: 6, password: 'must never be present' },
  ])('rejects incompatible hotspot readback: %j', async (hotspot) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          available: true,
          wireless_enabled: true,
          radio: null,
          policy: null,
          interfaces: [],
          networks: [],
          saved: [],
          pending: null,
          message: '',
          hotspot,
        }),
      ),
    );
    await expect(deviceNetwork()).rejects.toThrow(
      'Incompatible network response',
    );
  });

  it.each([
    { schema_version: 2 },
    { fingerprint_sha256: 'not a fingerprint' },
    { https_download: 'https://another-device.invalid/certificate' },
    { hotspot_download: '/private.key' },
    { server_names: [] },
    { file_name: 'private.key' },
  ])('refuses incompatible certificate metadata: %j', async (change) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ ...certificate, ...change })),
    );
    await expect(deviceCertificate()).rejects.toThrow(
      'Incompatible device certificate response',
    );
  });

  it('accepts the certificate of a computer with its own name', async () => {
    const own = {
      ...certificate,
      hotspot_download: null,
      server_names: ['studio.local', '192.168.1.20'],
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(own)));
    await expect(deviceCertificate()).resolves.toEqual(own);
  });
});
