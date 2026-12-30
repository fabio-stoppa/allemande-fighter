// Checks the real files in public/: runs whenever someone adds
// a teacher or stage, and warns about what's wrong before publishing.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { ART_FILE, ART_SD_FILE, SHEET_FILE, SHEET_SD_FILE } from '../src/core/config.ts';
import { unknownImages, validateFighter, validateIndex, validateStage } from '../src/content/validate.ts';
import { CAR_FACE } from '../src/engine/car.ts';

const PUBLIC = join(import.meta.dirname, '..', 'public');
const readJSON = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

/** Reads width and height from a PNG or WebP header. */
function imageSize(path: string): { width: number; height: number } {
  const buf = readFileSync(path);
  if (buf.toString('latin1', 1, 4) === 'PNG') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  assert.ok(
    buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP',
    `${path} não é um PNG nem um WebP de verdade`,
  );
  const chunk = buf.toString('latin1', 12, 16);
  // with alpha (what the game uses): the canvas size, 24 bits each, minus one
  if (chunk === 'VP8X') return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
  // lossless: 14 bits each, minus one, after the 0x2f signature
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  // lossy without alpha: in the key frame header, 14 bits each
  assert.equal(chunk, 'VP8 ', `${path}: não entendi esse WebP`);
  return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
}

/** Width of an MP4's video track, from its 'tkhd' box (the first track with a picture). */
function mp4Width(path: string): number {
  const buf = readFileSync(path);
  for (let at = buf.indexOf('tkhd'); at >= 0; at = buf.indexOf('tkhd', at + 4)) {
    // after the type: version and flags, the times (longer in version 1), then 52 bytes up to the width (16.16)
    const version = buf[at + 4];
    const width = buf.readUInt32BE(at + 8 + (version === 1 ? 32 : 20) + 52) / 65536;
    if (width > 0) return width;
  }
  assert.fail(`${path}: não achei o tamanho do vídeo (é um MP4 de verdade?)`);
}

/** most pixels across for a background-sd.mp4 (the canvas is 480 wide at 16-BIT) */
const SD_MAX_WIDTH = 854;

/** background-sd.mp4, the small copy for phones and 16-BIT: optional, but small and next to the full video. */
function checkSdVideo(dir: string): void {
  const sd = join(dir, 'background-sd.mp4');
  if (!existsSync(sd)) return;
  assert.ok(existsSync(join(dir, 'background.mp4')), 'tem background-sd.mp4, mas falta o background.mp4 (o normal)');
  const width = mp4Width(sd);
  assert.ok(width <= SD_MAX_WIDTH, `background-sd.mp4 tem ${width} de largura: o máximo é ${SD_MAX_WIDTH}`);
}

/**
 * art-sd.webp / sheet-sd.webp, the small copies for phones and low settings: optional, but exactly half of
 * the big one (the face boxes and "feet" are in the big one's pixels, and get halved).
 */
function checkHalf(dir: string, big: string, small: string): void {
  const sd = join(dir, small);
  if (!existsSync(sd)) return;
  const full = join(dir, big);
  assert.ok(existsSync(full), `tem ${small}, mas falta o ${big} (o grande)`);
  const b = imageSize(full);
  const s = imageSize(sd);
  // an odd side halves either way (645 → 322 or 323)
  const isHalf = (s: number, b: number): boolean => Math.abs(s - b / 2) <= 0.5;
  assert.ok(
    isHalf(s.width, b.width) && isHalf(s.height, b.height),
    `${small} tem ${s.width}×${s.height}, mas precisa ser metade do ${big}: ${b.width / 2}×${b.height / 2}`,
  );
}

function folders(kind: 'fighters' | 'stages', file: string) {
  const list = readJSON(join(PUBLIC, kind, 'index.json'));
  assert.deepEqual(validateIndex(list, kind), []);
  return (list as string[]).map(id => ({ id, dir: join(PUBLIC, kind, id), json: join(PUBLIC, kind, id, file) }));
}

