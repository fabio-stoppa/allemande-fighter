// Confere os arquivos de verdade em public/: roda sempre que alguém adiciona
// um professor ou cenário, e avisa o que está errado antes de publicar.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { unknownImages, validateFighter, validateIndex, validateStage } from '../src/content/validate.ts';

const PUBLIC = join(import.meta.dirname, '..', 'public');
const readJSON = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

/** Lê largura e altura do cabeçalho de um PNG. */
function pngSize(path: string): { width: number; height: number } {
  const buf = readFileSync(path);
  assert.equal(buf.toString('latin1', 1, 4), 'PNG', `${path} não é um PNG de verdade`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function folders(kind: 'fighters' | 'stages', file: string) {
  const list = readJSON(join(PUBLIC, kind, 'index.json'));
  assert.deepEqual(validateIndex(list, kind), []);
  return (list as string[]).map(id => ({ id, dir: join(PUBLIC, kind, id), json: join(PUBLIC, kind, id, file) }));
}

describe('conteúdo dos professores (public/fighters)', () => {
  for (const { id, dir, json } of folders('fighters', 'fighter.json')) {
    it(`${id}: tem fighter.json válido`, () => {
      assert.ok(existsSync(json), `faltou criar ${id}/fighter.json`);
      assert.deepEqual(validateFighter(readJSON(json)), []);
    });

    it(`${id}: as imagens têm nomes reconhecidos`, () => {
      assert.deepEqual(unknownImages(readdirSync(dir)), []);
    });

    it(`${id}: a folha de sprites (sheet.png) bate com o "sheet" do JSON`, () => {
      const data = readJSON(json) as { sheet?: { cols?: number; rows?: number } };
      const file = join(dir, 'sheet.png');
      if (!data.sheet) {
        assert.ok(
          !existsSync(file),
          'tem sheet.png na pasta, mas o fighter.json não tem "sheet" (o jogo vai ignorar a imagem)',
        );
        return;
      }
      assert.ok(existsSync(file), 'o fighter.json tem "sheet", mas faltou colocar sheet.png na pasta');
      const { width, height } = pngSize(file);
      const cols = data.sheet.cols ?? 4;
      const rows = data.sheet.rows ?? 4;
      assert.ok(
        width % cols === 0 && height % rows === 0,
        `sheet.png tem ${width}×${height}, que não divide certinho em ${cols} colunas × ${rows} linhas`,
      );
    });

    it(`${id}: os sons configurados existem`, () => {
      const data = readJSON(json) as { sounds?: Record<string, string> };
      for (const [key, file] of Object.entries(data.sounds ?? {})) {
        if (file) assert.ok(existsSync(join(dir, file)), `sounds.${key} aponta para ${file}, que não existe`);
      }
    });
  }

  it('a pasta _modelo também é válida (para copiar)', () => {
    assert.deepEqual(validateFighter(readJSON(join(PUBLIC, 'fighters', '_modelo', 'fighter.json'))), []);
  });
});

describe('conteúdo dos cenários (public/stages)', () => {
  for (const { id, dir, json } of folders('stages', 'stage.json')) {
    it(`${id}: tem stage.json válido`, () => {
      assert.ok(existsSync(json), `faltou criar ${id}/stage.json`);
      const data = readJSON(json) as { music?: string };
      assert.deepEqual(validateStage(data), []);
      if (data.music) assert.ok(existsSync(join(dir, data.music)), `a música ${data.music} não existe`);
    });
  }
});

describe('locutor (public/announcer)', () => {
  it('as falas do announcer.json existem', () => {
    const json = join(PUBLIC, 'announcer', 'announcer.json');
    if (!existsSync(json)) return; // sem gravações: o locutor usa a voz do navegador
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

describe('validadores', () => {
  it('aponta campos errados em português', () => {
    const errors = validateFighter({ name: '', stats: { hp: -5 }, attacks: { soco: {} }, sounds: { grito: 'a.ogg' } });
    assert.equal(errors.length, 4);
    assert.match(errors.join('\n'), /name/);
    assert.match(errors.join('\n'), /stats\.hp/);
    assert.match(errors.join('\n'), /attacks\.soco/);
    assert.match(errors.join('\n'), /sounds\.grito/);
  });

  it('aceita um professor só com o nome', () => {
    assert.deepEqual(validateFighter({ name: 'Chamy' }), []);
    assert.deepEqual(validateFighter({ name: 'Chamy', heightCm: 182, build: 'big' }), []);
    assert.equal(validateFighter({ name: 'X', heightCm: 1.82 }).length, 1);
    assert.equal(validateFighter({ name: 'X', build: 'gordo' }).length, 1);
  });

  it('confere a folha de sprites', () => {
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
  });

  it('pega imagens com nome errado', () => {
    assert.equal(unknownImages(['idle.png', 'sheet.png', 'Soco.png', 'punch.PNG', 'fighter.json']).length, 2);
  });

  it('pega pastas repetidas ou com nome inválido no index.json', () => {
    assert.equal(validateIndex(['chamy', 'chamy', 'Tio Gui'], 'fighters').length, 2);
    assert.equal(validateIndex({}, 'fighters').length, 1);
  });

  it('pega cenário estreito ou largo demais', () => {
    assert.equal(validateStage({ name: 'X', width: 300 }).length, 1);
    assert.equal(validateStage({ name: 'X', width: 5000 }).length, 1);
    assert.deepEqual(validateStage({ name: 'X', width: 640 }), []);
    assert.deepEqual(validateStage({ name: 'X', lore: 'Um palco qualquer.' }), []);
    assert.equal(validateStage({ name: 'X', lore: 42 }).length, 1);
  });

  it('pega o chão fora da tela', () => {
    assert.equal(validateStage({ name: 'X', floor: 500 }).length, 1);
  });
});
