import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  closeLight,
  colorChannels,
  lightFromPowers,
  litColor,
  mixRGB,
  overlaid,
  roundColor,
  toRGB,
  type PowerLight,
} from '../src/core/light.ts';

const green: PowerLight = { x: 0, y: 0, color: [0, 255, 0], strength: 1, reach: 100 };

describe('lightFromPowers', () => {
  it('lights only the side facing the power', () => {
    const { left, right } = lightFromPowers(50, 0, [green]);
    assert.ok(left.power > 0);
    assert.deepEqual(left.color, [0, 255, 0]);
    assert.equal(right.power, 0);
  });

  it('fades with distance and stops at its reach', () => {
    const near = lightFromPowers(20, 0, [green]).left.power;
    const far = lightFromPowers(80, 0, [green]).left.power;
    assert.ok(near > far && far > 0);
    assert.equal(lightFromPowers(120, 0, [green]).left.power, 0);
  });

  it('a power right at the fighter lights both sides', () => {
    const { left, right } = lightFromPowers(2, 0, [green]);
    assert.ok(left.power > 0 && left.power === right.power);
  });

  it('mixes colors by strength and caps the total', () => {
    const red: PowerLight = { ...green, color: [255, 0, 0] };
    const { left } = lightFromPowers(10, 0, [green, red, red]);
    assert.equal(left.power, 1);
    assert.ok(left.color[0] > left.color[1]);
  });

  it('ignores lights with no strength', () => {
    assert.equal(lightFromPowers(10, 0, [{ ...green, strength: 0 }]).left.power, 0);
  });
});

describe('colors', () => {
  it('mixes', () => {
    assert.deepEqual(mixRGB([0, 0, 0], [200, 100, 50], 0.5), [100, 50, 25]);
  });

  it('reads hex, short hex and rgb()', () => {
    assert.deepEqual(toRGB('#50ff8c'), [80, 255, 140]);
    assert.deepEqual(toRGB('#fff'), [255, 255, 255]);
    assert.deepEqual(toRGB('rgb(10, 20, 30)'), [10, 20, 30]);
    assert.deepEqual(toRGB('nope'), [0, 0, 0]);
  });
});

describe('litColor', () => {
  it('multiplies a color by the room light and adds some of its light sources', () => {
    assert.equal(litColor('#808080'), '#808080');
    assert.equal(litColor('#808080', [255, 0, 128]), '#800040');
    assert.equal(litColor('#808080', [255, 255, 255], [100, 0, 255], 0.2), '#9480b3');
    assert.equal(litColor('#ffffff', undefined, [255, 255, 255], 1), '#ffffff');
  });
});

describe('roundColor', () => {
  it('rounds the channels to the step, keeping rgba alpha (to 1/20)', () => {
    assert.equal(roundColor('rgb(13,250,3)'), 'rgb(16,248,0)');
    assert.equal(roundColor('#ff0103'), 'rgb(255,0,0)');
    assert.equal(roundColor('rgba(100,101,99,0.33)'), 'rgba(104,104,96,0.35)');
    assert.equal(roundColor('rgb(13,250,4)', 1), 'rgb(13,250,4)');
    // cached: the same answer the second time
    assert.equal(roundColor('rgb(13,250,3)'), 'rgb(16,248,0)');
  });
});

describe('closeLight', () => {
  it('reads colors as channels with alpha', () => {
    assert.deepEqual(colorChannels('#ff8000'), [255, 128, 0, 255]);
    assert.deepEqual(colorChannels('rgba(10,20,30,0.5)'), [10, 20, 30, 127.5]);
  });

  it('accepts a light that drifted less than the tolerance on every channel', () => {
    const was = colorChannels('rgb(200,100,50)');
    assert.equal(closeLight(was, colorChannels('rgb(210,92,50)'), 12), true);
    assert.equal(closeLight(was, colorChannels('rgb(213,100,50)'), 12), false);
    assert.equal(closeLight(was, [200, 100, 50], 12), false); // different shape: never the same light
  });
});

describe('overlaid', () => {
  it("mixes like the canvas's overlay blend", () => {
    assert.equal(overlaid('#e5e5e5', '#ffffff', 1), 'rgb(255,255,255)');
    assert.equal(overlaid('#e5e5e5', '#000000', 1), 'rgb(203,203,203)');
    assert.equal(overlaid('#404040', '#ff0000', 1), 'rgb(128,0,0)');
  });

  it('keeps black black, and the base when the light has no strength', () => {
    assert.equal(overlaid('#000000', '#ff8000', 0.8), 'rgb(0,0,0)');
    assert.equal(overlaid('#e5e5e5', '#ff8000', 0), 'rgb(229,229,229)');
  });
});