describe('teacher content (public/fighters)', () => {
  for (const { id, dir, json } of folders('fighters', 'fighter.json')) {
    it(`${id}: has a valid fighter.json`, () => {
      assert.ok(existsSync(json), `faltou criar ${id}/fighter.json`);
      assert.deepEqual(validateFighter(readJSON(json)), []);
    });

    it(`${id}: images have recognized names`, () => {
      assert.deepEqual(unknownImages(readdirSync(dir)), []);
    });

    it(`${id}: the sprite sheet (${SHEET_FILE}) matches the JSON "sheet"`, () => {
      const data = readJSON(json) as { sheet?: { cols?: number; rows?: number } };
      const file = join(dir, SHEET_FILE);
      if (!data.sheet) {
        assert.ok(
          !existsSync(file),
          `tem ${SHEET_FILE} na pasta, mas o fighter.json não tem "sheet" (o jogo vai ignorar a imagem)`,
        );
        return;
      }
      assert.ok(existsSync(file), `o fighter.json tem "sheet", mas faltou colocar ${SHEET_FILE} na pasta`);
      const { width, height } = imageSize(file);
      const cols = data.sheet.cols ?? 4;
      const rows = data.sheet.rows ?? 4;
      assert.ok(
        width % cols === 0 && height % rows === 0,
        `${SHEET_FILE} tem ${width}×${height}, que não divide certinho em ${cols} colunas × ${rows} linhas`,
      );
    });

    it(`${id}: the small art (${ART_SD_FILE}) is half of ${ART_FILE}`, () => checkHalf(dir, ART_FILE, ART_SD_FILE));

    it(`${id}: the small sprite sheet (${SHEET_SD_FILE}) is half of ${SHEET_FILE}`, () =>
      checkHalf(dir, SHEET_FILE, SHEET_SD_FILE));

    it(`${id}: the configured sounds exist`, () => {
      const data = readJSON(json) as { sounds?: Record<string, string | string[]> };
      for (const [key, files] of Object.entries(data.sounds ?? {})) {
        for (const file of [files].flat())
          if (file) assert.ok(existsSync(join(dir, file)), `sounds.${key} aponta para ${file}, que não existe`);
      }
    });
  }

  it('the _modelo folder is valid too (for copying)', () => {
    assert.deepEqual(validateFighter(readJSON(join(PUBLIC, 'fighters', '_modelo', 'fighter.json'))), []);
  });
});

describe('stage content (public/stages)', () => {
  for (const { id, dir, json } of folders('stages', 'stage.json')) {
    it(`${id}: the small background video (background-sd.mp4) is small`, () => checkSdVideo(dir));

    it(`${id}: has a valid stage.json`, () => {
      assert.ok(existsSync(json), `faltou criar ${id}/stage.json`);
      const data = readJSON(json) as { music?: string };
      assert.deepEqual(validateStage(data), []);
      if (data.music) assert.ok(existsSync(join(dir, data.music)), `a música ${data.music} não existe`);
    });
  }
});

describe('menu music (public/game.json)', () => {
  it('the music files exist', () => {
    const game = readJSON(join(PUBLIC, 'game.json')) as Record<string, string | undefined>;
    for (const key of ['music', 'selectMusic'])
      if (game[key]) assert.ok(existsSync(join(PUBLIC, game[key])), `a música ${game[key]} não existe`);
  });
});

describe('announcer (public/announcer)', () => {
  it('the announcer.json lines exist', () => {
    const json = join(PUBLIC, 'announcer', 'announcer.json');
    if (!existsSync(json)) return; // no recordings: the announcer stays silent
    const list = readJSON(json) as Record<string, unknown>;
    assert.equal(typeof list, 'object');
    for (const [line, file] of Object.entries(list)) {
      assert.equal(typeof file, 'string', `a fala "${line}" precisa ser o nome de um arquivo`);
      assert.ok(
        existsSync(join(PUBLIC, 'announcer', file as string)),
        `a fala "${line}" aponta para ${String(file)}, que não existe`,
      );
    }
  });
});

