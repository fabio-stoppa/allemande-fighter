// Checks the teacher and stage JSON files and returns a list of problems (in Portuguese, for the content authors).
// Used by the tests (npm test) to catch errors before publishing.
import { HIT_LEVELS, INPUT_STYLES, MOVES } from '../core/types.ts';
import {
  BREATH_RANGE,
  BUILD_WIDTH,
  ART_SD_FILE,
  EXTRA_IMAGES,
  CROUCH_RANGE,
  HEIGHT_CM_RANGE,
  POSES,
  SHEET_FILE,
  SHEET_SD_FILE,
  SHOT_ANIM,
  STAGE_W_RANGE,
} from '../core/config.ts';

const SOUND_KEYS = ['attack', 'special', 'hit', 'ko', 'win', 'select'];
const ATTACK_FIELDS = ['startup', 'active', 'recovery', 'damage', 'reach', 'y', 'h', 'push'];
const SPECIAL_NUMBERS = ['startup', 'recovery', 'cooldown', 'damage', 'speed', 'size'];
const IMAGE_FILES = new Set([
  ...[...POSES, ...EXTRA_IMAGES].map(name => `${name}.png`),
  SHEET_FILE,
  SHEET_SD_FILE,
  ART_SD_FILE,
]);

type Obj = Record<string, unknown>;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function checkNumbers(obj: unknown, fields: string[], where: string, errors: string[], allowZero = false): void {
  if (obj === undefined) return;
  if (!isObj(obj)) {
    errors.push(`${where} precisa ser um objeto { ... }`);
    return;
  }
  for (const f of fields) {
    const v = obj[f];
    if (v === undefined) continue;
    if (!isNum(v) || v < 0 || (!allowZero && v === 0))
      errors.push(`${where}.${f} precisa ser um número maior que zero (está: ${JSON.stringify(v)})`);
  }
}

