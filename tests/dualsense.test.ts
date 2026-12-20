import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { crc32, isDualSenseId, rumbleReport } from '../src/engine/dualsense.ts';

describe('DualSense rumble reports', () => {
  it('computes the zlib CRC-32', () => {
    assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
    assert.equal(crc32(new Uint8Array()), 0);
  });

  it('recognizes DualSense gamepad ids', () => {
    assert.ok(isDualSenseId('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'));
    assert.ok(isDualSenseId('054c-0df2-DualSense Edge'));
    assert.ok(!isDualSenseId('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'));
    assert.ok(!isDualSenseId('Xbox 360 Controller (XInput STANDARD GAMEPAD)'));
  });

  it('builds the USB report: flags, then the right and left motors', () => {
    const { id, data } = rumbleReport(false, 1, 0.5);
    assert.equal(id, 0x02);
    assert.equal(data.length, 47);
    assert.deepEqual([...data.subarray(0, 4)], [0x03, 0x00, 128, 255]);
    assert.ok(data.subarray(4).every(b => b === 0));
  });

  it('builds the Bluetooth report with the sequence, tag and a CRC over 0xA2 + id + data', () => {
    const { id, data } = rumbleReport(true, 2, -1, 0x13);
    assert.equal(id, 0x31);
    assert.equal(data.length, 77);
    assert.deepEqual([...data.subarray(0, 6)], [0x30, 0x10, 0x03, 0x00, 0, 255]);
    const signed = new Uint8Array([0xa2, 0x31, ...data.subarray(0, 73)]);
    assert.equal(new DataView(data.buffer).getUint32(73, true), crc32(signed));
  });
});