describe('bonus stage (public/bonus)', () => {
  const dir = join(PUBLIC, 'bonus');

  it(`the car's portrait square is centered inside ${ART_FILE}, and ${ART_SD_FILE} is half of it`, () => {
    const { width, height } = imageSize(join(dir, ART_FILE));
    const { x, y, size } = CAR_FACE;
    // it may go past the front of the car: the frame's slant covers that part
    const inside = x + size / 2 > 0 && y >= 0 && x + size / 2 < width && y + size / 2 < height;
    assert.ok(inside, `o centro do CAR_FACE sai do ${ART_FILE} (${width}×${height})`);
    assert.ok(existsSync(join(dir, ART_SD_FILE)), `falta o ${ART_SD_FILE}`);
    checkHalf(dir, ART_FILE, ART_SD_FILE);
  });

  it('car.webp divides into its 4 × 3 grid of 256 × 186 drawings', () => {
    const { width, height } = imageSize(join(PUBLIC, 'bonus', 'car.webp'));
    const up = width / (4 * 256);
    assert.ok(Number.isInteger(up), `car.webp tem ${width} de largura: precisa ser múltiplo de ${4 * 256}`);
    assert.equal(height, 3 * 186 * up, `car.webp tem ${height} de altura, mas precisa de ${3 * 186 * up}`);
  });
});

describe('fight sound effects (public/sfx)', () => {
  it('the sfx.json files exist', () => {
    const json = join(PUBLIC, 'sfx', 'sfx.json');
    if (!existsSync(json)) return; // no recordings: the synthesized sounds play
    const kinds = ['hit-light', 'hit-medium', 'hit-heavy', 'swing-light', 'swing-heavy', 'fall'];
    kinds.push('impact', 'impact-big', 'riser', 'sub-drop', 'boom', 'logo', 'slash');
    kinds.push(
      'block',
      'clash',
      'special',
      'guitar',
      'whoosh',
      'coin',
      'victory',
      'meter-full',
      'spin',
      'jump',
      'parry',
    );
    const list = readJSON(json) as Record<string, unknown>;
    for (const [kind, files] of Object.entries(list)) {
      assert.ok(kinds.includes(kind), `o som "${kind}" não existe (use: ${kinds.join(', ')})`);
      assert.ok(Array.isArray(files) && files.length, `o som "${kind}" precisa ser uma lista de arquivos`);
      for (const file of files as unknown[])
        assert.ok(
          typeof file === 'string' && existsSync(join(PUBLIC, 'sfx', file)),
          `o som "${kind}" aponta para ${String(file)}, que não existe`,
        );
    }
  });
});

