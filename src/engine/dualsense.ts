// DualSense rumble over WebHID (Chrome and Edge, on localhost or HTTPS), for browsers whose Gamepad API
// can't rumble it (Chrome on Windows). The page talks to the controller directly: the browser asks the player
// once which device to allow, and remembers the choice. Reports follow the layout the Linux hid-playstation
// driver uses: report 0x02 over USB, 0x31 over Bluetooth (with a sequence number and a CRC32 at the end).

export const SONY = 0x054c;
/** DualSense and DualSense Edge */
export const DUALSENSE_PRODUCTS = [0x0ce6, 0x0df2];

const USB_REPORT = 0x02;
const USB_SIZE = 47;
const BT_REPORT = 0x31;
const BT_SIZE = 77;
/** valid_flag0: compatible vibration (the two classic motors) + haptics select */
const FLAG_RUMBLE = 0x03;

/** Whether a Gamepad API id belongs to a DualSense (Chrome: "... Vendor: 054c Product: 0ce6)"). */
export function isDualSenseId(id: string): boolean {
  const s = id.toLowerCase();
  return s.includes(SONY.toString(16).padStart(4, '0')) && DUALSENSE_PRODUCTS.some(p => s.includes(p.toString(16)));
}

let crcTable: Uint32Array | null = null;

/** CRC-32 (IEEE, the one zlib uses). */
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * The output report that sets the motors: `strong` is the left (low, heavy) motor and `weak` the right one,
 * from 0 to 1. `seq` counts the Bluetooth reports (0 to 15). Returns the report id and its bytes (without the id).
 */
export function rumbleReport(
  bluetooth: boolean,
  strong: number,
  weak: number,
  seq = 0,
): { id: number; data: Uint8Array<ArrayBuffer> } {
  const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  const data = new Uint8Array(bluetooth ? BT_SIZE : USB_SIZE);
  // over Bluetooth the common part comes after the sequence number and a tag byte
  const at = bluetooth ? 2 : 0;
  data[at] = FLAG_RUMBLE;
  data[at + 2] = byte(weak);
  data[at + 3] = byte(strong);
  if (!bluetooth) return { id: USB_REPORT, data };
  data[0] = (seq & 0x0f) << 4;
  data[1] = 0x10;
  // the CRC covers 0xA2 (HID output over Bluetooth), the report id and everything before the CRC itself
  const signed = new Uint8Array(2 + BT_SIZE - 4);
  signed[0] = 0xa2;
  signed[1] = BT_REPORT;
  signed.set(data.subarray(0, BT_SIZE - 4), 2);
  new DataView(data.buffer).setUint32(BT_SIZE - 4, crc32(signed), true);
  return { id: BT_REPORT, data };
}

// The few WebHID types used here (TypeScript's DOM library doesn't have them).
interface HidReportInfo {
  reportId: number;
}
interface HidCollection {
  outputReports?: HidReportInfo[];
}
interface HidDevice {
  readonly opened: boolean;
  readonly vendorId: number;
  readonly productId: number;
  readonly collections: HidCollection[];
  open(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
}
interface HidConnectionEvent extends Event {
  readonly device: HidDevice;
}
interface Hid extends EventTarget {
  getDevices(): Promise<HidDevice[]>;
  requestDevice(o: { filters: { vendorId: number; productId: number }[] }): Promise<HidDevice[]>;
}

const FILTERS = DUALSENSE_PRODUCTS.map(productId => ({ vendorId: SONY, productId }));

interface Pad {
  device: HidDevice;
  bluetooth: boolean;
  seq: number;
  stop: ReturnType<typeof setTimeout> | undefined;
}

/** 'off': no DualSense allowed yet; 'waiting': needs a key press or a click to show the browser's prompt. */
export type DualSenseStatus = 'off' | 'waiting' | 'on';

export class DualSenseRumble {
  private readonly hid: Hid | undefined =
    typeof navigator !== 'undefined' ? (navigator as Navigator & { hid?: Hid }).hid : undefined;
  private pads: Pad[] = [];
  private waiting = false;

  constructor() {
    const hid = this.hid;
    if (!hid) return;
    // devices allowed in an earlier visit open without asking again
    void hid.getDevices().then(list => list.forEach(d => void this.add(d)));
    hid.addEventListener('connect', e => void this.add((e as HidConnectionEvent).device));
    hid.addEventListener('disconnect', e => {
      const { device } = e as HidConnectionEvent;
      this.pads = this.pads.filter(p => p.device !== device);
    });
    // the browser only shows its device prompt right after a key press or a click (gamepad buttons don't count)
    const ask = () => {
      if (this.waiting) void this.request();
    };
    addEventListener('keydown', ask, true);
    addEventListener('pointerdown', ask, true);
    addEventListener('visibilitychange', () => {
      if (document.hidden) for (const p of this.pads) this.send(p, 0, 0);
    });
  }

  /** Whether this browser can talk to the controller directly (Chrome or Edge, on localhost or HTTPS). */
  get supported(): boolean {
    return !!this.hid;
  }

  get status(): DualSenseStatus {
    return this.pads.length ? 'on' : this.waiting ? 'waiting' : 'off';
  }

  /** How many DualSense controllers the page may use. */
  get count(): number {
    return this.pads.length;
  }

  /** Opens the browser's prompt to pick the DualSense, or waits for a key press or click if it can't yet. */
  async request(): Promise<void> {
    if (!this.hid) return;
    const active = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive;
    if (active === false) {
      this.waiting = true;
      return;
    }
    this.waiting = false;
    try {
      const list = await this.hid.requestDevice({ filters: FILTERS });
      for (const d of list) await this.add(d);
      // a short buzz says it worked
      this.rumble(this.pads.length - 1, 0.5, 200);
    } catch {
      // the player closed the prompt
    }
  }

  /** Rumbles the slot-th allowed DualSense (in the order they were allowed). strength from 0 to 1. */
  rumble(slot: number, strength: number, ms: number): void {
    const pad = this.pads[slot];
    if (!pad) return;
    const k = Math.min(1, Math.max(0, strength));
    this.send(pad, k, Math.min(1, k * 1.3));
    // the motors keep going until told to stop
    clearTimeout(pad.stop);
    pad.stop = setTimeout(() => this.send(pad, 0, 0), ms);
  }

  private async add(device: HidDevice): Promise<void> {
    if (device.vendorId !== SONY || !DUALSENSE_PRODUCTS.includes(device.productId)) return;
    if (this.pads.some(p => p.device === device)) return;
    try {
      if (!device.opened) await device.open();
    } catch {
      return;
    }
    const bluetooth = device.collections.some(c => c.outputReports?.some(r => r.reportId === BT_REPORT));
    this.pads.push({ device, bluetooth, seq: 0, stop: undefined });
  }

  private send(pad: Pad, strong: number, weak: number): void {
    const { id, data } = rumbleReport(pad.bluetooth, strong, weak, pad.seq);
    pad.seq = (pad.seq + 1) & 0x0f;
    pad.device.sendReport(id, data).catch(() => {});
  }
}