export function validateFighter(data: unknown): string[] {
  const errors: string[] = [];
  if (!isObj(data)) return ['fighter.json precisa ser um objeto { ... }'];
  if (typeof data.name !== 'string' || !data.name.trim())
    errors.push('"name" é obrigatório (o nome que aparece no jogo)');
  checkNumbers(data, ['height', 'width', 'spriteHeight'], 'fighter', errors);
  checkNumbers(data.stats, ['hp', 'speed', 'jump'], 'stats', errors);
  if (data.nickname !== undefined && typeof data.nickname !== 'string')
    errors.push('"nickname" precisa ser um texto (o apelido que aparece embaixo do nome)');
  if (data.heightCm !== undefined) {
    const [min, max] = HEIGHT_CM_RANGE;
    if (!isNum(data.heightCm) || data.heightCm < min || data.heightCm > max) {
      errors.push(
        `"heightCm" é a altura em centímetros, entre ${min} e ${max} (está: ${JSON.stringify(data.heightCm)})`,
      );
    }
  }
  if (data.crouch !== undefined) {
    const [min, max] = CROUCH_RANGE;
    if (!isNum(data.crouch) || data.crouch < min || data.crouch > max) {
      errors.push(
        `"crouch" é a altura do corpo agachado, de ${min} a ${max} (fração da altura em pé; ` +
          `está: ${JSON.stringify(data.crouch)})`,
      );
    }
  }
  if (data.build !== undefined && !Object.keys(BUILD_WIDTH).includes(data.build as string)) {
    errors.push(
      `"build" precisa ser ${Object.keys(BUILD_WIDTH)
        .map(b => `"${b}"`)
        .join(', ')} (está: ${JSON.stringify(data.build)})`,
    );
  }
  if (data.inputs !== undefined && !(INPUT_STYLES as readonly unknown[]).includes(data.inputs)) {
    errors.push(
      `"inputs" precisa ser ${INPUT_STYLES.map(i => `"${i}"`).join(' ou ')}: "motion" = meia-lua (↓ ↘ → + soco), "charge" = segurar (← segurado, depois → + soco) (está: ${JSON.stringify(data.inputs)})`,
    );
  }
  if (data.attacks !== undefined) {
    if (!isObj(data.attacks)) errors.push('"attacks" precisa ser um objeto');
    else {
      for (const name of Object.keys(data.attacks)) {
        // "punch" and "kick" are from the old format (they become the medium punch and kick)
        if (![...MOVES, 'punch', 'kick'].includes(name)) {
          errors.push(`attacks.${name} não existe (use ${MOVES.map(a => `"${a}"`).join(', ')})`);
          continue;
        }
        // "y" can be negative (air attacks hit below the feet)
        checkNumbers(
          data.attacks[name],
          ATTACK_FIELDS.filter(f => f !== 'y'),
          `attacks.${name}`,
          errors,
        );
        const a = data.attacks[name];
        if (isObj(a) && a.level !== undefined && !(HIT_LEVELS as readonly unknown[]).includes(a.level)) {
          errors.push(
            `attacks.${name}.level precisa ser ${HIT_LEVELS.map(l => `"${l}"`).join(', ')} (está: ${JSON.stringify(a.level)})`,
          );
        }
        if (isObj(a) && a.knockdown !== undefined && typeof a.knockdown !== 'boolean') {
          errors.push(`attacks.${name}.knockdown precisa ser true ou false`);
        }
      }
    }
  }
  if (data.special !== undefined) checkNumbers(data.special, SPECIAL_NUMBERS, 'special', errors);
  // the other two specials: the rising uppercut and the spinning rush
  checkNumbers(data.rising, ['startup', 'rise', 'damage', 'reach', 'recovery'], 'rising', errors);
  checkNumbers(data.rising, ['invuln', 'forward', 'cooldown', 'push'], 'rising', errors, true);
  checkNumbers(data.rush, ['startup', 'duration', 'speed', 'hits', 'damage', 'reach', 'h'], 'rush', errors);
  checkNumbers(data.rush, ['y', 'recovery', 'cooldown', 'push'], 'rush', errors, true);
  // texts of the three specials ("maxName" is the name of the MAX version)
  for (const key of ['special', 'rising', 'rush'] as const) {
    const sp = data[key];
    if (isObj(sp)) {
      for (const f of ['name', 'maxName', 'color', ...(key === 'special' ? ['symbol'] : [])]) {
        if (sp[f] !== undefined && typeof sp[f] !== 'string') errors.push(`${key}.${f} precisa ser um texto`);
      }
    }
  }
  if (data.sheet !== undefined) checkSheet(data.sheet, errors);
  if (data.hudFace !== undefined) {
    const f = data.hudFace;
    if (!isObj(f) || !isNum(f.x) || !isNum(f.y) || !isNum(f.size) || f.size <= 0) {
      errors.push(
        '"hudFace" precisa ser { "x": número, "y": número, "size": número maior que zero } (o quadrado do rosto no art.png, em pixels)',
      );
    }
  }
  if (data.eyes !== undefined) {
    const e = data.eyes;
    if (!isObj(e) || !isNum(e.x) || !isNum(e.y) || !isNum(e.w) || !isNum(e.h) || e.w <= 0 || e.h <= 0) {
      errors.push(
        '"eyes" precisa ser { "x": número, "y": número, "w": número maior que zero, "h": número maior que zero } (o retângulo dos olhos no art.png, em pixels)',
      );
    }
  }
  if (data.sounds !== undefined) {
    if (!isObj(data.sounds)) errors.push('"sounds" precisa ser um objeto');
    else {
      for (const [key, file] of Object.entries(data.sounds)) {
        if (!SOUND_KEYS.includes(key)) errors.push(`sounds.${key} não existe (opções: ${SOUND_KEYS.join(', ')})`);
        if (typeof file !== 'string') errors.push(`sounds.${key} precisa ser o caminho de um arquivo`);
      }
    }
  }
  return errors;
}

const isFrame = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0;

function checkSheet(sheet: unknown, errors: string[]): void {
  if (!isObj(sheet)) {
    errors.push('"sheet" precisa ser um objeto { ... }');
    return;
  }
  for (const f of ['cols', 'rows'] as const) {
    const v = sheet[f];
    if (v !== undefined && (!isFrame(v) || v === 0))
      errors.push(`sheet.${f} precisa ser um número inteiro maior que zero (está: ${JSON.stringify(v)})`);
  }
  checkNumbers(sheet, ['fps'], 'sheet', errors);
  checkNumbers(sheet, ['feet'], 'sheet', errors, true);
  const [minB, maxB] = BREATH_RANGE;
  if (sheet.breath !== undefined && (!isNum(sheet.breath) || sheet.breath < minB || sheet.breath > maxB)) {
    errors.push(
      `sheet.breath é onde a respiração corta o quadro, de ${minB} a ${maxB} (fração da altura, de cima para baixo; ` +
        `está: ${JSON.stringify(sheet.breath)})`,
    );
  }
  const cols = isFrame(sheet.cols) ? sheet.cols : 4;
  const rows = isFrame(sheet.rows) ? sheet.rows : 4;
  const total = cols * rows;
  if (sheet.frames === undefined) {
    errors.push('sheet.frames é obrigatório: diga o quadro de cada pose, ex.: { "idle": 0, "walk": [1, 2, 3, 2] }');
    return;
  }
  if (!isObj(sheet.frames)) {
    errors.push('sheet.frames precisa ser um objeto, ex.: { "idle": 0, "walk": [1, 2, 3, 2] }');
    return;
  }
  for (const [pose, v] of Object.entries(sheet.frames)) {
    if (!(POSES as readonly string[]).includes(pose)) {
      errors.push(`sheet.frames.${pose} não existe (poses: ${POSES.join(', ')})`);
      continue;
    }
    const list = Array.isArray(v) ? v : [v];
    if (!list.length || !list.every(isFrame)) {
      errors.push(`sheet.frames.${pose} precisa ser o número de um quadro (0, 1, 2...) ou uma lista deles`);
    } else if (list.some(n => n >= total)) {
      errors.push(
        `sheet.frames.${pose} usa o quadro ${Math.max(...list)}, mas a grade ${cols}×${rows} só vai até ${total - 1}`,
      );
    }
  }
}