describe('validators', () => {
  it('points out wrong fields in Portuguese', () => {
    const errors = validateFighter({ name: '', stats: { hp: -5 }, attacks: { soco: {} }, sounds: { grito: 'a.ogg' } });
    assert.equal(errors.length, 4);
    assert.match(errors.join('\n'), /name/);
    assert.match(errors.join('\n'), /stats\.hp/);
    assert.match(errors.join('\n'), /attacks\.soco/);
    assert.match(errors.join('\n'), /sounds\.grito/);
  });

  it('takes a sound as one file or a list of takes', () => {
    assert.deepEqual(validateFighter({ name: 'X', sounds: { special: 'a.mp3', super: ['b.mp3', 'c.mp3'] } }), []);
    assert.deepEqual(validateFighter({ name: 'X', sounds: { voiceLight: ['a.mp3'], voiceHit: 'b.mp3' } }), []);
    for (const bad of [[], ['a.mp3', 3], 7]) {
      const errors = validateFighter({ name: 'X', sounds: { special: bad } });
      assert.equal(errors.length, 1);
      assert.match(errors[0], /sounds\.special precisa ser o caminho de um arquivo, ou uma lista/);
    }
  });

  it('accepts a teacher with only a name', () => {
    assert.deepEqual(validateFighter({ name: 'Chamy' }), []);
    assert.deepEqual(validateFighter({ name: 'Chamy', heightCm: 182, build: 'big' }), []);
    assert.equal(validateFighter({ name: 'X', heightCm: 1.82 }).length, 1);
    assert.equal(validateFighter({ name: 'X', build: 'gordo' }).length, 1);
    assert.deepEqual(validateFighter({ name: 'X', vfx: 'plasma' }), []);
    assert.deepEqual(validateFighter({ name: 'X', vfx: 'sound' }), []);
    assert.match(validateFighter({ name: 'X', vfx: 'fogo' }).join('\n'), /"vfx" precisa ser "glow", "plasma", "sound"/);
    assert.deepEqual(validateFighter({ name: 'X', nickname: 'Viking de Osasco' }), []);
    assert.match(validateFighter({ name: 'X', nickname: 7 }).join('\n'), /apelido/);
  });

  it('checks the sprite sheet', () => {
    assert.deepEqual(
      validateFighter({ name: 'X', sheet: { cols: 4, rows: 4, frames: { idle: 0, walk: [1, 2, 3, 2] } } }),
      [],
    );
    const errors = validateFighter({
      name: 'X',
      sheet: { cols: 4, rows: 2, frames: { idle: 9, soco: 1, walk: [1, 'a'] } },
    });
    assert.equal(errors.length, 3);
    assert.match(errors.join('\n'), /sheet\.frames\.idle.*vai até 7/);
    assert.match(errors.join('\n'), /sheet\.frames\.soco não existe/);
    assert.equal(validateFighter({ name: 'X', sheet: { cols: 0 } }).length, 2);
    const frames = { idle: 0 };
    assert.deepEqual(validateFighter({ name: 'X', sheet: { breath: 0.7, frames } }), []);
    assert.match(
      validateFighter({ name: 'X', sheet: { breath: 1.2, frames } })[0],
      /sheet\.breath é onde a respiração/,
    );
    assert.equal(validateFighter({ name: 'X', sheet: { breath: 'baixo', frames } }).length, 1);
  });

  it('accepts a crouch height in range and explains the problem in Portuguese', () => {
    assert.deepEqual(validateFighter({ name: 'X', crouch: 0.55 }), []);
    assert.match(validateFighter({ name: 'X', crouch: 0.2 })[0], /"crouch" é a altura do corpo agachado/);
    assert.equal(validateFighter({ name: 'X', crouch: 'baixo' }).length, 1);
  });

  it('catches images with the wrong name', () => {
    assert.equal(
      unknownImages(['idle.png', 'sheet.webp', 'art.webp', 'Soco.png', 'punch.PNG', 'fighter.json']).length,
      2,
    );
    // the old PNG names of the big images aren't loaded anymore
    assert.equal(unknownImages(['sheet.png', 'art.png', 'art-sd.png', 'sheet-sd.png']).length, 4);
  });

  it('catches repeated or invalid folder names in index.json', () => {
    assert.equal(validateIndex(['chamy', 'chamy', 'Tio Gui'], 'fighters').length, 2);
    assert.equal(validateIndex({}, 'fighters').length, 1);
  });

  it('catches stages that are too narrow or too wide', () => {
    assert.equal(validateStage({ name: 'X', width: 300 }).length, 1);
    assert.equal(validateStage({ name: 'X', width: 5000 }).length, 1);
    assert.deepEqual(validateStage({ name: 'X', width: 640 }), []);
    assert.deepEqual(validateStage({ name: 'X', lore: 'Um palco qualquer.' }), []);
    assert.equal(validateStage({ name: 'X', lore: 42 }).length, 1);
  });

  it('checks the light color', () => {
    assert.deepEqual(validateStage({ name: 'X', light: '#ff9a5c' }), []);
    assert.deepEqual(validateStage({ name: 'X', light: ['#ff9a5c', '#FFFFFF', '#5c7aff'] }), []);
    assert.equal(validateStage({ name: 'X', light: 'laranja' }).length, 1);
    assert.equal(validateStage({ name: 'X', light: '#fff' }).length, 1);
    assert.equal(validateStage({ name: 'X', light: [] }).length, 1);
    assert.equal(validateStage({ name: 'X', light: ['#ff9a5c', 3] }).length, 1);
    assert.match(validateStage({ name: 'X', light: 'laranja' })[0], /precisa ser uma cor/);
  });

  it('rejects a per-stage floor (it is the same on every stage)', () => {
    assert.match(validateStage({ name: 'X', floor: 240 })[0], /"floor" não existe mais/);
  });
});

describe('menu content (public/menu)', () => {
  it('the small menu video (background-sd.mp4) is small', () => checkSdVideo(join(PUBLIC, 'menu')));
});
