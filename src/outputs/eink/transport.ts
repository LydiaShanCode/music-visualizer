import type { PanelSpec } from './panels';
import type { RefreshKind } from './policy';

/** A packed frame on its way to a physical panel. */
export interface PanelPacket {
  panel: PanelSpec;
  kind: Exclude<RefreshKind, 'none'>;
  /** 1 or 2 bits per pixel, see pack.ts */
  bpp: 1 | 2;
  data: Uint8Array;
  seq: number;
}

/**
 * Where packets go. Implementations to add when hardware arrives:
 * Web Serial or Web Bluetooth to an ESP32 (like the OLED Link experiment),
 * or HTTP / WebSocket to a Raspberry Pi driving the panel.
 */
export interface FrameTransport {
  readonly name: string;
  send(p: PanelPacket): void | Promise<void>;
}

/** Keeps the latest packet in memory, so it can be inspected or fetched by a bridge. */
export class MemoryTransport implements FrameTransport {
  readonly name = 'memory';
  last: PanelPacket | null = null;
  sent = 0;
  send(p: PanelPacket) { this.last = p; this.sent++; }
}