export function validateStage(data: unknown): string[] {
  const errors: string[] = [];
  if (!isObj(data)) return ['stage.json precisa ser um objeto { ... }'];
  if (typeof data.name !== 'string' || !data.name.trim()) errors.push('"name" é obrigatório');
  if (data.floor !== undefined) {
    errors.push(
      '"floor" não existe mais: o chão fica na mesma altura em todas as fases. Apague essa linha; ' +
        'se os pés não tocarem o chão desenhado, ajuste a imagem de fundo',
    );
  }
  const [minW, maxW] = STAGE_W_RANGE;
  if (data.width !== undefined && (!isNum(data.width) || data.width < minW || data.width > maxW)) {
    errors.push(`"width" precisa ser um número entre ${minW} e ${maxW} (largura do cenário)`);
  }
  if (data.music !== undefined && typeof data.music !== 'string')
    errors.push('"music" precisa ser o nome de um arquivo');
  if (data.lore !== undefined && typeof data.lore !== 'string') errors.push('"lore" precisa ser um texto');
  if (data.light !== undefined) {
    const list = Array.isArray(data.light) ? data.light : [data.light];
    if (!list.length || !list.every(c => typeof c === 'string' && HEX_COLOR.test(c))) {
      errors.push('"light" precisa ser uma cor como "#ff9a5c", ou uma lista delas da esquerda para a direita');
    }
  }
  return errors;
}

/** Finds images with the wrong name (e.g. "Soco.png" or "punch.PNG"), which the game would ignore. */
export function unknownImages(fileNames: string[]): string[] {
  return fileNames
    .filter(f => /\.(png|jpe?g|webp|gif)$/i.test(f))
    .filter(f => !IMAGE_FILES.has(f))
    .map(f => `${f} não é um nome reconhecido (use: ${[...IMAGE_FILES].join(', ')})`);
}

/**
 * Checks the size of an animated shot image (projectile-anim.png, projectile-max.png): in
 * projectile-anim.png, SHOT_ANIM.cols cells per row, twice as wide as tall, two rows per variation;
 * in projectile-max.png, one per row, SHOT_ANIM.maxWide times as wide as tall. Other names have
 * nothing to check.
 */
export function shotImageProblems(file: string, width: number, height: number): string[] {
  const cols = file === 'projectile-anim.png' ? SHOT_ANIM.cols : file === 'projectile-max.png' ? 1 : 0;
  if (!cols) return [];
  const cellW = width / cols;
  const wide = cols > 1 ? 2 : SHOT_ANIM.maxWide;
  const cellH = cellW / wide;
  const rows = height / cellH;
  if (!Number.isInteger(cellW) || !Number.isInteger(cellH) || !Number.isInteger(rows) || rows < 1) {
    return [
      `${file} tem ${width}×${height}: precisa de ${cols} ${cols > 1 ? 'quadros' : 'quadro'} por linha, ` +
        `cada um ${wide} vezes mais largo que alto (use tools/cut_projectile.py)`,
    ];
  }
  if (cols > 1 && rows % 2) {
    return [`${file} tem ${rows} linhas: precisa de duas por variação (o voo e o impacto)`];
  }
  return [];
}

/** Checks that the index.json list only has simple folder names. */
export function validateIndex(data: unknown, what: string): string[] {
  if (!Array.isArray(data)) return [`${what}/index.json precisa ser uma lista, ex.: ["chamy", "tio-gui"]`];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const id of data) {
    if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id))
      errors.push(`"${id}" não é um nome de pasta válido (use letras minúsculas, números e hífen)`);
    else if (seen.has(id)) errors.push(`"${id}" aparece duas vezes`);
    seen.add(String(id));
  }
  if (!data.length) errors.push(`${what}/index.json está vazio`);
  return errors;
}
